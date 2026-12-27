// .allmenu (every command) and one menu per category: .groupmenu, .mainmenu, .aimenu ...
import { cmd } from '../../lib/commandRegistry.js';
import { NEWSLETTER_CONTEXT, sendMenuCard, sendMenuAudio } from '../../lib/menuMedia.js';
import { grouped, header, section, ICONS, SITE } from '../../lib/menuText.js';

async function send(m, sock, caption) {
  await sendMenuCard(sock, m.from, caption, { ...NEWSLETTER_CONTEXT, mentionedJid: [m.sender] }, m);
  sendMenuAudio(sock, m);
}

cmd({ pattern: 'allmenu', desc: 'All commands', category: 'submenu', react: '🗂️' }, async (m, sock) => {
  const lists = Object.entries(grouped()).map(([cat, list]) => section(m, cat, list)).join('\n');
  await send(m, sock, `${header(m)}\n\n${lists}\n_© ᴠᴏʀᴛᴇx-xᴍᴅ — All Commands_\n\n> ${SITE}`);
});

for (const cat of Object.keys(ICONS)) {
  const pattern = cat === 'owner' ? 'ownercmds' : `${cat}menu`; // .ownermenu stays the settings menu
  cmd({ pattern, desc: `${cat} commands`, category: 'submenu', react: ICONS[cat] }, async (m, sock) => {
    const list = grouped()[cat] || [];
    await send(m, sock, `${header(m)}\n\n${section(m, cat, list)}\n_Vortex-Xmd@2027_\n\n> ${SITE}`);
  });
}
