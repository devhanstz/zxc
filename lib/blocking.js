// .block / .unblock: tagged, replied-to or typed number; in a private chat with none, that person
import { cmd } from './commandRegistry.js';
import { isOwnerMessage } from './groupAdmin.js';
import { targets, isSelfJid } from './targets.js';

export function blockCommand(action, react) {
  cmd({ pattern: action, desc: `${action} a user`, category: 'owner', react }, async (m, sock) => {
    if (!isOwnerMessage(sock, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
    let user = targets(m).find(jid => !isSelfJid(sock, jid));
    const tagged = m.message?.[m.type]?.contextInfo?.mentionedJid?.length;
    // "block the noise" is a sentence, not a command
    if (!tagged && /\p{L}/u.test(m.text || '')) return m.reply(`Use: ${m.prefix}${action}  or  ${m.prefix}${action} 2557xxxxxxxx`);
    const here = !user && !m.isGroup && !(m.text || '').trim() && !isSelfJid(sock, m.from);
    if (here) user = m.from;
    if (!user) return m.reply(`Reply to someone, tag them, or type: ${m.prefix}${action} 2557xxxxxxxx`);

    // WhatsApp wants the hidden id (LID) for some accounts and the number for others: try both
    const map = sock.signalRepository?.lidMapping;
    const ids = [user, here ? m.raw?.key?.remoteJidAlt : null].filter(Boolean);
    for (const id of [...ids]) {
      try {
        const other = id.endsWith('@lid') ? await map?.getPNForLID?.(id) : await map?.getLIDForPN?.(id);
        if (other) ids.push(other.replace(/:\d+@/, '@'));
      } catch {}
    }
    ids.sort((a, b) => b.endsWith('@lid') - a.endsWith('@lid'));
    let error;
    for (const id of [...new Set(ids)]) {
      try {
        await sock.updateBlockStatus(id, action);
        const number = (ids.find(x => x.endsWith('@s.whatsapp.net')) || id).split('@')[0];
        const me = sock.user.id.split(':')[0] + '@s.whatsapp.net';
        // confirmation goes to your own chat when the blocked person's chat was used
        return sock.sendMessage(here ? me : m.from, { text: `✅ ${action === 'block' ? 'Blocked' : 'Unblocked'} ${number}` });
      } catch (err) { error = err; }
    }
    await m.reply(`❌ Failed to ${action}: ${error?.message || 'unknown error'}`);
  });
}
