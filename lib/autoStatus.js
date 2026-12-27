// AUTO STATUS VIEW + AUTO STATUS REACT  (fully automatic, no manual command needed per status)
//
// How it behaves (settings are per number, saved in that number's allsettings.json):
//   .autostatusview  on  (react off)  -> every new status is only VIEWED
//   .autostatusreact on  (view off)   -> every new status is VIEWED and REACTED to
//   both on                           -> every new status is VIEWED and REACTED to
//   both off                          -> nothing happens
//
// A WhatsApp status arrives in 'messages.upsert' with  key.remoteJid = 'status@broadcast'
// and key.participant = the poster (a phone-number id OR a LID id).
//
// WHY the old version only "worked" in the console:
//   - it sent the view/reaction with the phone-number id first, but WhatsApp had delivered the status
//     with a LID id, so WhatsApp accepted the packet and silently ignored it;
//   - it had only ONE way to send the reaction, and WhatsApp refused it (error 400).
// NOW:
//   - the poster id is used EXACTLY as WhatsApp delivered it first (the other format is only a fallback);
//   - the reaction is tried in several ways (broadcast with the original key, broadcast with the other
//     id format, direct to the poster). WhatsApp's own answer (ack) is checked after each try and the
//     way that works is remembered for the next statuses;
//   - the console only says "✅" when WhatsApp really accepted it, otherwise it says what failed.
import fs from 'fs';
import { runAsSock } from './sessionContext.js';

const SETTINGS_FILE = './lib/allsettings.json'; // redirected to the current number by sessionContext
const STATUS_JID = 'status@broadcast';
const STATUS_EMOJIS = [
  '❤️', '💸', '😇', '🍂', '💥', '💯', '🔥', '💫', '💎', '💗',
  '🤍', '🖤', '👀', '🙌', '🙆', '🚩', '🥰', '💐', '😎', '🤎',
  '✅', '🫀', '🧡', '😁', '😄', '🌸', '🕊️', '🌷', '⛅', '🌟',
  '🗿', '☠️', '💜', '💙', '🌝', '💚',
];
// Round system: every emoji is used ONCE per round, in random order. Only when all 36 have been
// used does the next round start (a new random order; its first emoji is never the last one used).
let emojiBag = [];
let lastEmoji = '';
const pickEmoji = () => {
  if (!emojiBag.length) {
    emojiBag = [...STATUS_EMOJIS];
    for (let i = emojiBag.length - 1; i > 0; i--) {          // shuffle
      const j = Math.floor(Math.random() * (i + 1));
      [emojiBag[i], emojiBag[j]] = [emojiBag[j], emojiBag[i]];
    }
    if (emojiBag.length > 1 && emojiBag[emojiBag.length - 1] === lastEmoji) {
      [emojiBag[0], emojiBag[emojiBag.length - 1]] = [emojiBag[emojiBag.length - 1], emojiBag[0]];
    }
  }
  return (lastEmoji = emojiBag.pop());
};
const ONLINE_EVERY_MS = 2 * 60 * 1000; // WhatsApp only pushes statuses to a device that is "online"
const DEFAULT_KEYS = ['autostatusview', 'autostatusreact'];

// ---------------- settings ----------------
function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

export function readStatusSetting(key) {
  try { return readAll()[key]?.[key] === true; } catch { return false; }
}

