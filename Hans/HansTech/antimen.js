import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage, findParticipant, jidUser } from '../../lib/groupAdmin.js';
import config from '../../config.js';
import fs from 'fs';

const MAX_WARNS = 4; // 4 warnings, 5th = kick

const NEWSLETTER_CONTEXT = {
  forwardingScore: 5,
  isForwarded: true,
  forwardedNewsletterMessageInfo: {
    newsletterName: "HansTz - Vortex-Xmd",
    newsletterJid: "120363421513037430@newsletter",
  }
};

// -------------------- JSON HELPERS (allsettings.json -> "antimention") --------------------
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function readJSON() {
  try { return readAll().antimention || {}; } catch { return {}; }
}

function writeJSON(value) {
  const all = readAll();
  all.antimention = value;
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

try { if (!readAll().antimention) writeJSON({}); } catch (e) { console.error('allsettings.json:', e.message); }

function ownerNumber() {
  try { return readAll().owner?.number || ''; } catch { return ''; }
}

// Group JID activation only (NO bot number)
function isGroupActive(groupJid) {
  const data = readJSON();
  return !!(data[groupJid] && data[groupJid].active === true);
}

function setGroupActive(groupJid, state) {
  const data = readJSON();
  for (const k of Object.keys(data)) {
    if (!k.endsWith('@g.us') && typeof data[k] === 'boolean') delete data[k];
  }
  if (!data[groupJid] || typeof data[groupJid] !== 'object') {
    data[groupJid] = { active: false, warns: {} };
  }
  data[groupJid].active = !!state;
  if (!data[groupJid].warns) data[groupJid].warns = {};
  writeJSON(data);
}

// -------------------- RANDOM WARN MESSAGES --------------------
const WARN_MESSAGES = [
  "🚫 Hey @{user}, mentioning group status is not allowed here!",
  "⚠️ @{user}, that's a warning. Stop mentioning group status.",
  "🛑 @{user}, you've been warned. Mentioning status is forbidden in this group.",
  "📛 @{user}, this is your warning. Do not mention status in group.",
  "⚠️ @{user}, please stop! Mentioning group status is against group rules.",
  "🚨 @{user}, warning issued. Mention status again and you'll be kicked.",
  "❗ @{user}, this is not allowed. Stop mentioning group status.",
  "🔥 @{user}, you've been warned. Keep it up and you're out.",
];

function randomWarn(userTag) {
  const msg = WARN_MESSAGES[Math.floor(Math.random() * WARN_MESSAGES.length)];
  return msg.replace('{user}', userTag);
}

// -------------------- DEDUP --------------------
if (!global.antimentionProcessed) global.antimentionProcessed = new Set();

function markProcessed(id) {
  if (global.antimentionProcessed.has(id)) return true;
  global.antimentionProcessed.add(id);
  if (global.antimentionProcessed.size > 1000) {
    global.antimentionProcessed.delete(global.antimentionProcessed.values().next().value);
  }
  return false;
}

// -------------------- DETECT "THIS GROUP WAS MENTIONED" --------------------
// Only the real status-mention message counts. Replying to a status,
// quoting one, or writing the word "status" is NOT a mention.
function isStatusMention(msg) {
  let m = msg.message;
  for (let i = 0; m && i < 5; i++) {
    if (m.groupStatusMentionMessage || m.statusMentionMessage || m.groupMentionedMessage ||
      m.groupStatusMessage || m.groupStatusMessageV2) return true;
    const type = m.protocolMessage?.type;
    if (type === 25 || type === 'STATUS_MENTION_MESSAGE') return true;
    m = m.ephemeralMessage?.message || m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message || m.futureProofMessage?.message;
  }
  return false;
}

// -------------------- ACTION --------------------
async function handleStatusMention(Matrix, msg, groupJid) {
  // Me and my bot: never
  if (msg.key.fromMe || !msg.key.participant) return;

  const senderIds = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn, msg.participant]
    .filter(j => typeof j === 'string' && j.includes('@'));

  let participants;
  try { participants = (await Matrix.groupMetadata(groupJid)).participants; }
  catch { return; } // can't check who is admin -> do nothing

  const person = findParticipant(participants, senderIds);
  const allIds = [...senderIds, person?.id, person?.lid, person?.phoneNumber].filter(Boolean);
  const mine = [Matrix.user?.id, Matrix.user?.lid, config.OWNER_NUMBER, ownerNumber()].map(jidUser).filter(Boolean);
  if (person?.admin || allIds.some(j => mine.includes(jidUser(j)))) return; // owner / admins: never

  // 1. Delete for everyone (needs the bot to be admin)
  const botPart = findParticipant(participants, [Matrix.user?.id, Matrix.user?.lid].filter(Boolean));
  let deleted = false;
  if (!botPart || botPart.admin) {
    try {
      await Matrix.sendMessage(groupJid, {
        delete: { remoteJid: groupJid, fromMe: false, id: msg.key.id, participant: msg.key.participant },
      });
      deleted = true;
    } catch (err) {
      console.error('Antimention delete failed:', err.message);
    }
  }

  // 2. Warn, then kick
  const offender = msg.key.participant;
  const tag = offender.split('@')[0].split(':')[0];
  const data = readJSON();
  const group = data[groupJid];
  group.warns ||= {};
  const warns = (group.warns[offender] || 0) + 1;
  group.warns[offender] = warns;
  const kick = warns > MAX_WARNS;
  if (kick) delete group.warns[offender];
  writeJSON(data);

  const text = kick
    ? `🚨 @${tag} has reached ${MAX_WARNS + 1} warnings.\n\n👢 *Kicking from group...*`
    : `${randomWarn(tag)}\n\n${deleted ? '🗑️ Mention-status message deleted.' : '⚠️ Make me admin so I can delete it.'}\n⚠️ *Warning ${warns}/${MAX_WARNS}*`;

  await Matrix.sendMessage(groupJid, { text, mentions: [offender], contextInfo: { ...NEWSLETTER_CONTEXT } }).catch(() => {});
  if (kick) await Matrix.groupParticipantsUpdate(groupJid, [offender], 'remove').catch(() => {});
}

