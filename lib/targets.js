// Who a command is aimed at: tagged users, else the replied-to user, else a typed number.
import { checkGroupAdmins, findParticipant, jidUser } from './groupAdmin.js';

export function targets(m) {
  const tagged = m.message?.[m.type]?.contextInfo?.mentionedJid || [];
  if (tagged.length) return [...new Set(tagged)];
  if (m.quoted?.participant) return [m.quoted.participant];
  const digits = (m.text || '').replace(/[^0-9]/g, '');
  return digits.length >= 7 && digits.length <= 15 ? [`${digits}@s.whatsapp.net`] : [];
}

export const isSelfJid = (sock, jid) => [sock.user?.id, sock.user?.lid].map(jidUser).filter(Boolean).includes(jidUser(jid));

// group command checks: returns { meta, participants } or null after telling the reason
export async function adminGroup(m, sock) {
  if (!m.isGroup) { await m.reply('*📛 THIS COMMAND CAN ONLY BE USED IN GROUPS*'); return null; }
  const meta = await sock.groupMetadata(m.from);
  const roles = checkGroupAdmins(sock, meta.participants, m);
  if (!roles.isAdmins) { await m.reply('*📛 YOU MUST BE AN ADMIN TO USE THIS COMMAND*'); return null; }
  if (!roles.isBotAdmins) { await m.reply('*📛 BOT MUST BE AN ADMIN TO USE THIS COMMAND*'); return null; }
  return { meta, participants: meta.participants };
}

// kick / promote / demote
export async function changeMembers(m, sock, action, done) {
  const group = await adminGroup(m, sock);
  if (!group) return;
  const all = action === 'promote' && (m.text || '').trim().toLowerCase() === 'all';
  const found = all
    ? group.participants.filter(p => !p.admin)
    : targets(m).map(jid => findParticipant(group.participants, jid)).filter(Boolean)
      .filter(p => action === 'promote' || (!isSelfJid(sock, p.id) && p.admin !== 'superadmin'));
  const users = [...new Set(found.map(p => p.id))];
  if (!users.length) {
    return m.reply(all ? 'Everyone is already an admin.' : `Tag a member or reply to their message:\n${m.prefix}${m.cmd} @user`);
  }
  let ok = [];
  for (let i = 0; i < users.length; i += 20) {
    const batch = users.slice(i, i + 20);
    const result = await sock.groupParticipantsUpdate(m.from, batch, action);
    ok.push(...batch.filter((id, n) => !result?.[n]?.status || String(result[n].status) === '200'));
  }
  if (!ok.length) return m.reply('❌ WhatsApp refused. Check that the bot is still an admin.');
  await sock.sendMessage(m.from, { text: `✅ ${done}: ${ok.map(id => '@' + jidUser(id)).join(' ')}`, mentions: ok }, { quoted: m });
}