export function writeStatusSetting(key, value) {
  const all = readAll();
  all[key] = { [key]: value === true };
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

// create the sections the first time (new numbers start OFF, turn them on with the commands)
export function ensureStatusSettings(keys = DEFAULT_KEYS) {
  try {
    const all = readAll();
    for (const key of keys) if (!all[key]) writeStatusSetting(key, false);
  } catch (e) { console.error('allsettings.json:', e.message); }
}

// used by .statuscheck (it runs as the number that sent the command)
global.getAutoStatusView = () => readStatusSetting('autostatusview');
global.getAutoStatusReact = () => readStatusSetting('autostatusreact');
global.autoStatusViewStats = new WeakMap();   // socket -> counters
global.autoStatusReactStats = new WeakMap();
const readReceiptFixers = new WeakMap(); // socket -> function that turns Read receipts on
global.ensureStatusReadReceipts = s => readReceiptFixers.get(s)?.();

// ---------------- "online" signal ----------------
export async function markOnline(sock) {
  const v = global.autoStatusViewStats.get(sock);
  const r = global.autoStatusReactStats.get(sock);
  try {
    await sock.sendPresenceUpdate('available');
    for (const s of [v, r]) if (s) { s.presenceAt = Date.now(); s.presenceError = ''; }
  } catch (e) {
    for (const s of [v, r]) if (s) s.presenceError = String(e?.message || e);
  }
}

// ---------------- helpers ----------------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const bare = jid => String(jid || '').split(':')[0].split('@')[0];
const isPn = j => typeof j === 'string' && j.endsWith('@s.whatsapp.net');
const isLid = j => typeof j === 'string' && j.endsWith('@lid');
const kind = j => (isLid(j) ? 'LID' : 'phone number');
const uniq = list => [...new Set(list.filter(Boolean))];

// ---------------- the engine (one per connected socket) ----------------
export function setupAutoStatus(sock) {
  const view = { readReceipts: '', received: 0, viewed: 0, serverOk: 0, serverErr: 0, noAnswer: 0, via: '', lastAt: 0, anyMessageAt: 0, presenceAt: 0, presenceError: '', lastError: '', lastServerError: '' };
  const react = { received: 0, reacted: 0, serverOk: 0, serverErr: 0, noAnswer: 0, via: '', lastAt: 0, presenceAt: 0, presenceError: '', lastError: '', lastServerError: '' };
  global.autoStatusViewStats.set(sock, view);
  global.autoStatusReactStats.set(sock, react);

  const done = new Set(); // status ids already handled (WhatsApp may deliver one twice)
  const remember = id => { done.add(id); if (done.size > 2000) done.delete(done.values().next().value); };

  // ---- WhatsApp's own answers ("acks") to what we send ----
  const acks = new Map(); // message/receipt id -> [{ ok } | { error }]
  sock.ws?.on?.('CB:ack', node => {
    const a = node?.attrs;
    if (!a?.id) return;
    const list = acks.get(a.id) || [];
    list.push(a.error ? { error: String(a.error) } : { ok: true });
    acks.set(a.id, list);
    if (acks.size > 500) acks.delete(acks.keys().next().value);
  });
  async function answer(id, ms) {
    const end = Date.now() + ms;
    for (;;) {
      const list = acks.get(id) || [];
      const bad = list.find(x => x.error);
      if (bad) return { error: bad.error };
      if (list.length) return { ok: true };
      if (Date.now() >= end) return { none: true };
      await sleep(100);
    }
  }

  // reactions we sent: id -> { emoji, who }, so WhatsApp's DELIVERED receipt can be reported
  const sentReactions = new Map();
  const trackReaction = (sent, emoji, who) => {
    if (!sent?.key?.id) return;
    sentReactions.set(sent.key.id, { emoji, who, reported: false });
    if (sentReactions.size > 300) sentReactions.delete(sentReactions.keys().next().value);
  };
  const reportDelivered = id => {
    const r = sentReactions.get(id);
    if (!r || r.reported) return;
    r.reported = true;
    react.delivered = (react.delivered || 0) + 1;
    console.log(r.emoji ? `[status] 📬 ${r.emoji} reaction DELIVERED to ${r.who}'s WhatsApp (their phone received it)` : `[status] 📬 view signal DELIVERED to ${r.who}'s WhatsApp`);
  };
  sock.ev.on('message-receipt.update', list => {
    for (const u of list || []) if (u?.key?.id) reportDelivered(u.key.id);
  });
  sock.ev.on('messages.update', list => {
    for (const u of list || []) if (u?.key?.id && Number(u.update?.status) >= 3) reportDelivered(u.key.id);
  });

  const myIds = () => {
    const pn = sock.user?.id ? `${bare(sock.user.id)}@s.whatsapp.net` : '';
    const lid = sock.user?.lid ? `${bare(sock.user.lid)}@lid` : '';
    return { pn, lid };
  };

  // poster ids: [exactly what WhatsApp delivered, ...the other format as a fallback]
  function posterIds(message) {
    const key = message.key;
    const original = key.participant || message.participant || '';
    const all = uniq([original, key.participantPn, key.participantAlt, key.participantLid, message.participant]);
    const pn = all.find(isPn), lid = all.find(isLid);
    const first = original || all[0];
    return { original: first, pn, lid, all: uniq([first, pn, lid]) };
  }

  // ---------------- VIEW ----------------
  // 1) the library's own read (it knows the addressing mode of the status), key untouched
  // 2) a plain "read" receipt naming the poster, once per id format, until WhatsApp accepts one
  // ELITE-PRO recipe: the key is rebuilt clean (only remoteJid / id / fromMe / participant)
  const cleanKey = (message, ids) => ({
    remoteJid: STATUS_JID,
    id: message.key.id,
    fromMe: false,
    participant: message.key.participant || ids.original,
  });

  async function doView(message, ids) {
    const key = cleanKey(message, ids);
    let last = { none: true }, via = ids.original;
    const plain = jid => sock.sendReceipt(STATUS_JID, jid, [key.id], 'read');
    const steps = [
      { jid: ids.original, run: () => sock.readMessages([key]) },
      ...ids.all.map(jid => ({ jid, run: () => plain(jid) })),
    ];
    for (const [i, step] of steps.entries()) {
      via = step.jid;
      acks.delete(key.id);
      try { await step.run(); } catch (err) { last = { error: `exception: ${err?.message || err}` }; continue; }
      last = await answer(key.id, 3000);
      if (!last.error) {
        // library read accepted: also send the explicit "read" receipt (works even when the library
        // would only send a private "read-self"), best effort
        if (i === 0) for (const jid of ids.all) await plain(jid).catch(() => {});
        return { via, result: last };
      }
    }
    return { via, result: last };
  }

  // ---------------- REACT ----------------
  // the way that worked last time is tried first
  let goodWay = '';
  function reactWays(message, ids) {
    const key = cleanKey(message, ids);
    const me = myIds();
    const ways = [];
    const meList = uniq([me.pn, me.lid]);
    // ELITE-PRO way (the one that works there): clean key + statusJidList with ONLY the poster's
    // phone-number id (its "participantAlt"), falling back to the id as received
    const eliteId = ids.pn || ids.original;
    ways.push({ name: 'elite', to: STATUS_JID, key, list: uniq([eliteId]), via: ids.original });
    ways.push({ name: 'elite+me', to: STATUS_JID, key, list: uniq([eliteId, ...meList]), via: ids.original });
    // A: status broadcast, key exactly as received, poster id exactly as received
    ways.push({ name: 'broadcast/original', to: STATUS_JID, key, list: uniq([ids.original, ...meList]), via: ids.original });
    // B: status broadcast, the other id format of the poster
    for (const alt of ids.all.filter(j => j !== ids.original)) {
      ways.push({ name: `broadcast/${isLid(alt) ? 'lid' : 'pn'}`, to: STATUS_JID, key: { ...key, participant: alt }, list: uniq([alt, ...meList]), via: alt });
    }
    // B2: broadcast listing only the poster (no own ids)
    ways.push({ name: 'broadcast/poster-only', to: STATUS_JID, key, list: uniq([ids.original]), via: ids.original });
    if (ids.pn && ids.pn !== ids.original) ways.push({ name: 'broadcast/pn-key-lid-list', to: STATUS_JID, key, list: uniq([ids.pn, ids.original, ...meList]), via: ids.original });
    // C: sent straight to the poster (how WhatsApp phones deliver a reaction to a status)
    for (const to of ids.all) {
      ways.push({ name: `direct/${isLid(to) ? 'lid' : 'pn'}`, to, key, list: null, via: to });
    }
    if (goodWay) ways.sort((a, b) => (b.name === goodWay) - (a.name === goodWay));
    return ways;
  }

  async function doReact(message, ids, emoji) {
    let last = { none: true }, via = ids.original, tried = [];
    const who = bare(ids.pn || ids.original);
    for (const way of reactWays(message, ids)) {
      via = way.via;
      let sent;
      try {
        sent = await sock.sendMessage(way.to, { react: { text: emoji, key: way.key } }, way.list ? { statusJidList: way.list } : {});
      } catch (err) {
        last = { error: `exception: ${err?.message || err}` };
        tried.push(`${way.name}✖`);
        continue;
      }
      last = sent?.key?.id ? await answer(sent.key.id, 4000) : { none: true };
      if (!last.error) {
        goodWay = way.name;
        trackReaction(sent, emoji, who);
        if (tried.length) console.warn(`[status] reaction refused before: ${tried.join(', ')}`);
        // belt and braces: a broadcast reaction is also sent straight to the poster. The same
        // sender + same status = WhatsApp keeps ONE reaction, so the poster never sees two.
        if (way.to === STATUS_JID) {
          try {
            const direct = await sock.sendMessage(ids.original, { react: { text: emoji, key: way.key } }, {});
            trackReaction(direct, emoji, who);
          } catch (err) { /* best effort */ }
        }
        return { via, result: last, way: way.name };
      }
      tried.push(`${way.name}✖(${last.error})`);
    }
    return { via, result: last, way: '', tried };
  }

  function record(stats, label, { via, result }) {
    stats.via = kind(via);
    if (result.error) { stats.serverErr++; stats.lastServerError = `${label} refused by WhatsApp (error ${result.error})`; }
    else if (result.ok) stats.serverOk++;
    else stats.noAnswer++;
  }

  const describe = ({ via, result, way }) => {
    if (result.error) return `❌ WhatsApp REFUSED it (error ${result.error})`;
    if (result.ok) return `✅ accepted by WhatsApp via ${kind(via)}${way ? ` (${way})` : ''}`;
    return `📤 sent via ${kind(via)}, WhatsApp gave no answer`;
  };

  // ---------------- one new status ----------------
  // like ELITE-PRO: wait 2 s after a status arrives (a status that is deleted right away is skipped),
  // then handle statuses one by one with a 1.5 s gap, so WhatsApp is never flooded.
  const DEBOUNCE_MS = 2000, GAP_MS = 1500;
  const pending = new Map();   // id -> timer
  const deleted = new Set();   // ids WhatsApp says were deleted
  const queue = [];
  let draining = false;

  function schedule(message) {
    const key = message?.key;
    if (!key || key.remoteJid !== STATUS_JID) return;
    if (key.fromMe) return;                                   // my own status
    if (!message.message) return;                             // empty stub (nothing to view yet)
    if (message.message.protocolMessage || message.messageStubType) return; // deleted / system
    const ids = posterIds(message);
    if (!ids.original) { console.log('[status] a status arrived but WhatsApp did not say who posted it, skipped'); return; }
    if (done.has(key.id) || pending.has(key.id) || deleted.has(key.id)) return;
    remember(key.id);

    view.received++; react.received++;
    view.lastAt = react.lastAt = Date.now();
    if (!readStatusSetting('autostatusview') && !readStatusSetting('autostatusreact')) return; // both off

    pending.set(key.id, setTimeout(() => {
      pending.delete(key.id);
      if (deleted.has(key.id)) return;
      queue.push({ message, ids });
      drain().catch(err => console.error('[status] queue error:', err?.message || err));
    }, DEBOUNCE_MS));
  }

  async function drain() {
    if (draining) return;
    draining = true;
    try {
      while (queue.length) {
        const item = queue.shift();
        if (deleted.has(item.message.key.id)) continue;
        await runAsSock(sock, () => processStatus(item.message, item.ids));
        if (queue.length) await sleep(GAP_MS);
      }
    } finally { draining = false; }
  }

  async function processStatus(message, ids) {
    const key = message.key;
    const wantView = readStatusSetting('autostatusview');
    const wantReact = readStatusSetting('autostatusreact');
    if (!wantView && !wantReact) return;                      // switched off while waiting

    // view only  -> view            react only -> view + react            both -> view + react
    const doViewNow = wantView || wantReact;
    const doReactNow = wantReact;
    const who = bare(ids.pn || ids.original);
    console.log(`[status] new status from ${who} -> ${doReactNow ? 'view + react' : 'view only'}`);

    if (doViewNow) {
      try {
        const res = await doView(message, ids);
        view.viewed++;
        record(view, 'view', res);
        console.log(`[status] view of ${who}: ${describe(res)}`);
      } catch (err) {
        view.lastError = `view: ${err?.message || err}`;
        console.error('[status] view failed:', err?.message || err);
      }
    }

    // VIEW ONLY: the status-react path is what makes WhatsApp show "viewed", so it is used here too,
    // but with NO emoji (empty reaction text): the poster sees you viewed, with nothing attached.
    if (!doReactNow && doViewNow) {
      try {
        await sleep(500 + Math.random() * 1000);
        const res = await doReact(message, ids, '');
        record(view, 'view signal', res);
        console.log(`[status] view signal (no emoji) to ${who}: ${describe(res)}`);
        if (res.result.error && res.tried?.length) console.warn(`[status] all view-signal ways refused: ${res.tried.join(', ')}`);
      } catch (err) {
        view.lastError = `view signal: ${err?.message || err}`;
        console.error('[status] view signal failed:', err?.message || err);
      }
    }

    if (doReactNow) {
      try {
        await sleep(500 + Math.random() * 1000);               // a short pause after viewing
        const emoji = pickEmoji();
        const res = await doReact(message, ids, emoji);
        react.reacted++;
        record(react, 'reaction', res);
        console.log(`[status] react ${emoji} to ${who}: ${describe(res)}`);
        if (res.result.error && res.tried?.length) console.warn(`[status] all reaction ways refused: ${res.tried.join(', ')}`);
      } catch (err) {
        react.lastError = `react: ${err?.message || err}`;
        console.error('[status] react failed:', err?.message || err);
      }
    }
  }

  sock.ev.on('messages.upsert', ({ messages }) => {
    view.anyMessageAt = Date.now();
    for (const message of messages || []) {
      try { runAsSock(sock, () => schedule(message)); }
      catch (err) { console.error('[status] handler error:', err?.message || err); }
    }
  });

  // a status that the poster deletes before we act on it is skipped
  sock.ev.on('messages.update', updates => {
    for (const u of updates || []) {
      if (u?.key?.remoteJid !== STATUS_JID || !u.update?.messageStubType) continue;
      const id = u.key.id;
      if (!id) continue;
      clearTimeout(pending.get(id));
      pending.delete(id);
      deleted.add(id);
      if (deleted.size > 1000) deleted.delete(deleted.values().next().value);
    }
  });

  // WhatsApp shows a view to the poster ONLY if this number has Read receipts = everyone.
  // While auto view/react is on, the bot switches it on by itself (and re-checks it on every connect).
  async function ensureReadReceipts() {
    try {
      let p = await sock.fetchPrivacySettings?.(true);
      view.readReceipts = p?.readreceipts || '';
      if (view.readReceipts && view.readReceipts !== 'all') {
        console.warn('[status] Read receipts were OFF: turning them ON so the poster can see your views...');
        await sock.updateReadReceiptsPrivacy?.('all');
        p = await sock.fetchPrivacySettings?.(true);
        view.readReceipts = p?.readreceipts || view.readReceipts;
        console.log(view.readReceipts === 'all'
          ? '[status] ✅ Read receipts are now ON (everyone)'
          : '[status] ⚠️ Could not turn Read receipts on: do it by hand in WhatsApp > Settings > Privacy > Read receipts');
      }
    } catch (e) { console.warn('[status] read receipts check failed:', e?.message || e); }
  }
  const wantAny = () => readStatusSetting('autostatusview') || readStatusSetting('autostatusreact');
  async function checkReadReceipts() { if (wantAny()) await ensureReadReceipts(); }
  readReceiptFixers.set(sock, () => runAsSock(sock, ensureReadReceipts));

  // keep the number "online" while view/react is on: right when connected, then every 2 minutes
  let timer = null;
  const tick = () => runAsSock(sock, () => {
    if (readStatusSetting('autostatusview') || readStatusSetting('autostatusreact')) markOnline(sock);
  });
  sock.ev.on('connection.update', ({ connection }) => {
    if (connection === 'open') {
      clearInterval(timer);
      tick();
      setTimeout(() => runAsSock(sock, checkReadReceipts), 5000).unref?.();
      timer = setInterval(tick, ONLINE_EVERY_MS);
      timer.unref?.();
    } else if (connection === 'close') {
      clearInterval(timer);
      timer = null;
    }
  });
}
