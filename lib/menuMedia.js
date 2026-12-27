// Picture, audio and channel context used by .menu and .ownermenu
import { toVoiceNote, VOICE_MIME } from './audio.js';
import { uploadedOnce, relay } from './fastMedia.js';
import { listAudios, peekAudio, takeAudio } from './audioList.js';

export const MENU_IMAGE_URL = 'https://files.catbox.moe/m4l9nt.jpg';

export const CHANNEL_JID = '120363421513037430@newsletter';
export const CHANNEL_LINK = 'https://whatsapp.com/channel/0029VbECYaiKGGGBBwU0451o';
export const GROUP_LINK = 'https://chat.whatsapp.com/JT2BrT7nbSKKn1ooZoeP58';
export const GROUP_INVITE = 'JT2BrT7nbSKKn1ooZoeP58';

export const NEWSLETTER_CONTEXT = {
  forwardingScore: 5,
  isForwarded: true,
  forwardedNewsletterMessageInfo: {
    newsletterName: 'HansTz - Vortex-Xmd',
    newsletterJid: '120363421513037430@newsletter'
  }
};

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

// downloaded and converted once, then reused (fast menus)
const cache = {};
function once(name, make) {
  cache[name] ||= make().catch(err => { delete cache[name]; throw err; });
  return cache[name];
}

export const getMenuImage = () => once('image', () => download(MENU_IMAGE_URL)).catch(() => null);

const audioData = file => once(`audio:${file.sha}`, async () => toVoiceNote(await download(file.download_url)));
const uploadedImage = sock => uploadedOnce(sock, 'image', async () => ({ image: await once('image', () => download(MENU_IMAGE_URL)) }));
const uploadedAudio = (sock, file) =>
  uploadedOnce(sock, `audio:${file.sha}`, async () => ({ audio: await audioData(file), mimetype: VOICE_MIME, ptt: true }));

// get the next audio ready before it is asked for
const prepareNext = sock => peekAudio(sock).then(file => file && uploadedAudio(sock, file)).catch(() => {});

// upload both right after connecting, so the first menu is already fast
export function warmMenuMedia(sock) {
  uploadedImage(sock).catch(() => {});
  prepareNext(sock);
}

export async function getUploadedImage(sock) {
  try { return (await uploadedImage(sock)).imageMessage; } catch { return null; }
}

// picture + text without uploading the picture again
export async function sendMenuCard(sock, jid, caption, contextInfo, quoted) {
  const imageMessage = await getUploadedImage(sock);
  if (imageMessage) return relay(sock, jid, { imageMessage: { ...imageMessage, caption, contextInfo } }, { quoted });
  return sock.sendMessage(jid, { text: caption, contextInfo }, quoted?.key ? { quoted } : {});
}

export async function sendMenuAudio(sock, m) {
  try {
    const file = await takeAudio(sock);
    if (!file) return;
    const { audioMessage } = await uploadedAudio(sock, file);
    await relay(sock, m.from, { audioMessage: { ...audioMessage, contextInfo: NEWSLETTER_CONTEXT } }, { quoted: m });
  } catch (err) {
    console.error('Menu audio error:', err.message);
  }
  prepareNext(sock);
}

// start downloading when the bot starts
getMenuImage();
listAudios();
