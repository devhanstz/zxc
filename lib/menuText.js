// Shared by menu.js and allmenu.js: header box and the command list of each category.
import moment from 'moment-timezone';
import { commands } from './commandRegistry.js';

export const SITE = 'https://hans-xmd-sever.vercel.app';

// category -> emoji, shown in this order (a new category is added at the end by itself)
export const ICONS = {
  group: '👥', main: '🏷️', owner: '👑', converter: '🪅', search: '🔎',
  tools: '🧰', download: '📂', fun: '😹', ai: '🤖',
};
// menu commands themselves are not listed or counted
const HIDDEN = ['system', 'submenu'];

export function grouped() {
  const found = {};
  for (const c of commands) {
    const cat = String(c.category || '').toLowerCase();
    if (!c.pattern || !cat || HIDDEN.includes(cat)) continue;
    found[cat] ||= new Set();
    found[cat].add(c.pattern);
  }
  const order = [...Object.keys(ICONS), ...Object.keys(found)];
  return Object.fromEntries([...new Set(order)].filter(cat => found[cat]).map(cat => [cat, [...found[cat]]]));
}

export function header(m) {
  const total = Object.values(grouped()).reduce((n, list) => n + list.length, 0);
  const now = moment().tz('Africa/Nairobi');
  return `╭━━《 *ᴠᴏʀᴛᴇx-xᴍᴅ ᴠ3* 》━┈⊷
┃✦╭─────────────┈⊷
┃✦│▸ Total Cmds : *${total}*
┃✦│▸ Time : ${now.format('HH:mm:ss')}
┃✦│▸ Date : ${now.format('dddd, MMMM Do YYYY')}
┃✦│▸ Prefix : *${m.prefix || 'non'}*
┃✦│▸ Mode : *${m.mode}*
┃✦╰─────────────┈⊷
╰━━━━━━━━━━━━━━━━┈⊷`;
}

export const section = (m, cat, list) =>
  `📌 *${cat.toUpperCase()}*\n` + list.map(name => `> ✦ ${m.prefix}${name}`).join('\n') + '\n';
