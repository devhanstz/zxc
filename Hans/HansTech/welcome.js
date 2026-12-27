// Welcome and goodbye messages with a picture card.
//   .welcome on     welcome AND goodbye messages on (this group)
//   .welcome off    both off
//   .goodbye on|off only the goodbye message
// Saved per group in the number's own allsettings.json -> "welcome" -> <group jid>.
// The cards come from the Knight card API (welcome: aurora theme, goodbye: royal theme).
import { cmd } from '../../lib/commandRegistry.js';
import { checkGroupAdmins, jidUser } from '../../lib/groupAdmin.js';
import fs from 'fs';

const API = 'https://knightbotapi.stream/api/card';
const API_KEY = process.env.CARD_API_KEY || 'Knight';
const DEFAULT_PIC = 'https://i.pravatar.cc/400?img=12'; // used when the member has no visible profile picture

const NEWSLETTER_CONTEXT = {
  forwardingScore: 5,
  isForwarded: true,
  forwardedNewsletterMessageInfo: {
    newsletterName: 'HansTz - Vortex-Xmd',
    newsletterJid: '120363421513037430@newsletter',
  },
};

// -------------------- JSON HELPERS (allsettings.json -> "welcome") --------------------
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function readData() {
  try { return readAll().welcome || {}; } catch { return {}; }
}

