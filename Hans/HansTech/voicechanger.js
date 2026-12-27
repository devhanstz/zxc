import { cmd } from '../../lib/commandRegistry.js';
import { convert } from '../../lib/audio.js';

const EFFECTS = {
  bass: 'equalizer=f=54:width_type=o:width=2:g=20',
  blown: 'acrusher=.1:1:64:0:log',
  deep: 'aresample=44100,asetrate=44100*2/3',
  earrape: 'volume=12',
  hansfast: 'atempo=1.63',
  fast: 'atempo=1.63',
  fat: 'aresample=44100,atempo=1.6,asetrate=22050',
  nightcore: 'aresample=44100,atempo=1.06,asetrate=44100*1.25',
  reverse: 'areverse',
  robot: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75",
  slow: 'atempo=0.5',
  smooth: 'aecho=0.9:0.9:1000:0.3',
  tupai: 'aresample=44100,atempo=1.6,asetrate=44100*1.5',
};

cmd({
  pattern: 'bass',
  alias: ['blown', 'deep', 'earrape', 'hansfast', 'fast', 'fat', 'nightcore', 'reverse', 'robot', 'slow', 'smooth', 'tupai'],
  desc: 'Apply audio effects to voice/media',
  category: 'converter',
  react: '🎵',
}, async (m, gss) => {
  try {
    if (!m.quoted || !['audioMessage', 'videoMessage'].includes(m.quoted.mtype)) {
      return m.reply('*Reply to an audio/video message!*');
    }
    const media = await m.quoted.download();
    const audio = await convert(media,
      ['-vn', '-af', EFFECTS[m.cmd] || EFFECTS.bass, '-ar', '44100', '-b:a', '128k'], 'mp3');
    await gss.sendMessage(m.from, { audio, mimetype: 'audio/mpeg', ptt: false }, { quoted: m });
  } catch (e) {
    console.error('voicechanger error:', e.message);
    m.reply('❌ Error processing audio');
  }
});
