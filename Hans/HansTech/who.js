// .who: members of this group who are online now (only those whose privacy shows it)
import { cmd } from '../../lib/commandRegistry.js';
import { checkGroupAdmins, jidUser } from '../../lib/groupAdmin.js';
import { isActive } from '../../lib/presence.js';
import fs from 'fs';

const seen = new WeakMap(); // socket -> Map(user -> time it was last reported online)
const ONLINE = ['available', 'composing', 'recording'];

function watch(sock) {
  if (seen.has(sock)) return seen.get(sock);
  const map = new Map();
  seen.set(sock, map);
  sock.ev.on('presence.update', ({ presences }) => {
    for (const [jid, p] of Object.entries(presences || {})) {
      if (ONLINE.includes(p.lastKnownPresence)) map.set(jidUser(jid), Date.now());
      else map.delete(jidUser(jid));
    }
  });
  return map;
}

cmd({ pattern: 'who', alias: ['online'], desc: 'Show who is online', category: 'group', react: '🟢' }, async (m, sock) => {
  if (!m.isGroup) return m.reply('*📛 THIS COMMAND CAN ONLY BE USED IN GROUPS*');
  const { participants } = await sock.groupMetadata(m.from);
  if (!checkGroupAdmins(sock, participants, m).isAdmins) return m.reply('*📛 YOU MUST BE AN ADMIN TO USE THIS COMMAND*');

  const map = watch(sock);
  await sock.sendPresenceUpdate('available').catch(() => {});
  for (let i = 0; i < participants.length; i += 25) {
    await Promise.all(participants.slice(i, i + 25).map(p => sock.presenceSubscribe(p.id).catch(() => {})));
  }
  await new Promise(r => setTimeout(r, 6000)); // WhatsApp answers one by one

  // go back to offline unless this number wants to stay online
  let settings = {};
  try { settings = JSON.parse(fs.readFileSync('./lib/allsettings.json', 'utf8')); } catch {}
  if (!isActive(settings)) await sock.sendPresenceUpdate('unavailable').catch(() => {});

  const online = participants.filter(p => Date.now() - (map.get(jidUser(p.id)) || 0) < 60_000).map(p => p.id);
  if (!online.length) return m.reply('Nobody is showing as online right now. Members who hide their status cannot be seen.');
  await sock.sendMessage(m.from, {
    text: `🟢 *ONLINE NOW (${online.length})*\n\n` + online.map(id => `❒ @${jidUser(id)}`).join('\n'),
    mentions: online,
  }, { quoted: m });
});
