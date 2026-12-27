import { cmd } from '../../lib/commandRegistry.js';
import { toMp3 } from '../../lib/audio.js';
import config from '../../config.js';

cmd({
  pattern: "tomp3",
  alias: ["mp3"],
  desc: "Convert video to MP3",
  category: "converter",
  react: "🎵",
}, async (m, sock) => {
  try {
    if (!m.quoted || !['videoMessage', 'audioMessage'].includes(m.quoted.mtype)) {
      return m.reply('Please reply to a video or audio message to convert it to MP3.');
    }

    await m.React('🎵');

    const media = await m.quoted.download();
    if (!media) throw new Error('Failed to download video.');

    await sock.sendMessage(m.from, {
      audio: await toMp3(media),
      mimetype: 'audio/mpeg',
      fileName: `audio_${Date.now()}.mp3`,
    }, { quoted: m });

    await m.React('✅');
  } catch (error) {
    console.error('Error in tomp3 command:', error);
    m.reply('An error occurred while converting the video to MP3.');
  }
});
