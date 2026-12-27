import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import fs from 'fs';

// -------------------- SETTINGS (lib/allsettings.json -> "autotyping") --------------------
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function readJSON() {
  try { return readAll().autotyping?.autotyping === true; } catch { return false; }
}

function writeJSON(value) {
  const all = readAll();
  all.autotyping = { autotyping: value === true };
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

// create the section the first time
try { if (!readAll().autotyping) writeJSON(false); } catch (e) { console.error('allsettings.json:', e.message); }

cmd({
  pattern: 'autotyping',
  alias: [],
  desc: 'Turn Auto-Typing on/off (shows "typing..." like recording)',
  category: 'owner',
  react: '⌨️',
}, async (m, Matrix) => {
  if (!isOwnerMessage(Matrix, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  const text = (m.text || '').trim().toLowerCase();
  if (text !== 'on' && text !== 'off') {
    return m.reply(`*Autotyping* is ${readJSON() ? 'on ✅' : 'off ❌'}\n\nUse: ${m.prefix}autotyping on | off`);
  }
  writeJSON(text === 'on');
  return m.reply(`✅ Autotyping is ${text}`);
});
