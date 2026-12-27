// .save: reply to a status (or any photo / video / voice note / text) and it arrives in your own chat
import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import { unwrapMessage, pickType } from '../../lib/unwrap.js';
import baileys from '../../lib/baileys.js';

async function fetchMedia(node, type) {
  const chunks = [];
  for await (const chunk of await baileys.downloadContentFromMessage(node, type)) chunks.push(chunk);
  return Buffer.concat(chunks);
}

cmd({ pattern: 'save', alias: ['statusdown', 'take2', 'sent', 'giv', 'gib'], desc: 'Save a status to your DM', category: 'main', react: '💾' }, async (m, sock) => {
  if (!isOwnerMessage(sock, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  // m.raw keeps the media keys intact
  const top = unwrapMessage(m.raw?.message || m.message);
  const inner = top.message?.ephemeralMessage?.message || top.message;
  const context = inner?.[pickType(inner)]?.contextInfo;
  let quoted = context?.quotedMessage;
  for (let i = 0; i < 4 && quoted; i++) {
    const wrapped = quoted.ephemeralMessage || quoted.viewOnceMessage || quoted.viewOnceMessageV2 ||
      quoted.viewOnceMessageV2Extension || quoted.documentWithCaptionMessage;
    if (!wrapped?.message) break;
    quoted = wrapped.message;
  }
  if (!quoted) return m.reply(`Reply to a status with ${m.prefix}save`);

  const me = sock.user.id.split(':')[0] + '@s.whatsapp.net';
  const type = ['image', 'video', 'audio', 'document', 'sticker'].find(t => quoted[`${t}Message`]);
  try {
    if (!type) {
      const text = quoted.conversation || quoted.extendedTextMessage?.text;
      if (!text) return m.reply('❌ This kind of message cannot be saved.');
      await sock.sendMessage(me, { text });
    } else {
      let node = quoted[`${type}Message`];
      let data;
      try {
        data = await fetchMedia(node, type);
      } catch {
        // old media: ask the phone to upload it again
        const fresh = await sock.updateMediaMessage({
          key: { remoteJid: context.remoteJid || m.from, id: context.stanzaId, participant: context.participant },
          message: quoted,
        });
        node = fresh.message[`${type}Message`];
        data = await fetchMedia(node, type);
      }
      const extra = {
        image: { caption: node.caption || '' },
        video: { caption: node.caption || '' },
        audio: { mimetype: node.mimetype, ptt: !!node.ptt },
        document: { mimetype: node.mimetype, fileName: node.fileName || 'file', caption: node.caption || '' },
        sticker: {},
      }[type];
      await sock.sendMessage(me, { [type]: data, ...extra });
    }
  } catch (err) {
    await sock.sendMessage(me, { text: `❌ Could not save it: ${err.message}` });
  }
});
