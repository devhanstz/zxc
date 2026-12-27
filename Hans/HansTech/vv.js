// View-once unlocker
//   .vv   reply to a view-once photo / video / voice note: it is shown again in the same chat
//   .vv2  same, but sent to your own DM (nobody in the group sees it)
//
// All the work is in lib/viewOnce.js. The media is saved the moment a view-once arrives
// (Vortex-Xmd.js calls cacheViewOnce for every incoming message), because the quoted copy
// inside a reply often has no media key.
import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import { revealViewOnce } from '../../lib/viewOnce.js';

function makeHandler(command, toDm) {
  return async (m, Matrix) => {
    const botNumber = Matrix.user.id.split(':')[0] + '@s.whatsapp.net';
    if (!isOwnerMessage(Matrix, m) && m.sender !== botNumber) {
      return m.reply('*Only the owner or bot can use this command!*');
    }
    // m.raw is the original message (the handler's copy lost the media keys' byte format)
    const raw = m.raw || { key: m.key, message: m.message };
    try {
      await revealViewOnce(Matrix, raw, { command, toDm });
    } catch (error) {
      console.error(`Error in ${command} command:`, error);
      await m.reply('❌ Error processing view-once message: ' + (error.message || 'Unknown error'));
    }
  };
}

cmd({
  pattern: 'vv',
  alias: ['vv3'],
  desc: 'Reveal a view-once message in this chat',
  category: 'owner',
  react: '👁️',
}, makeHandler('vv', false));

cmd({
  pattern: 'vv2',
  desc: 'Reveal a view-once message in your DM',
  category: 'owner',
  react: '👁️',
}, makeHandler('vv2', true));
