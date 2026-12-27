import fs from 'fs';
import { cmd, commands } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import axios from 'axios';

// ================= SETTINGS =================
const SETTINGS_FILE = './lib/allsettings.json';

const readAll = () =>
  fs.existsSync(SETTINGS_FILE) ? JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) : {};

const isChatbotEnabled = () => {
  try { return readAll().chatbot?.chatbot === true; } catch { return false; }
};

const writeJSON = (v) => {
  const all = readAll();
  all.chatbot = { chatbot: v === true };
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
};

try { if (!readAll().chatbot) writeJSON(false); } catch (e) { console.error(e.message); }

// ================= AUTO-REPLY CORE =================
async function autoReply(Matrix, mek) {
  try {
    // Ignore invalid / own messages
    if (!mek?.message || mek.key?.fromMe) return;
    if (!isChatbotEnabled()) return;

    const from = mek.key.remoteJid;
    if (!from || from.endsWith('@broadcast')) return;

    // Extract body
    const body =
      mek.message?.conversation ||
      mek.message?.extendedTextMessage?.text ||
      mek.message?.imageMessage?.caption ||
      mek.message?.videoMessage?.caption ||
      '';
    if (!body.trim()) return;

    // Skip commands (messages starting with prefix) — let cmd() handle those
    const prefixes = Array.isArray(config.prefix)
      ? config.prefix
      : [config.prefix || '//'];
    if (prefixes.some((p) => p && body.startsWith(p))) return;
    // no-prefix mode: a command word is a command, not chat
    const word = body.trim().split(/\s+/)[0].toLowerCase();
    if (readAll().bot?.prefix === '' && commands.some(c => [c.pattern, ...(c.alias || [])].includes(word))) return;

    const sender = mek.key.participant || from;
    const isGroup = from.endsWith('@g.us');

    // Groups: only respond when mentioned or replied to
    if (isGroup) {
      const botNumber = await Matrix.decodeJid(Matrix.user.id);
      const ctx = mek.message?.extendedTextMessage?.contextInfo || {};
      const mentioned = ctx.mentionedJid || [];
      const isMentioned = mentioned.includes(botNumber);
      const isQuoted = ctx.participant === botNumber;
      if (!isMentioned && !isQuoted) return;
    }

    // Conversation history
    global.userChats ??= {};
    global.userChats[sender] ??= [];
    global.userChats[sender].push(`User: ${body}`);
    if (global.userChats[sender].length > 15) global.userChats[sender].shift();

    const history = global.userChats[sender].join('\n');
    const prompt = `You are ᴠᴏʀᴛᴇx-xᴍᴅ_ᴠ2, a friendly WhatsApp bot.

### Conversation History:
${history}

User: ${body}
Bot:`;

    const { data } = await axios.get(
      'https://knightbotapi.stream/api/ai/chat',
      {
        params: { apikey: 'knight', q: prompt },
        timeout: 60000,
      }
    );

    const reply =
      data?.result ||
      data?.response ||
      data?.message ||
      data?.answer ||
      'No response.';

    global.userChats[sender].push(`Bot: ${reply}`);

    await Matrix.sendMessage(from, { text: reply }, { quoted: mek });
  } catch (err) {
    console.error('[chatbot] error:', err?.response?.data || err.message);
  }
}

// ================= ATTACH LISTENER (ONCE) =================
let attached = false;
function attachListener(Matrix) {
  if (attached || !Matrix?.ev) return;
  attached = true;

  Matrix.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const mek of messages) {
      await autoReply(Matrix, mek);
    }
  });

  console.log('[chatbot] auto-reply listener attached ✅');
}

// Try to attach immediately via common global socket names
for (const name of ['Matrix', 'conn', 'sock', 'client', 'bot', 'waSocket', 'rzky', 'socket']) {
  if (globalThis[name]?.ev) {
    attachListener(globalThis[name]);
    break;
  }
}

// ================= TOGGLE COMMAND (prefix required) =================
cmd({
  pattern: 'chatbot',
  alias: [],
  desc: 'Toggle chatbot',
  category: 'owner',
  react: '🤖',
}, async (m, Matrix) => {
  // Attach listener the moment we get the socket
  attachListener(Matrix);

  const isCreator = isOwnerMessage(Matrix, m);
  const text = (m.text || '').trim();

  if (text === 'on' || text === 'off') {
    if (!isCreator) return m.reply('*Only admin*');
    writeJSON(text === 'on');
    return Matrix.sendMessage(
      m.from,
      {
        text:
          text === 'on'
            ? 'Chatbot has been enabled.'
            : 'Chatbot has been disabled.',
      },
      { quoted: m }
    );
  }

  return Matrix.sendMessage(
    m.from,
    {
      text:
        'Usage:\n- `chatbot on`: Enable Chatbot\n- `chatbot off`: Disable Chatbot',
    },
    { quoted: m }
  );
});