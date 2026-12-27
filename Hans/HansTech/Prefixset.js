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
  pattern: "setprefix",
  alias: ["prefix"],
  desc: "Set bot prefix",
  category: "owner",
  react: "⌨️",
}, async (m, Matrix) => {
  const botNumber = await Matrix.decodeJid(Matrix.user.id);
  const isCreator = isOwnerMessage(Matrix, m);
  const text = m.text || '';

  if (!isCreator) {
    await Matrix.sendMessage(m.from, { text: "*📛 THIS IS AN OWNER COMMAND*" }, { quoted: m });
    return;
  }

  if (['non', 'none'].includes(text.toLowerCase())) {
    saveBot('prefix', '');
    m.reply('✅ No-prefix mode is on. Type commands directly: menu, ping\n\nTo go back: setprefix .');
  } else if (text && text.length <= 3 && !/\s/.test(text)) {
    saveBot('prefix', text);
    m.reply(`Prefix has been changed to '${text}'.`);
  } else {
    m.reply("Use: setprefix <1-3 characters> or non, e.g. setprefix ! or setprefix non");
  }
});
