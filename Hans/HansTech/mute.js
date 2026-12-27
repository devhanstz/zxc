// .mute closes the group (only admins can send), .unmute opens it
import { cmd } from '../../lib/commandRegistry.js';
import { adminGroup } from '../../lib/targets.js';

for (const [pattern, setting, react, text] of [
  ['mute', 'announcement', '🔇', '🔇 Group closed: only admins can send messages.'],
  ['unmute', 'not_announcement', '🔊', '🔊 Group opened: everyone can send messages.'],
]) {
  cmd({ pattern, desc: pattern === 'mute' ? 'Close the group' : 'Open the group', category: 'group', react }, async (m, sock) => {
    if (!await adminGroup(m, sock)) return;
    await sock.groupSettingUpdate(m.from, setting);
    await m.reply(text);
  });
}
