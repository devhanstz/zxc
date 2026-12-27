import fs from 'fs';
import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';

const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function saveOwner(key, value) {
  const all = readAll();
  all.owner = { number: '', name: '', ...all.owner, [key]: value };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(all, null, 2));
}

cmd({
  pattern: 'setowner',
  alias: ['setownernumber'],
  desc: "Change the bot owner's number (owner only)",
  category: 'owner',
  react: '👤',
}, async (m, Matrix) => {
  const botNumber = await Matrix.decodeJid(Matrix.user.id);
  const isCreator = isOwnerMessage(Matrix, m);
  if (!isCreator) {
    return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  }
  const text = (m.text || '').replace(/\D/g, '');
  if (!text) return m.reply('Please provide the new owner number, e.g. `.setowner 255700000000`.');
  saveOwner('number', text);
  m.reply(`✅ Owner number updated to *${text}*.`);
});

cmd({
  pattern: 'setownername',
  alias: [],
  desc: "Change the bot owner's display name (owner only)",
  category: 'owner',
  react: '📝',
}, async (m, Matrix) => {
  const botNumber = await Matrix.decodeJid(Matrix.user.id);
  const isCreator = isOwnerMessage(Matrix, m);
  if (!isCreator) {
    return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  }
  const text = m.text || '';
  if (!text) return m.reply('Please provide the new owner name, e.g. `.setownername Hans`.');
  saveOwner('name', text);
  m.reply(`✅ Owner name updated to *${text}*.`);
});