function writeData(value) {
  const all = readAll();
  all.welcome = value;
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

try { if (!readAll().welcome) writeData({}); } catch (e) { console.error('allsettings.json:', e.message); }

// shape: { "<group>@g.us": { welcome: true|false, goodbye: true|false } }
const groupSettings = groupJid => {
  const g = readData()[groupJid] || {};
  return { welcome: g.welcome === true, goodbye: g.goodbye === true };
};

function saveGroupSettings(groupJid, patch) {
  const data = readData();
  data[groupJid] = { ...groupSettings(groupJid), ...patch };
  writeData(data);
}

// -------------------- THE CARD --------------------
// The API answers { success, result }. result is normally the link of the picture.
async function makeCard(kind, { name, groupText, count, pic }) {
  const theme = kind === 'welcome' ? 'aurora' : 'royal';
  const url = `${API}/${kind}?apikey=${encodeURIComponent(API_KEY)}&name=${encodeURIComponent(name)}` +
    `&group=${encodeURIComponent(groupText)}&count=${count}&pic=${encodeURIComponent(pic)}&theme=${theme}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const { success, result } = await res.json();
  if (!success || !result) return null;
  const value = typeof result === 'string' ? result : (result.url || result.image || result.card || '');
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return { url: value };
  const base64 = value.replace(/^data:image\/\w+;base64,/, '');
  return { buffer: Buffer.from(base64, 'base64') };
}

async function sendWithCard(Matrix, groupJid, card, text, mentions) {
  const extra = { caption: text, mentions, contextInfo: { ...NEWSLETTER_CONTEXT, mentionedJid: mentions } };
  if (card.buffer) return Matrix.sendMessage(groupJid, { image: card.buffer, ...extra });
  try {
    return await Matrix.sendMessage(groupJid, { image: { url: card.url }, ...extra });
  } catch {
    // WhatsApp could not load the link: download the picture ourselves and send it
    const res = await fetch(card.url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error('card download failed');
    return Matrix.sendMessage(groupJid, { image: Buffer.from(await res.arrayBuffer()), ...extra });
  }
}

// -------------------- THE EVENT --------------------
const recent = new Map(); // the same event can arrive twice
const seenRecently = key => {
  const now = Date.now();
  if (now - (recent.get(key) || 0) < 30_000) return true;
  recent.set(key, now);
  if (recent.size > 500) recent.delete(recent.keys().next().value);
  return false;
};

const shorten = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

async function handleUpdate(Matrix, update) {
  const { id: groupJid, participants, action, author } = update || {};
  if (!groupJid?.endsWith('@g.us') || (action !== 'add' && action !== 'remove')) return;

  const kind = action === 'add' ? 'welcome' : 'goodbye';
  if (!groupSettings(groupJid)[kind]) return;

  let meta;
  try { meta = await Matrix.groupMetadata(groupJid); } catch { return; }
  const mine = [Matrix.user?.id, Matrix.user?.lid].map(jidUser).filter(Boolean);

  for (const p of participants || []) {
    const jid = typeof p === 'string' ? p : p?.id;
    if (!jid) continue;
    const phone = typeof p === 'object' ? p.phoneNumber : '';
    const users = [jid, phone].map(jidUser).filter(Boolean);
    if (users.some(u => mine.includes(u))) continue; // the bot itself joined or left
    if (seenRecently(`${groupJid}|${action}|${users[0]}`)) continue;

    try {
      const tag = users[0];
      const subject = meta.subject || 'the group';
      const count = meta.participants?.length || 0;
      const number = jidUser(phone) || tag;

      let pic = DEFAULT_PIC;
      try { pic = (await Matrix.profilePictureUrl(phone || jid, 'image')) || DEFAULT_PIC; } catch {}

      const removedByAdmin = kind === 'goodbye' && author && jidUser(author) !== tag;
      const groupText = kind === 'welcome'
        ? `welcome to ${shorten(subject, 30)} 🥰`
        : `${removedByAdmin ? 'removed from' : 'left'} ${shorten(subject, 30)} 🥺`;

      const text = kind === 'welcome'
        ? `👋 *WELCOME* 🥰\n\n@${tag} welcome to *${subject}*!\n👥 You are member *${count}*\n` +
          (meta.desc ? `\n📜 *Group rules:*\n${shorten(String(meta.desc), 300)}\n` : '') +
          `\n_Vortex-Xmd_`
        : `👋 *GOODBYE* 🥺\n\n@${tag} ${removedByAdmin ? 'was removed from' : 'left'} *${subject}*.\n` +
          `👥 We are now *${count}* members.\n\n_Vortex-Xmd_`;

      const mentions = [jid];
      let card = null;
      try { card = await makeCard(kind, { name: number, groupText, count, pic }); }
      catch (err) { console.log(`[${kind}] card api failed: ${err.message}`); }

      if (card) {
        try { await sendWithCard(Matrix, groupJid, card, text, mentions); continue; }
        catch (err) { console.log(`[${kind}] could not send the card: ${err.message}`); }
      }
      // the card is not available: the message still goes out as text
      await Matrix.sendMessage(groupJid, { text, mentions, contextInfo: { ...NEWSLETTER_CONTEXT, mentionedJid: mentions } });
    } catch (err) {
      console.error(`${kind} error:`, err.message);
    }
  }
}

// -------------------- LISTENER (same pattern as antimention) --------------------
const attached = new WeakSet();

function setupListener(Matrix) {
  if (attached.has(Matrix)) return;
  attached.add(Matrix);
  Matrix.ev.on('group-participants.update', update => {
    handleUpdate(Matrix, update).catch(err => console.error('Welcome error:', err.message));
  });
}

// Starts by itself for every paired number, also after a restart
setInterval(() => { for (const s of global.allSockets?.() || []) if (s?.ev) setupListener(s); }, 1000).unref();

// -------------------- COMMANDS --------------------
async function adminOnly(m, Matrix) {
  if (!m.from.endsWith('@g.us')) { await m.reply('❌ This command can only be used inside a group.'); return false; }
  setupListener(Matrix);
  try {
    const participants = (await Matrix.groupMetadata(m.from)).participants;
    if (checkGroupAdmins(Matrix, participants, m).isAdmins) return true;
  } catch {}
  await m.reply('*🚫 Only group admins or the bot owner can use this command.*');
  return false;
}

const label = on => (on ? '✅ ON' : '❌ OFF');

cmd({
  pattern: 'welcome',
  alias: ['welcomemsg', 'wlc'],
  desc: 'Welcome and goodbye messages for this group (on/off)',
  category: 'group',
  react: '👋',
}, async (m, Matrix) => {
  if (!(await adminOnly(m, Matrix))) return;
  const text = (m.text || '').trim().toLowerCase();
  const prefix = m.prefix;

  if (text === 'on') {
    saveGroupSettings(m.from, { welcome: true, goodbye: true });
    return m.reply('✅ Welcome and goodbye messages are ON for this group.\n👋 New members get a welcome card.\n🥺 Members who leave get a goodbye card.');
  }
  if (text === 'off') {
    saveGroupSettings(m.from, { welcome: false, goodbye: false });
    return m.reply('❌ Welcome and goodbye messages are OFF for this group.');
  }
  const s = groupSettings(m.from);
  return m.reply(
    `👋 *Welcome / Goodbye*\n\n*Welcome:* ${label(s.welcome)}\n*Goodbye:* ${label(s.goodbye)}\n\n*Usage:*\n` +
    `> ${prefix}welcome on - Welcome + goodbye on\n> ${prefix}welcome off - Both off\n` +
    `> ${prefix}goodbye on|off - Only the goodbye message`
  );
});

cmd({
  pattern: 'goodbye',
  alias: ['goodbyemsg', 'bye'],
  desc: 'Goodbye message when a member leaves (on/off)',
  category: 'group',
  react: '🥺',
}, async (m, Matrix) => {
  if (!(await adminOnly(m, Matrix))) return;
  const text = (m.text || '').trim().toLowerCase();
  if (text === 'on' || text === 'off') {
    saveGroupSettings(m.from, { goodbye: text === 'on' });
    return m.reply(`${text === 'on' ? '✅' : '❌'} Goodbye message is ${text.toUpperCase()} for this group.`);
  }
  return m.reply(`🥺 *Goodbye:* ${label(groupSettings(m.from).goodbye)}\n\n> ${m.prefix}goodbye on\n> ${m.prefix}goodbye off`);
});
