// .menu: header, categories and a button to choose one (the lists are in allmenu.js)
import { cmd } from '../../lib/commandRegistry.js';
import { NEWSLETTER_CONTEXT, sendMenuCard, sendMenuAudio } from '../../lib/menuMedia.js';
import { grouped, header, ICONS, SITE } from '../../lib/menuText.js';
import { sendWithButtons } from './ownermenu.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';

cmd({
  pattern: 'menu',
  alias: ['help', 'commandlist'],
  desc: 'Choose a command category',
  category: 'main',
  react: '🔥',
}, async (m, sock) => {
  const cats = Object.keys(grouped()).filter(cat => ICONS[cat]); // each has its own menu
  const icon = cat => ICONS[cat] || '📌';
  const caption = `${header(m)}\n\n🗂️ *ALLMENU*\n\n` +
    cats.map(cat => `${icon(cat)} *${cat.toUpperCase()}*`).join('\n\n') + `\n\n_Vortex-Xmd@2027_\n\n> ${SITE}`;

  const rows = [
    { title: '🗂️ ALLMENU', description: 'All commands', id: `${m.prefix}allmenu` },
    ...cats.map(cat => ({
      title: `${icon(cat)} ${cat.toUpperCase()}`,
      description: `${grouped()[cat].length} commands`,
      id: `${m.prefix}${cat === 'owner' ? 'ownercmds' : cat + 'menu'}`,
    })),
  ];
  // Owner Menu List sits right after OWNER (owner only)
  if (isOwnerMessage(sock, m)) {
    const at = rows.findIndex(r => r.id === `${m.prefix}ownercmds`);
    rows.splice(at < 0 ? rows.length : at + 1, 0,
      { title: '📃 Owner Menu List', description: 'Owner settings buttons', id: `${m.prefix}ownermenu` });
  }
  const buttons = [{
    name: 'single_select',
    buttonParamsJson: JSON.stringify({ title: '🗂️ ᴄᴀᴛᴇɢᴏʀʏ', sections: [{ title: 'Choose a menu', rows }] }),
  }];

  // under CATEGORY: UPTIME, PING and the link to the bot site
  const button = (name, params) => ({ name, buttonParamsJson: JSON.stringify(params) });
  buttons.push(
    button('quick_reply', { display_text: 'ᴜᴘᴛɪᴍᴇ', id: `${m.prefix}uptime` }),
    button('quick_reply', { display_text: 'ᴘɪɴɢ', id: `${m.prefix}ping` }),
    button('cta_url', { display_text: 'CONNECT THIS BOT ↗️', url: SITE, merchant_url: SITE }),
  );

  try {
    await sendWithButtons(sock, m, caption, buttons);
  } catch (err) {
    console.error('Menu button failed:', err.message);
    await sendMenuCard(sock, m.from, caption, { ...NEWSLETTER_CONTEXT, mentionedJid: [m.sender] }, m);
  }
  sendMenuAudio(sock, m);
});
