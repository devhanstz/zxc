// Menu picture and audio are uploaded to WhatsApp ONCE per number, then reused (fast replies).
import { generateWAMessageFromContent, prepareWAMessageMedia } from '@whiskeysockets/baileys';
import { quoteFor } from './quoteCard.js';

const cache = new WeakMap(); // socket -> Map(name -> { at, promise })
const KEEP_MS = 3 * 3600 * 1000;

export function uploadedOnce(sock, name, makeContent) {
  let map = cache.get(sock);
  if (!map) cache.set(sock, map = new Map());
  let hit = map.get(name);
  if (!hit || Date.now() - hit.at > KEEP_MS) {
    hit = { at: Date.now() };
    hit.promise = (async () => prepareWAMessageMedia(await makeContent(), { upload: sock.waUploadToServer }))()
      .catch(err => { map.delete(name); throw err; });
    map.set(name, hit);
  }
  return hit.promise;
}

// send a ready-made message and remember it, so a "send again" request from WhatsApp works
export async function relay(sock, jid, content, { quoted, ...extra } = {}) {
  quoted = quoteFor(jid, content, quoted);
  const msg = generateWAMessageFromContent(jid, content, { userJid: sock.user.id, ...(quoted?.key ? { quoted } : {}) });
  await sock.relayMessage(jid, msg.message, { messageId: msg.key.id, ...extra });
  sock.remember?.(msg);
}
