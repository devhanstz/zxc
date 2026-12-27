import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import { cacheViewOnce, getIncomingViewOnce, forgetViewOnce } from '../../lib/viewOnce.js';
import { remember, take, has, forget } from '../../lib/deletedStore.js';
import fs from 'fs';
import { downloadContentFromMessage, getContentType } from '@whiskeysockets/baileys';

// Clean newsletter context exactly like repo.js (2 ticks ✓✓ & visible to everyone)
const NEWSLETTER_CONTEXT = {
  forwardingScore: 5,
  isForwarded: true,
  forwardedNewsletterMessageInfo: {
    newsletterName: "HansTz - Vortex-Xmd",
    newsletterJid: "120363421513037430@newsletter"
  }
};

// -------------------- JSON HELPERS (allsettings.json -> "antidelete") --------------------
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function ensureFile() {
  try {
    if (!readAll().antidelete) writeJSON({ antidelete: false, action: [], active: false });
  } catch (e) { console.error('allsettings.json:', e.message); }
}

function readJSON() {
  let data = {};
  try { data = readAll().antidelete || {}; } catch {}
  return {
    antidelete: data.antidelete === true,
    action: Array.isArray(data.action) ? data.action : [],
    active: data.active === true
  };
}

function writeJSON(value) {
  const all = readAll();
  all.antidelete = {
    antidelete: value.antidelete === true,
    action: Array.isArray(value.action) ? value.action : [],
    active: value.active === true
  };
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

ensureFile();

function isActive() {
  const s = readJSON();
  return s.active === true || s.antidelete === true;
}

function getMode() {
  const s = readJSON();
  if (!s.active && !s.antidelete) return 'off';
  const first = (s.action && s.action[0]) ? String(s.action[0]).toLowerCase() : '';
  if (first === 'all' || first === 'dm') return first;
  return 'dm';
}

// -------------------- READING MESSAGES --------------------
const MAX_MEDIA = 50 * 1024 * 1024;
const MEDIA = { imageMessage: 'Photo', videoMessage: 'Video', audioMessage: 'Voice/Audio', stickerMessage: 'Sticker', documentMessage: 'Document' };

function unwrapMsg(msg) {
  let m = msg?.message;
  for (let i = 0; i < 6 && m; i++) {
    const next = m.ephemeralMessage || m.viewOnceMessage || m.viewOnceMessageV2 || m.viewOnceMessageV2Extension ||
      m.documentWithCaptionMessage || m.deviceSentMessage || m.groupMentionedMessage || m.futureProofMessage;
    if (!next?.message) break;
    m = next.message;
  }
  return m;
}

function describe(message, type) {
  const poll = message.pollCreationMessage || message.pollCreationMessageV2 || message.pollCreationMessageV3;
  return message.conversation || message.extendedTextMessage?.text || message[type]?.caption ||
    (poll && `Poll: ${poll.name} (${(poll.options || []).map(o => o.optionName).join(', ')})`) ||
    (message.contactMessage && `Contact: ${message.contactMessage.displayName}\n${message.contactMessage.vcard}`) ||
    (message.locationMessage && `Location: https://maps.google.com/?q=${message.locationMessage.degreesLatitude},${message.locationMessage.degreesLongitude}`) ||
    (MEDIA[type] ? '' : `(${String(type).replace(/Message.*/, '')} message)`);
}

async function downloadMedia(Matrix, msg, message, type) {
  const read = async node => {
    const chunks = [];
    for await (const chunk of await downloadContentFromMessage(node, type.replace('Message', ''))) chunks.push(chunk);
    return Buffer.concat(chunks);
  };
  try {
    return await read(message[type]);
  } catch {
    try { // ask the phone to upload it again
      const fresh = await Matrix.updateMediaMessage({ key: msg.key, message });
      return await read(fresh.message[type]);
    } catch { return null; }
  }
}

const numberOf = Matrix => Matrix.sessionNumber || String(Matrix.user?.id || '').split(/[:@]/)[0];
const early = new Map(); // deletes that arrived BEFORE their message

// keeps one message; everything slow runs in the background
function keep(Matrix, msg) {
  const id = msg.key?.id;
  if (!id || msg.key.fromMe || msg.key.remoteJid === 'status@broadcast') return;
  const base = {
    key: msg.key,
    from: msg.key.remoteJid,
    sender: msg.key.participant || msg.key.remoteJid,
    pushName: msg.pushName || ''
  };
  const number = numberOf(Matrix);

  const once = getIncomingViewOnce(msg); // view-once: opened by the same reader as .vv
  if (once) {
    remember(number, id, { ...base, viewOnce: true, text: once.media?.caption || '', mediaType: once.mtype,
      mediaMime: once.media?.mimetype || null, mediaPtt: once.mtype === 'audioMessage' },
      cacheViewOnce(msg).then(entry => entry?.buffer || null));
  } else {
    const message = unwrapMsg(msg);
    if (!message) return;
    const type = getContentType(message);
    if (!type || ['protocolMessage', 'senderKeyDistributionMessage', 'reactionMessage', 'pollUpdateMessage', 'keepInChatMessage', 'pinInChatMessage'].includes(type)) return;
    const node = MEDIA[type] ? message[type] : null;
    const small = node && Number(String(node.fileLength || 0)) <= MAX_MEDIA;
    remember(number, id, { ...base, text: describe(message, type), mediaType: node ? type : null,
      mediaMime: node?.mimetype || null, mediaFileName: node?.fileName || null, mediaPtt: !!node?.ptt },
      small ? downloadMedia(Matrix, msg, message, type) : null);
  }

  const waiting = early.get(`${number}/${id}`);
  if (waiting) { early.delete(`${number}/${id}`); handleRevoke(waiting.key, waiting.trigger, Matrix); }
}

// -------------------- LISTENER SETUP --------------------
if (!global.antideleteInitedSockets) global.antideleteInitedSockets = new WeakSet();

function setupListener(Matrix) {
  if (!Matrix?.ev?.on || global.antideleteInitedSockets.has(Matrix)) return;
  global.antideleteInitedSockets.add(Matrix);

  Matrix.ev.on('messages.upsert', ({ messages }) => {
    for (const msg of messages) {
      try { // one bad message never stops the others
        if (!msg?.message) {
          // WhatsApp sometimes announces a view-once without giving linked devices its content
          if (msg?.key?.isViewOnce && !msg.key.fromMe && isActive()) {
            remember(numberOf(Matrix), msg.key.id, { key: msg.key, from: msg.key.remoteJid,
              sender: msg.key.participant || msg.key.remoteJid, viewOnce: true,
              text: 'WhatsApp did not send this view-once content to the bot' }, null);
          }
          continue;
        }
        const protocol = unwrapMsg(msg)?.protocolMessage;
        if (protocol) {
          if (protocol.type === 0 || protocol.type === 'REVOKE') handleRevoke(protocol.key, msg, Matrix);
          continue;
        }
        if (isActive()) keep(Matrix, msg);
      } catch (err) {
        console.error('Antidelete store error:', err.message);
      }
    }
  });

  Matrix.ev.on('messages.update', (updates) => {
    for (const update of updates) {
      const u = update.update;
      if (u?.messageStubType === 1 || u?.messageStubType === 68) {
        handleRevoke(update.key, { key: u.key || update.key }, Matrix);
      }
    }
  });

  console.log('🛡️ Antidelete listener attached');
}

// -------------------- REVOKE HANDLER --------------------
async function handleRevoke(deletedKey, triggerMsg, Matrix) {
  try {
    if (!deletedKey?.id) return;
    const mode = getMode();
    if (mode === 'off') return;
    const number = numberOf(Matrix);

    // Deleted by me or by my bot (antilink, antimention, .del): stay silent
    if (triggerMsg.key?.fromMe || global.botDeleted?.has(deletedKey.id)) {
      if (await take(number, deletedKey.id)) await forget(number, deletedKey.id);
      return;
    }

    if (!has(number, deletedKey.id)) { // the message may still be on its way: report it when it arrives
      early.set(`${number}/${deletedKey.id}`, { key: deletedKey, trigger: triggerMsg });
      if (early.size > 2000) early.delete(early.keys().next().value);
      return;
    }
    const stored = await take(number, deletedKey.id);
    if (!stored) return; // already reported

    const botJid = String(Matrix.user.id).split(/[:@]/)[0] + '@s.whatsapp.net';
    const from = stored.from;
    const isGroup = from?.endsWith('@g.us');

    let locationName = 'Private Chat';
    if (isGroup) {
      try { locationName = (await Matrix.groupMetadata(from)).subject || 'Group'; }
      catch { locationName = 'Group'; }
    }

    const senderJid = stored.sender;
    const deleterJid = triggerMsg.key?.participant || (isGroup ? senderJid : triggerMsg.key?.remoteJid) || senderJid;
    const deleterTag = deleterJid.split('@')[0];
    const senderTag = senderJid.split('@')[0];
    const typeLabel = (stored.viewOnce ? 'View-once ' : '') + (MEDIA[stored.mediaType] || 'Text') +
      (stored.mediaType && !stored.mediaBuffer ? ' (media could not be saved)' : '');

    const header = [
      `「 ⚠️ ANTI-DELETE DETECTED 」`,
      ``,
      `📍 *Location:* ${locationName}`,
      `🗑️ *Deleted By:* @${deleterTag}${isGroup ? (deleterTag !== senderTag ? ' (Admin)' : ' (Member)') : ''}`,
      `👤 *Sent By:* @${senderTag}`,
      `📝 *Type:* ${typeLabel}`,
      ``,
      `💬 *Message:* ${stored.text || 'No text content'}`,
      ``,
      `_Vortex-Xmd_Antidelete_`
    ].join('\n');

    const mentions = [deleterJid, senderJid].filter(j => j && j.includes('@'));
    const contextInfo = { ...NEWSLETTER_CONTEXT, mentionedJid: mentions };
    // a deleted view-once goes only to your own inbox, never back into the chat
    const target = mode === 'dm' || stored.viewOnce ? botJid : from;

    const data = stored.mediaBuffer;
    const text = { text: header, mentions, contextInfo };
    const list = !data ? [text]
      : stored.mediaType === 'imageMessage' ? [{ image: data, caption: header, mentions, contextInfo }]
      : stored.mediaType === 'videoMessage' ? [{ video: data, caption: header, mentions, contextInfo }]
      : stored.mediaType === 'documentMessage' ? [{ document: data, mimetype: stored.mediaMime || 'application/octet-stream', fileName: stored.mediaFileName || 'document', caption: header, mentions, contextInfo }]
      : stored.mediaType === 'audioMessage' ? [text, { audio: data, mimetype: stored.mediaMime || 'audio/ogg; codecs=opus', ptt: stored.mediaPtt, contextInfo }]
      : [text, { sticker: data, contextInfo }];

    let delivered = true;
    for (const content of list) delivered = !!(await deliver(number, Matrix, target, content)) && delivered;
    // recovered and sent: delete it from the bot's storage (if sending failed it stays up to 24 h)
    if (delivered) {
      await forget(number, deletedKey.id);
      if (stored.viewOnce) forgetViewOnce(deletedKey.id);
    }
  } catch (err) {
    console.error('Antidelete revoke error:', err.message);
  }
}

// if sending fails (weak network, reconnecting) try again instead of losing it
async function deliver(number, Matrix, jid, content) {
  for (const wait of [0, 2000, 10000, 30000, 60000]) {
    if (wait) await new Promise(r => setTimeout(r, wait));
    const sock = (global.allSockets?.() || []).find(s => numberOf(s) === number) || Matrix;
    try { return await sock.sendMessage(jid, content); }
    catch (err) { console.error('Antidelete send:', err.message); }
  }
}

// attach the moment a number connects, so the first messages are not missed
(global.socketHooks ||= new Set()).add(setupListener);
for (const s of global.allSockets?.() || []) setupListener(s);

// -------------------- COMMAND --------------------
cmd({
  pattern: "antidelete",
  alias: ["antidel", "ad"],
  desc: "Toggle Anti-Delete protection",
  category: "owner",
  react: "🛡️",
}, async (m, Matrix) => {
  const isCreator = isOwnerMessage(Matrix, m);
  const text = (m.text || '').trim().toLowerCase();

  setupListener(Matrix);

  if (!isCreator) return m.reply("*Only admin*");

  const current = getMode();
  const prefix = m.prefix;

  if (!text) {
    const statusMap = {
      dm: '📥 DM (deleted msgs sent to bot inbox)',
      all: '📢 ALL (resent in same chat)',
      off: '❌ OFF'
    };
    return m.reply(
      `🛡️ *Anti-Delete*\n\n*Status:* ${statusMap[current] || '❌ OFF'}\n\n*Usage:*\n` +
      `> ${prefix}antidelete on - Choose mode\n` +
      `> ${prefix}antidelete dm - Send deleted msgs to DM\n` +
      `> ${prefix}antidelete all - Resend in same chat\n` +
      `> ${prefix}antidelete off - Turn off`
    );
  }

  if (text === 'on') {
    const cur = readJSON();
    writeJSON({
      antidelete: true,
      action: Array.isArray(cur.action) && cur.action.length ? cur.action : [],
      active: true
    });
    return m.reply(
      `📌 *Choose Anti-Delete Mode:*\n\n` +
      `> ${prefix}antidelete dm - Deleted messages sent to bot inbox\n` +
      `> ${prefix}antidelete all - Deleted messages resent in the same chat`
    );
  }

  if (text === 'dm') {
    writeJSON({ antidelete: true, action: ['dm'], active: true });
    return m.reply('✅ Anti-Delete ON - *DM mode*\nDeleted messages will be sent to bot inbox');
  }

  if (text === 'all') {
    writeJSON({ antidelete: true, action: ['all'], active: true });
    return m.reply('✅ Anti-Delete ON - *All mode*\nDeleted messages will be resent in the same chat');
  }

  if (text === 'off') {
    writeJSON({ antidelete: false, action: [], active: false });
    return m.reply('❌ Anti-Delete has been turned OFF');
  }

  return m.reply(
    `📌 Usage:\n> ${prefix}antidelete on\n> ${prefix}antidelete dm\n> ${prefix}antidelete all\n> ${prefix}antidelete off`
  );
});