/**
 * View-once helpers shared by .vv and .vv2.
 *
 * WhatsApp only sends view-once media to Android identities (Vortex-Xmd.js switches the
 * socket to Browsers.android('13') after pairing); a web identity only gets an
 * <unavailable type="view_once"/> stub.
 *
 * Two sources of media, in this order:
 *   1. the arrival cache (every incoming message is checked, see cacheViewOnce)
 *   2. the copy quoted inside the reply (only works if it still carries its media key)
 */

import baileysPkg from './baileys.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const _B = typeof baileysPkg?.downloadContentFromMessage === 'function' ? baileysPkg
  : baileysPkg?.default?.downloadContentFromMessage ? baileysPkg.default : baileysPkg;
const { downloadContentFromMessage } = _B;

export const NO_KEY_TEXT =
  "❌ WhatsApp didn't send this view-once's media with your reply, so it can't be opened. " +
  "This isn't about how old it is.\n" +
  'Reply with .vv from the phone app (not WhatsApp Web/Desktop), ideally before opening it.';

/** NO_KEY_TEXT with the command name that was used (.vv or .vv2) */
export const noKeyText = (command = 'vv') => NO_KEY_TEXT.replace('.vv', '.' + command);

// ---------------------------------------------------------------- unwrapping

const MEDIA_TYPE = /^(image|video|audio)Message$/;

/** { actualMsg, mtype } for a quoted view-once, or nulls */
export function unwrapViewOnce(m) {
  if (!m || typeof m !== 'object') return { actualMsg: null, mtype: null };
  const inner = m.viewOnceMessageV2Extension?.message || m.viewOnceMessageV2?.message || m.viewOnceMessage?.message;
  if (inner) return { actualMsg: inner, mtype: Object.keys(inner).find((k) => MEDIA_TYPE.test(k)) || null };
  for (const mtype of ['imageMessage', 'videoMessage', 'audioMessage']) {
    if (m[mtype]?.viewOnce) return { actualMsg: { [mtype]: m[mtype] }, mtype };
  }
  return { actualMsg: null, mtype: null };
}

/** true when the (quoted) message is a view-once of any shape */
export function isViewOnce(quotedMsg) {
  if (!quotedMsg || typeof quotedMsg !== 'object') return false;
  return !!(
    quotedMsg.viewOnceMessageV2 || quotedMsg.viewOnceMessageV2Extension || quotedMsg.viewOnceMessage ||
    quotedMsg.viewOnce || quotedMsg.imageMessage?.viewOnce || quotedMsg.videoMessage?.viewOnce ||
    quotedMsg.audioMessage?.viewOnce
  );
}

// A media key can be a Buffer / Uint8Array, or (after a JSON round trip) { type: 'Buffer', data: [...] }
export function reviveBytes(value) {
  if (!value) return value;
  if (value instanceof Uint8Array) return value;
  if (value.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
  if (typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value);
    if (keys.length && keys.every((k) => /^\d+$/.test(k))) return Buffer.from(Object.values(value));
  }
  if (typeof value === 'string') { try { return Buffer.from(value, 'base64'); } catch { return value; } }
  return value;
}

/** a copy of the media object whose byte fields are real Buffers again */
function fixMedia(media) {
  if (!media) return media;
  const copy = { ...media };
  for (const k of ['mediaKey', 'fileEncSha256', 'fileSha256']) if (copy[k]) copy[k] = reviveBytes(copy[k]);
  return copy;
}

export const hasMediaKey = (media) => !!reviveBytes(media?.mediaKey)?.length;

/** the contextInfo (with quotedMessage) of a reply, whatever message type carries it */
export function getReplyContext(message) {
  let m = message;
  for (let i = 0; i < 5 && m; i++) {
    const inner = m.ephemeralMessage?.message || m.deviceSentMessage?.message ||
      m.documentWithCaptionMessage?.message || m.editedMessage?.message;
    if (!inner) break;
    m = inner;
  }
  if (!m) return null;
  for (const key of Object.keys(m)) {
    const ctx = m[key]?.contextInfo;
    if (ctx?.quotedMessage && ctx?.stanzaId) return ctx;
  }
  return null;
}

