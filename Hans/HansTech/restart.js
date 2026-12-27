// .restart: closes the WhatsApp connection and opens it again (the server stays up)
import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';

cmd({
  pattern: 'restart',
  alias: [],
  desc: 'Restart your bot',
  category: 'owner',
  react: '🔄',
}, async (m, sock) => {
  if (!isOwnerMessage(sock, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  await m.reply('🔄 Restarting your bot...');
  setTimeout(() => sock.end(new Error('restart requested')), 1500);
});
