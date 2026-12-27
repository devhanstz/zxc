import fs from 'fs';
import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';

const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function saveSticker(packname, author) {
  const all = readAll();
  all.sticker = { packname, author };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(all, null, 2));
}

cmd({
  pattern: "take",
  alias: [],
  desc: "Steal sticker",
  category: "converter",
  react: "🎭",
}, async (m, gss) => {
  const prefix = m.prefix;
  const args = (m.text || '').split(' ');

  const [providedPackname, providedAuthor] = args.join(' ').split('|');

  if (!providedPackname || !providedAuthor) {
    return m.reply('Usage: /take pkgname|author');
  }

  saveSticker(providedPackname, providedAuthor);

  const quoted = m.quoted || {};

  if (!['imageMessage', 'videoMessage', 'stickerMessage'].includes(quoted.mtype)) {
    return m.reply(`Send/Reply with an image or video to use ${prefix}take`);
  }

  const mediaBuffer = await quoted.download();
  if (!mediaBuffer) throw new Error('Failed to download media.');

  await gss.sendImageAsSticker(m.from, mediaBuffer, m, { packname: providedPackname, author: providedAuthor });
});
