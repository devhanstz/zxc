import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';

cmd({
  pattern: "del",
  alias: ["delete"],
  desc: "Delete a message",
  category: "owner",
  react: "🗑️",
}, async (m, gss) => {
  try {
    const botNumber = await gss.decodeJid(gss.user.id);
    const isCreator = isOwnerMessage(gss, m);

    if (!isCreator) {
      return m.reply("*📛 THIS IS AN OWNER COMMAND*");
    }

    if (!m.quoted) {
      return m.reply('✳️ Reply to the message you want to delete');
    }

    const key = {
      remoteJid: m.from,
      id: m.quoted.key.id,
      participant: m.quoted.key.participant || m.quoted.key.remoteJid
    };

    await gss.sendMessage(m.from, { delete: key });
  } catch (error) {
    console.error('Error deleting message:', error);
    m.reply('An error occurred while trying to delete the message.');
  }
});
