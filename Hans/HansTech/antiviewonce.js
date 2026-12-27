// Anti-ViewOnce: works like Anti-Delete.
// When a view-once photo / video / voice note arrives, it is opened by itself and sent to you:
//   .antiviewonce on    turn on (DM mode)
//   .antiviewonce dm    send it to the bot's own inbox
//   .antiviewonce all   send it again in the same chat
//   .antiviewonce off   turn off
// The reading of view-once media is in lib/viewOnce.js (the same code .vv uses).
import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import { cacheViewOnce, getIncomingViewOnce } from '../../lib/viewOnce.js';
import fs from 'fs';

const MAX_AGE_MS = 15 * 60 * 1000; // a view-once that waited longer (bot was offline) is not sent

// Clean newsletter context like antidelete (2 ticks ✓✓ & visible to everyone)
const NEWSLETTER_CONTEXT = {
  forwardingScore: 5,
  isForwarded: true,
  forwardedNewsletterMessageInfo: {
    newsletterName: 'HansTz - Vortex-Xmd',
    newsletterJid: '120363421513037430@newsletter',
  },
};

// -------------------- JSON HELPERS (allsettings.json -> "antiviewonce") --------------------
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function readJSON() {
  let data = {};
  try { data = readAll().antiviewonce || {}; } catch {}
  return {
    antiviewonce: data.antiviewonce === true,
    action: Array.isArray(data.action) ? data.action : [],
    active: data.active === true,
  };
}

