import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import fs from 'fs';
import { isActive } from '../../lib/presence.js';

// -------------------- SETTINGS (allsettings.json -> "alwaysonline") --------------------
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function readJSON() {
  try { return isActive(readAll()); } catch { return false; }
}

function writeJSON(value, chosen = false) {
  const all = readAll();
  all.alwaysonline = { alwaysonline: value === true, chosen };
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

// create the section the first time
try { if (!readAll().alwaysonline) writeJSON(false); } catch (e) { console.error('allsettings.json:', e.message); }

// -------------------- KEEP ONLINE (also after restart) --------------------
setInterval(() => {
  for (const s of global.allSockets?.() || []) {
    global.runAsSock(s, () => { // each number uses its own setting
      if (readJSON()) s.sendPresenceUpdate('available').catch?.(() => {});
    });
  }
}, 25000).unref();

cmd({
  pattern: 'alwaysonline',
  alias: [],
  desc: 'Turn Always Online on/off',
  category: 'owner',
  react: '🌐',
}, async (m, Matrix) => {
  if (!isOwnerMessage(Matrix, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  const text = (m.text || '').trim().toLowerCase();
  if (text !== 'on' && text !== 'off') {
    return m.reply(`*Alwaysonline* is ${readJSON() ? 'on ✅' : 'off ❌'}\n\nUse: ${m.prefix}alwaysonline on | off`);
  }
  writeJSON(text === 'on', true);
  await Matrix.sendPresenceUpdate(text === 'on' ? 'available' : 'unavailable');
  return m.reply(`✅ Alwaysonline is ${text}`);
});
