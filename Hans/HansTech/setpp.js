import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import pkg from '../../lib/baileys.js';
const { downloadMediaMessage } = pkg;

cmd({
  pattern: "setpp",
  alias: [],
  desc: "Set bot profile picture",
  category: "owner",
  react: "👤",
}, async (m, gss) => {
  try {
    const botNumber = await gss.decodeJid(gss.user.id);
    const isCreator = isOwnerMessage(gss, m);

    if (!isCreator) {
      return m.reply("*📛 THIS IS ONLY VORTEX-XMD OWNER*");
    }

    if (!m.quoted || !m.quoted.message.imageMessage) {
      return m.reply('✳️ Reply to an *image* with the command to set your profile picture.');
    }

    const buffer = await downloadMediaMessage(
      m.quoted,
      'buffer',
      {},
      { logger: console, reuploadRequest: gss.updateMediaMessage }
    );

    await gss.updateProfilePicture(botNumber, buffer);
    await m.reply("✅ Profile picture updated successfully. Keep Using Vortex-Xmd");
  } catch (error) {
    console.error('Error setting profile picture:', error);
    m.reply('❌ Failed to update profile picture.');
  }
});