/** one line to tell why: which client sent the reply / the view-once (ids starting 3EB0 = WhatsApp Web/Desktop or a bot) */
export function logNoKey(cmd, msg, ctx, media) {
  const fields = Object.keys(media || {})
    .filter((k) => media[k] != null && !(Array.isArray(media[k]) && !media[k].length))
    .join(',');
  console.log(
    `[${cmd}] no media key · reply id ${String(msg.key?.id).slice(0, 6)} · view-once id ${String(ctx?.stanzaId).slice(0, 6)} · fields: ${fields}`
  );
}

// ---------------------------------------------------------------- download

// 3 tries: the media CDN (mmg.whatsapp.net) sometimes times out on connect
export async function download(media, mtype, tries = 3) {
  const fixed = fixMedia(media);
  for (let i = 1; ; i++) {
    try {
      const stream = await downloadContentFromMessage(fixed, mtype.replace('Message', ''));
      const chunks = [];
      for await (const c of stream) chunks.push(c);
      return Buffer.concat(chunks);
    } catch (err) {
      if (i >= tries) throw err;
      console.log(`[vv] download try ${i} failed (${err.cause?.code || err.message}), retrying`);
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
}

// ---------------------------------------------------------------- arrival cache

// message id -> { buffer, mtype, caption }
// memory: capped at 50 (videos are big). disk: kept 24 hours so a restart does not lose them.
const cache = new Map();
const CACHE_LIMIT = 50;
const MAX_BYTES = 50 * 1024 * 1024;
const DISK_DIR = path.join(os.tmpdir(), 'hans-vv');
const KEEP_MS = 24 * 60 * 60 * 1000;
try { fs.mkdirSync(DISK_DIR, { recursive: true }); } catch {}

const diskName = (id) => path.join(DISK_DIR, String(id).replace(/[^\w-]/g, '_'));

function saveToDisk(id, entry) {
  try {
    fs.writeFileSync(diskName(id) + '.bin', entry.buffer);
    fs.writeFileSync(diskName(id) + '.json', JSON.stringify({ mtype: entry.mtype, caption: entry.caption }));
  } catch {}
}

function loadFromDisk(id) {
  try {
    const meta = JSON.parse(fs.readFileSync(diskName(id) + '.json', 'utf8'));
    return { buffer: fs.readFileSync(diskName(id) + '.bin'), mtype: meta.mtype, caption: meta.caption || '' };
  } catch { return undefined; }
}

function sweepDisk() {
  try {
    for (const f of fs.readdirSync(DISK_DIR)) {
      const full = path.join(DISK_DIR, f);
      if (Date.now() - fs.statSync(full).mtimeMs > KEEP_MS) fs.unlinkSync(full);
    }
  } catch {}
}
sweepDisk();
setInterval(sweepDisk, 60 * 60 * 1000).unref();

/** Arrival-cached view-once by message id, or undefined */
export function getCachedViewOnce(id) {
  if (!id) return undefined;
  const hit = cache.get(id);
  if (hit) return hit;
  const saved = loadFromDisk(id);
  if (saved) cache.set(id, saved);
  return saved;
}

/** { actualMsg, mtype, media } when an INCOMING message is a view-once photo / video / voice note, else null */
export function getIncomingViewOnce(msg) {
  let m = msg?.message;
  if (!m) return null;
  for (let i = 0; i < 3; i++) {
    const inner = m.ephemeralMessage?.message || m.documentWithCaptionMessage?.message || m.deviceSentMessage?.message;
    if (!inner) break;
    m = inner;
  }
  const { actualMsg, mtype } = unwrapViewOnce(m);
  return mtype ? { actualMsg, mtype, media: actualMsg[mtype] } : null;
}

const pending = new Map(); // message id -> download in progress (so .vv and antiviewonce never download twice)

/**
 * Call for every incoming message; never throws.
 * Resolves to { buffer, mtype, caption } when the message is a view-once whose media could be saved, else null.
 */
export function cacheViewOnce(msg, downloader = download) {
  const id = msg?.key?.id;
  if (!id) return Promise.resolve(null);
  if (cache.has(id)) return Promise.resolve(cache.get(id));
  if (pending.has(id)) return pending.get(id);

  const job = (async () => {
    try {
      const found = getIncomingViewOnce(msg);
      if (!found || !hasMediaKey(found.media)) return null;
      const buffer = await downloader(found.media, found.mtype);
      if (!buffer?.length || buffer.length > MAX_BYTES) return null;
      const entry = { buffer, mtype: found.mtype, caption: found.media.caption || '' };
      cache.set(id, entry);
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
      saveToDisk(id, entry);
      console.log(`[vv] cached view-once ${found.mtype} ${String(id).slice(0, 6)} (${Math.round(buffer.length / 1024)} KB)`);
      return entry;
    } catch (err) {
      console.log('[vv] arrival cache failed:', err.message);
      return null;
    } finally {
      pending.delete(id);
    }
  })();
  pending.set(id, job);
  return job;
}

/** { buffer, mtype, caption } for the quoted view-once: arrival cache first, then the reply's copy; null if no key */
export async function getViewOnceMedia(ctx, actualMsg, mtype) {
  const hit = getCachedViewOnce(ctx?.stanzaId);
  if (hit) return hit;
  const media = actualMsg?.[mtype];
  if (!hasMediaKey(media)) return null;
  return { buffer: await download(media, mtype), mtype, caption: media.caption || '' };
}

// ---------------------------------------------------------------- command helpers

/** where .vv2 sends: the command user's own chat (never a group) */
export function dmJid(sock, msg) {
  let jid = msg.key?.participant || msg.key?.remoteJid || '';
  if (msg.key?.fromMe || String(jid).endsWith('@g.us')) {
    // the owner is the bot's own account
    jid = msg.key?.fromMe ? (sock.user?.id || jid) : (msg.key?.participant || '');
  }
  return String(jid).replace(/:\d+@/, '@');
}

/** the message payload for a revealed view-once */
export function buildPayload({ buffer, mtype, caption }) {
  if (/video/.test(mtype)) return { video: buffer, caption, mimetype: 'video/mp4' };
  if (/image/.test(mtype)) return { image: buffer, caption, mimetype: 'image/jpeg' };
  return { audio: buffer, ptt: true, mimetype: 'audio/ogg; codecs=opus' };
}

/**
 * The whole .vv / .vv2 flow. `raw` is the original (not JSON-cloned) message of the reply.
 * toDm = false: reveal in the same chat (.vv). toDm = true: reveal in the user's DM (.vv2).
 */
export async function revealViewOnce(sock, raw, { command = 'vv', toDm = false } = {}) {
  const chatId = raw.key.remoteJid;
  const say = (text) => sock.sendMessage(chatId, { text }, { quoted: raw });

  const ctx = getReplyContext(raw.message);
  if (!ctx) {
    return say(toDm
      ? '🗑️ Reply to a *view-once* message.\nIt will be sent to your DM.'
      : '🗑️ Reply to a *view-once* message.');
  }

  const quotedMsg = ctx.quotedMessage;
  if (!isViewOnce(quotedMsg)) return say('❌ This is not a view-once message!');

  const { actualMsg, mtype: quotedType } = unwrapViewOnce(quotedMsg);

  let dest = chatId;
  if (toDm) {
    dest = dmJid(sock, raw);
    if (!dest || dest.endsWith('@g.us') || dest.endsWith('@broadcast')) return say('❌ Could not find your DM.');
  }

  const got = await getViewOnceMedia(ctx, actualMsg, quotedType);
  if (!got && !quotedType) return say('❌ Unsupported view-once message type.');
  if (!got) {
    logNoKey(command, raw, ctx, actualMsg[quotedType]);
    return say(noKeyText(command));
  }

  const payload = buildPayload(got);
  await sock.sendMessage(dest, payload, dest === chatId ? { quoted: raw } : {});
  if (dest !== chatId) await say('✅ Sent to your DM.');
}

/** remove a view-once from memory and disk (anti-delete calls this after recovering it) */
export function forgetViewOnce(id) {
  cache.delete(id);
  for (const ext of ['.bin', '.json']) { try { fs.unlinkSync(diskName(id) + ext); } catch {} }
}
