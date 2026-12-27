import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { checkGroupAdmins } from '../../lib/groupAdmin.js';

cmd({
  pattern: "linkgc",
  alias: ["grouplink"],
  desc: "Get group invite link",
  category: "group",
  react: "🔗",
}, async (m, gss) => {
  try {
    if (!m.isGroup) {
      return m.reply('*📛 THIS COMMAND CAN ONLY BE USED IN GROUPS.*');
    }
    const groupMetadata = await gss.groupMetadata(m.from);
    const botNumber = await gss.decodeJid(gss.user.id);
    const { isBotAdmins, isAdmins: isSenderAdmin } = checkGroupAdmins(gss, groupMetadata.participants, m);

    if (!isBotAdmins) {
      return m.reply('*📛 BOT MUST BE AN ADMIN TO USE THIS COMMAND. Promote the bot to admin in this group\'s settings first.*');
    }
    // Added: previously anyone in the group could fetch the invite link,
    // even non-admins. Restricting it to admins matches every other
    // group-management command in this bot and avoids the link leaking
    // to outsiders via a regular member.
    if (!isSenderAdmin) {
      return m.reply('*📛 YOU MUST BE AN ADMIN TO USE THIS COMMAND*');
    }

    const response = await gss.groupInviteCode(m.from);
    await gss.sendMessage(m.from, {
      text: `https://chat.whatsapp.com/${response}\n\nGroup Link: ${groupMetadata.subject}`,
      detectLink: true
    });

  } catch (error) {
    console.error('Error:', error);
    m.reply('An error occurred while processing the command.');
  }
});
