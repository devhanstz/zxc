// .alive / .uptime: bot picture + uptime + Ping button (same button system as .ownermenu)
import { cmd } from '../../lib/commandRegistry.js';
import { NEWSLETTER_CONTEXT, getMenuImage, getUploadedImage } from '../../lib/menuMedia.js';
import { quoteFor } from '../../lib/quoteCard.js';

async function sendWithPing(sock, m, caption) {
  const { generateWAMessageFromContent, proto } = await import('@whiskeysockets/baileys');
  const imageMessage = await getUploadedImage(sock); // uploaded once, then reused
  const content = {
    interactiveMessage: proto.Message.InteractiveMessage.fromObject({
      header: { hasMediaAttachment: !!imageMessage, ...(imageMessage ? { imageMessage } : {}) },
      body: { text: caption },
      footer: { text: 'HansTz - Vortex-Xmd' },
      nativeFlowMessage: {
        buttons: [{ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Ping 🚀', id: `${m.prefix}ping` }) }],
        messageParamsJson: ''
      },
      contextInfo: { ...NEWSLETTER_CONTEXT, mentionedJid: [m.sender] }
    })
  };
  const msg = generateWAMessageFromContent(m.from, content, { userJid: sock.user.id, quoted: quoteFor(m.from, content, m) });
  await sock.relayMessage(m.from, msg.message, {
    messageId: msg.key.id,
    additionalNodes: [{
      tag: 'biz', attrs: {},
      content: [{
        tag: 'interactive', attrs: { type: 'native_flow', v: '1' },
        content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }]
      }]
    }]
  });
  sock.remember?.(msg);
}

cmd({
  pattern: 'alive',
  alias: ['uptime', 'hansuptime'],
  desc: 'Show bot uptime',
  category: 'main',
  react: '🟢',
}, async (m, sock) => {
  const up = Math.floor(process.uptime());
  const caption = `╔═══════════╗
┇ *${Math.floor(up / 86400)} Day*
┇ *${Math.floor(up % 86400 / 3600)} Hour*
┇ *${Math.floor(up % 3600 / 60)} Minute*
┇ *${up % 60} Second*
╚═══════════╝`;
  try {
    await sendWithPing(sock, m, caption);
  } catch (err) {
    console.error('Uptime button failed:', err.message);
    const image = await getMenuImage();
    const contextInfo = { ...NEWSLETTER_CONTEXT, mentionedJid: [m.sender] };
    await sock.sendMessage(m.from,
      image ? { image, caption, contextInfo } : { text: caption, contextInfo }, { quoted: m });
  }
});
