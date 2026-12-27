import fs from 'fs';
import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';

const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function saveBot(key, value) {
  const all = readAll();
  all.bot = { prefix: '.', mode: 'public', ...all.bot, [key]: value };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(all, null, 2));
}

cmd({
  pattern: "mode",
  alias: [],
  desc: "Toggle bot mode",
  category: "owner",
  react: "🛠️",
}, async (m, Matrix) => {
  const botNumber = await Matrix.decodeJid(Matrix.user.id);
  const isCreator = isOwnerMessage(Matrix, m);
  const text = m.text || '';

  if (!isCreator) {
    await Matrix.sendMessage(m.from, { text: "*📛 THIS IS AN OWNER COMMAND*" }, { quoted: m });
    return;
  }

  if (['public', 'private'].includes(text)) {
    if (text === 'public') {
      Matrix.public = true;
      saveBot('mode', 'public');
      m.reply('Mode has been changed to public.');
    } else if (text === 'private') {
      Matrix.public = false;
      saveBot('mode', 'private');
      m.reply('Mode has been changed to private.');
    }
  } else {
    m.reply("Invalid mode. Please use 'public' or 'private'.");
  }
});