function writeJSON(value) {
  const all = readAll();
  all.antiviewonce = {
    antiviewonce: value.antiviewonce === true,
    action: Array.isArray(value.action) ? value.action : [],
    active: value.active === true,
  };
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

try { if (!readAll().antiviewonce) writeJSON({ antiviewonce: false, action: [], active: false }); }
catch (e) { console.error('allsettings.json:', e.message); }

function getMode() {
  const s = readJSON();
  if (!s.active && !s.antiviewonce) return 'off';
  const first = s.action[0] ? String(s.action[0]).toLowerCase() : '';
  return first === 'all' || first === 'dm' ? first : 'dm';
}

// -------------------- RECOVER AND SEND --------------------
const LABELS = { imageMessage: 'Photo', videoMessage: 'Video', audioMessage: 'Voice/Audio' };
const handled = new Set(); // message ids already sent (the same message can be delivered twice)

async function sendRecovered(Matrix, msg, entry, mode) {
  let botJid = '';
  try {
    if (typeof Matrix.decodeJid === 'function' && Matrix.user?.id) botJid = await Matrix.decodeJid(Matrix.user.id);
  } catch {}
  if (!botJid && Matrix.user?.id) {
    const raw = String(Matrix.user.id);
    botJid = raw.includes('@') ? raw : raw.split(':')[0] + '@s.whatsapp.net';
  }
  botJid = botJid.replace(/:\d+@/, '@'); // no device number

  const from = msg.key.remoteJid;
  const isGroup = from?.endsWith('@g.us');
  let locationName = 'Private Chat';
  if (isGroup) {
    try { locationName = (await Matrix.groupMetadata(from)).subject || 'Group'; } catch { locationName = 'Group'; }
  }

  const senderJid = msg.key.participant || from;
  const senderTag = senderJid.split('@')[0].split(':')[0];
  const { buffer, mtype, caption } = entry;

  const header = [
    `「 👁️ ANTI-VIEWONCE DETECTED 」`,
    ``,
    `📍 *Location:* ${locationName}`,
    `👤 *Sent By:* @${senderTag}`,
    `📝 *Type:* ${LABELS[mtype] || 'Media'}`,
    ``,
    `💬 *Caption:* ${caption || 'No caption'}`,
    ``,
    `_Vortex-Xmd_Antiviewonce_`,
  ].join('\n');

  const mentions = senderJid.includes('@') ? [senderJid] : [];
  const contextInfo = { ...NEWSLETTER_CONTEXT, ...(mentions.length ? { mentionedJid: mentions } : {}) };
  const withMentions = mentions.length ? { mentions } : {};
  const target = mode === 'dm' ? (botJid || from) : from;

  if (/video/.test(mtype)) {
    await Matrix.sendMessage(target, { video: buffer, caption: header, mimetype: 'video/mp4', ...withMentions, contextInfo });
  } else if (/image/.test(mtype)) {
    await Matrix.sendMessage(target, { image: buffer, caption: header, mimetype: 'image/jpeg', ...withMentions, contextInfo });
  } else {
    await Matrix.sendMessage(target, { text: header, ...withMentions, contextInfo });
    await Matrix.sendMessage(target, { audio: buffer, ptt: true, mimetype: 'audio/ogg; codecs=opus', contextInfo });
  }
}

// -------------------- LISTENER SETUP (same pattern as antidelete) --------------------
if (!global.antiviewonceInitedSockets) global.antiviewonceInitedSockets = new WeakSet();

function setupListener(Matrix) {
  try {
    if (!Matrix || !Matrix.ev || typeof Matrix.ev.on !== 'function') return;
    if (global.antiviewonceInitedSockets.has(Matrix)) return;
    global.antiviewonceInitedSockets.add(Matrix);

    Matrix.ev.on('messages.upsert', async ({ messages }) => {
      for (const msg of messages || []) {
        try {
          if (!msg?.message || msg.key?.fromMe || msg.key?.remoteJid === 'status@broadcast') continue;
          const found = getIncomingViewOnce(msg);
          if (!found) continue;

          const mode = getMode();
          if (mode === 'off') continue;

          const id = msg.key.id;
          if (!id || handled.has(id)) continue;
          handled.add(id);
          if (handled.size > 1000) handled.delete(handled.values().next().value);

          const stamp = msg.messageTimestamp;
          const seconds = Number(stamp?.toNumber?.() ?? stamp?.low ?? stamp) || 0;
          if (seconds && Date.now() - seconds * 1000 > MAX_AGE_MS) continue;

          const entry = await cacheViewOnce(msg); // saves it for .vv too
          if (!entry) {
            // WhatsApp did not send the media with this view-once (the number must be paired as Android)
            console.log(`[antiviewonce] no media key · id ${String(id).slice(0, 6)} · the media was not delivered`);
            continue;
          }
          await sendRecovered(Matrix, msg, entry, mode);
          console.log(`👁️ Anti-ViewOnce sent (${mode}) from ${(msg.key.participant || msg.key.remoteJid || '').split('@')[0]}`);
        } catch (err) {
          console.error('Antiviewonce error:', err.message);
        }
      }
    });

    console.log('👁️ Antiviewonce listener attached');
  } catch (err) {
    console.error('Antiviewonce setupListener error:', err.message);
  }
}

// -------------------- PERSISTENT SOCKET AUTO-ATTACH --------------------
function autoAttach() {
  try { for (const s of global.allSockets?.() || []) setupListener(s); } catch {} // every paired number
}

autoAttach();
if (!global.antiviewonceAutoAttachTimer) {
  global.antiviewonceAutoAttachTimer = setInterval(autoAttach, 1000);
  global.antiviewonceAutoAttachTimer.unref?.();
}

// -------------------- COMMAND --------------------
cmd({
  pattern: 'antiviewonce',
  alias: ['antivv', 'antivo', 'avo'],
  desc: 'Open view-once messages automatically',
  category: 'owner',
  react: '👁️',
}, async (m, Matrix) => {
  setupListener(Matrix);
  if (!isOwnerMessage(Matrix, m)) return m.reply('*Only admin*');

  const text = (m.text || '').trim().toLowerCase();
  const prefix = m.prefix;
  const current = getMode();

  if (!text) {
    const statusMap = {
      dm: '📥 DM (view-once sent to bot inbox)',
      all: '📢 ALL (resent in same chat)',
      off: '❌ OFF',
    };
    return m.reply(
      `👁️ *Anti-ViewOnce*\n\n*Status:* ${statusMap[current]}\n\n*Usage:*\n` +
      `> ${prefix}antiviewonce on - Turn on (DM mode)\n` +
      `> ${prefix}antiviewonce dm - Send view-once to DM\n` +
      `> ${prefix}antiviewonce all - Resend in same chat\n` +
      `> ${prefix}antiviewonce off - Turn off`
    );
  }

  if (text === 'on' || text === 'dm') {
    writeJSON({ antiviewonce: true, action: ['dm'], active: true });
    return m.reply('✅ Anti-ViewOnce ON - *DM mode*\nEvery view-once photo, video and voice note is opened and sent to the bot inbox.');
  }

  if (text === 'all') {
    writeJSON({ antiviewonce: true, action: ['all'], active: true });
    return m.reply('✅ Anti-ViewOnce ON - *All mode*\nEvery view-once is opened and resent in the same chat.');
  }

  if (text === 'off') {
    writeJSON({ antiviewonce: false, action: [], active: false });
    return m.reply('❌ Anti-ViewOnce has been turned OFF');
  }

  return m.reply(`📌 Usage:\n> ${prefix}antiviewonce on\n> ${prefix}antiviewonce dm\n> ${prefix}antiviewonce all\n> ${prefix}antiviewonce off`);
});
