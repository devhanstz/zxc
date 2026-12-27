import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { checkGroupAdmins } from '../../lib/groupAdmin.js';

cmd({
  pattern: "tagall",
  alias: ["tagallgc", "all"],
  desc: "Tag all group members",
  category: "group",
  react: "📢",
}, async (m, gss) => {
  try {
    const botNumber = await gss.decodeJid(gss.user.id);

    if (!m.isGroup) return m.reply("*📛 THIS COMMAND CAN ONLY BE USED IN GROUPS*");

    const groupMetadata = await gss.groupMetadata(m.from);
    const participants = groupMetadata.participants;
    const { isBotAdmins: botAdmin, isAdmins: senderAdmin } = checkGroupAdmins(gss, participants, m);

    if (!senderAdmin) return m.reply("*📛 YOU MUST BE AN ADMIN TO USE THIS COMMAND*");

    let message = `乂 *Attention Everyone* 乂\n\n*Message:* ${m.text || 'no message'}\n\n`;

    for (let participant of participants) {
      message += `❒ @${participant.id.split('@')[0]}\n`;
    }

    await gss.sendMessage(m.from, { text: message, mentions: participants.map(a => a.id) }, { quoted: m });
  } catch (error) {
    console.error('Error:', error);
    await m.reply('An error occurred while processing the command.');
  }
});
