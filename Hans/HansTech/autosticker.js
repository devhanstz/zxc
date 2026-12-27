import fs from 'fs';
import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import fsp from 'fs/promises';

// -------------------- SETTINGS (allsettings.json -> "autosticker") --------------------
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function readJSON() {
  try { return readAll().autosticker?.autosticker === true; } catch { return false; }
}

function writeJSON(value) {
  const all = readAll();
  all.autosticker = { autosticker: value === true };
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

// create the section the first time
try { if (!readAll().autosticker) writeJSON(false); } catch (e) { console.error('allsettings.json:', e.message); }

const names = () => {
  let saved = {};
  try { saved = readAll().sticker || {}; } catch {}
  return { packname: saved.packname || "𝑯𝑨𝑵𝑺-𝐓𝐳 𝑻𝑬𝑪𝑯", author: saved.author || "🥵💫👿" };
};

// Auto sticker: turns incoming photos / short videos into stickers
cmd({ pattern: null, desc: 'Auto sticker', category: 'system' }, async (m, gss) => {
  if (!readJSON() || m.key.fromMe) return;
  if (m.type === 'imageMessage') {
    await gss.sendImageAsSticker(m.from, await m.download(), m, names());
  } else if (m.type === 'videoMessage' && m.message[m.type].seconds <= 11) {
    await gss.sendVideoAsSticker(m.from, await m.download(), m, names());
  }
});

cmd({
  pattern: "sticker",
  alias: ["s", "autosticker"],
  desc: "Convert to sticker",
  category: "converter",
  react: "🎭",
}, async (m, gss) => {
  const prefix = m.prefix;
  const cmdName = m.cmd || 'sticker';
  const arg = (m.text || '').trim().toLowerCase();
  const { packname, author } = names();

  if (cmdName === 'autosticker') {
    if (!isOwnerMessage(gss, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
    if (arg === 'on' || arg === 'off') {
      writeJSON(arg === 'on');
      return m.reply(`✅ Autosticker is ${arg}`);
    }
    return m.reply(`Auto-sticker is ${readJSON() ? 'ON' : 'OFF'}. Use: ${prefix}autosticker on|off`);
  }

  const quoted = m.quoted || {};

  if (!quoted || (quoted.mtype !== 'imageMessage' && quoted.mtype !== 'videoMessage')) {
    return m.reply(`Send/Reply with an image or video to convert into a sticker ${prefix + cmdName}`);
  }

  const media = await quoted.download();
  if (!media) throw new Error('Failed to download media.');

  const filePath = `./${Date.now()}.${quoted.mtype === 'imageMessage' ? 'png' : 'mp4'}`;
  await fsp.writeFile(filePath, media);

  if (quoted.mtype === 'imageMessage') {
    const stickerBuffer = await fsp.readFile(filePath);
    await gss.sendImageAsSticker(m.from, stickerBuffer, m, { packname, author });
  } else if (quoted.mtype === 'videoMessage') {
    await gss.sendVideoAsSticker(m.from, filePath, m, { packname, author });
  }
});
