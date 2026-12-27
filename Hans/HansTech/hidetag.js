import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { checkGroupAdmins } from '../../lib/groupAdmin.js';

cmd({
  pattern: "hidetag",
  alias: [],
  desc: "Tag all members silently",
  category: "group",
  react: "👻",
}, async (m, gss) => {
  try {
    const botNumber = await gss.decodeJid(gss.user.id);

    if (!m.isGroup) return m.reply("*📛 THIS COMMAND CAN ONLY BE USED IN GROUPS*");

    const groupMetadata = await gss.groupMetadata(m.from);
    const participants = groupMetadata.participants;
    const { isBotAdmins: botAdmin, isAdmins: senderAdmin } = checkGroupAdmins(gss, participants, m);

    if (!botAdmin) return m.reply("*📛 BOT MUST BE AN ADMIN TO USE THIS COMMAND. Promote the bot to admin in this group's settings first.*");
    if (!senderAdmin) return m.reply("*📛 YOU MUST BE AN ADMIN TO USE THIS COMMAND*");

    gss.sendMessage(m.from, { text: m.quoted?.text ? m.quoted.text : '', mentions: participants.map(a => a.id) }, { quoted: m });
  } catch (error) {
    console.error('Error:', error);
    await m.reply('An error occurred while processing the command.');
  }
});