// -------------------- SETUP LISTENER --------------------
const attached = new WeakSet();

function setupListener(Matrix) {
  if (attached.has(Matrix)) return;
  attached.add(Matrix);

  Matrix.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages) {
      try {
        const from = msg?.key?.remoteJid;
        if (!from?.endsWith('@g.us') || !msg.message) continue;
        if (!isGroupActive(from) || !isStatusMention(msg)) continue;
        // ignore old messages that arrive again after a restart
        const sentAt = Number(msg.messageTimestamp?.low ?? msg.messageTimestamp ?? 0);
        if (sentAt && Date.now() / 1000 - sentAt > 120) continue;
        if (markProcessed(msg.key.id)) continue;
        await handleStatusMention(Matrix, msg, from);
      } catch (err) {
        console.error('Antimention error:', err.message);
      }
    }
  });
}

// Start by itself after every restart
setInterval(() => { for (const s of global.allSockets?.() || []) if (s?.ev) setupListener(s); }, 1000).unref();

// -------------------- COMMAND (GROUP ONLY) --------------------
cmd({
  pattern: "antimention",
  alias: ["antimen", "am"],
  desc: "Delete & warn/kick non-admin members who mention group status (group only)",
  category: "tools",
  react: "🚫",
  isGroup: true,
}, async (m, Matrix) => {
  if (!m.from.endsWith('@g.us')) {
    return m.reply("❌ This command can only be used inside a group.");
  }

  const botNumber = await Matrix.decodeJid(Matrix.user.id);
  const number = botNumber.split('@')[0];
  const senderJid = m.sender || m.key?.participant || m.participant || (m.key?.fromMe ? botNumber : m.from);

  const isCreator = isOwnerMessage(Matrix, m);
  let isAdminUser = false;
  try { isAdminUser = !!findParticipant((await Matrix.groupMetadata(m.from)).participants, senderJid)?.admin; } catch {}
  const text = (m.text || '').trim().toLowerCase();

  // Allow both bot owner AND group admin (even if owner is not group admin)
  if (!isCreator && !isAdminUser) {
    return m.reply("*Only group admin or bot owner*");
  }

  const groupJid = m.from;
  const data = readJSON();
  const current = data[groupJid]?.active === true ? 'on' : 'off';
  const prefix = m.prefix;

  if (!text) {
    return m.reply(
      `🚫 *Anti-Mention (Group Only)*\n\n` +
      `*Group:* ${groupJid}\n` +
      `*Status:* ${current === 'on' ? '✅ ON' : '❌ OFF'}\n` +
      `*Warns:* ${MAX_WARNS} (next = kick)\n\n` +
      `*Usage:*\n` +
      `> ${prefix}antimention on - Enable\n` +
      `> ${prefix}antimention off - Disable\n` +
      `> ${prefix}antimention reset - Reset warns\n` +
      `> ${prefix}antimention status - Show warns`
    );
  }

  if (text === 'on') {
    setGroupActive(groupJid, true);
    return m.reply(`✅ Anti-Mention ON for this group.\n\nNon-admin members who mention group status will have their message *deleted immediately* and get a warning.\nAdmins are ignored.\nAfter ${MAX_WARNS} warnings, the 5th offense = *kick*.`);
  }

  if (text === 'off') {
    setGroupActive(groupJid, false);
    return m.reply('❌ Anti-Mention has been turned OFF for this group.');
  }

  if (text === 'reset') {
    if (!data[groupJid]) data[groupJid] = { active: current === 'on', warns: {} };
    data[groupJid].warns = {};
    writeJSON(data);
    return m.reply('♻️ All anti-mention warnings reset for this group.');
  }

  if (text === 'status') {
    const warns = data[groupJid]?.warns || {};
    if (!Object.keys(warns).length) return m.reply('No warnings recorded in this group.');
    let out = `🚫 *Anti-Mention Warnings*\n\n📌 Group: ${groupJid}\n\n`;
    const mentions = [];
    for (const user in warns) {
      out += `• @${user.split('@')[0]} — ${warns[user]}/${MAX_WARNS}\n`;
      mentions.push(user);
    }
    return Matrix.sendMessage(m.from, { text: out, mentions }, { quoted: m });
  }

  return m.reply(`📌 Usage:\n> ${prefix}antimention on\n> ${prefix}antimention off\n> ${prefix}antimention reset\n> ${prefix}antimention status`);
});