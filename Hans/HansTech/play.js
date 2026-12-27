import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import fetch from 'node-fetch';
import https from 'https';

const API_BASE = 'https://knightbotapi.stream/api';
const API_KEY = 'knight';

// Reuse TCP connections - big speed boost on repeated calls
const keepAliveAgent = new https.Agent({ keepAlive: true, maxSockets: 16 });

const NEWSLETTER = {
  forwardingScore: 5,
  isForwarded: true,
  forwardedNewsletterMessageInfo: {
    newsletterName: "Vortex-Xmd",
    newsletterJid: "120363421513037430@newsletter",
  },
};

// --- tiny in-memory cache so repeated songs don't re-download ---
const audioCache = new Map(); // url -> { buffer, ts }
const CACHE_TTL = 15 * 60 * 1000; // 15 min
const CACHE_MAX = 30;

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    agent: keepAliveAgent,
    ...options,
  });
  if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
  return await res.json();
}

async function download(url) {
  // cache hit?
  const cached = audioCache.get(url);
  if (cached && Date.now() - cached.ts < CACHE_TTL) return cached.buffer;

  const res = await fetch(url, { agent: keepAliveAgent });
  if (!res.ok) throw new Error(`Audio download failed: ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());

  // store in cache
  if (audioCache.size >= CACHE_MAX) {
    const firstKey = audioCache.keys().next().value;
    audioCache.delete(firstKey);
  }
  audioCache.set(url, { buffer, ts: Date.now() });

  return buffer;
}

function extractAudioData(json) {
  const root = json?.result ?? json?.data ?? json ?? {};

  const pick = (...keys) => {
    for (const k of keys) {
      const v = k.split('.').reduce((o, p) => (o == null ? o : o[p]), root);
      if (v != null && v !== '') return v;
    }
    return null;
  };

  return {
    audio: pick(
      'audio', 'url', 'download', 'downloadUrl', 'mp3', 'link',
      'result.audio', 'data.audio', 'medias.0.url', 'medias.0.link'
    ),
    title: pick('title', 'name', 'videoTitle', 'result.title', 'data.title'),
    author: pick(
      'author', 'channel', 'channelName', 'uploader', 'artist',
      'result.author', 'data.author'
    ),
    views: pick(
      'views', 'viewCount', 'viewsCount', 'view',
      'result.views', 'data.views'
    ),
    duration: pick(
      'duration', 'length', 'lengthSeconds', 'durationText',
      'result.duration', 'data.duration'
    ),
    date: pick(
      'uploadDate', 'date', 'uploaded', 'uploadedAt', 'publishedAt', 'published',
      'result.uploadDate', 'data.uploadDate', 'result.date', 'data.date'
    ),
    thumbnail: pick(
      'thumbnail', 'thumb', 'thumbnailUrl', 'image', 'cover',
      'result.thumbnail', 'data.thumbnail', 'videoThumbnail'
    ),
    description: pick('description', 'desc', 'result.description', 'data.description'),
  };
}

function formatViews(v) {
  if (v == null) return null;
  const n = Number(String(v).replace(/[^\d.]/g, ''));
  if (!isFinite(n) || n <= 0) return String(v);
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(n);
}

function formatDuration(d) {
  if (d == null) return null;
  if (typeof d === 'string' && d.includes(':')) return d;
  const s = Number(d);
  if (!isFinite(s) || s <= 0) return String(d);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
}

function formatDate(d) {
  if (!d) return null;
  const date = new Date(d);
  if (isNaN(date.getTime())) return String(d);
  return date.toLocaleDateString('en-GB', {
    year: 'numeric', month: 'short', day: 'numeric',
  });
}

function buildCaption(info, fallbackTitle) {
  const title = info.title || fallbackTitle;
  const lines = [];

  lines.push('╭━━━〔 *VORTEX-XMD* 〕━━━┈⊷');
  lines.push('┃');
  lines.push(`┃🎵┃ *Title:* ${title}`);
  if (info.author)      lines.push(`┃👤┃ *Artist:* ${info.author}`);
  if (info.views)       lines.push(`┃👁️┃ *Views:* ${formatViews(info.views)}`);
  if (info.duration)    lines.push(`┃⏰┃ *Duration:* ${formatDuration(info.duration)}`);
  if (info.date)        lines.push(`┃📅┃ *Date:* ${formatDate(info.date)}`);
  if (info.description) lines.push(`┃📝┃ *Desc:* ${String(info.description).slice(0, 120)}`);
  lines.push('┃');
  lines.push('╰━━━━━━━━━━━━━━━━━━┈⊷');

  return lines.join('\n');
}

cmd({
  pattern: "play",
  alias: ["song", "yt"],
  desc: "Download YouTube audio",
  category: "download",
  react: "🎶",
}, async (m, sock) => {
  const text = (m.text || '').trim();

  if (!text) return m.reply("Please provide a song name to play.");

  try {
    await m.React('🎶');

    // 1) ytmp3 with query
    const ytRes = await fetchJson(
      `${API_BASE}/ytmp3?apikey=${API_KEY}&query=${encodeURIComponent(text)}`
    );
    let info = extractAudioData(ytRes);

    // Fallback to ytaudio if only a youtube URL came back
    if (!info.audio) {
      const ytUrl =
        ytRes?.result?.url || ytRes?.data?.url || ytRes?.url ||
        ytRes?.result?.youtube || ytRes?.data?.youtube;

      if (ytUrl) {
        const dlRes = await fetchJson(
          `${API_BASE}/download/ytaudio?apikey=${API_KEY}&format=128kbps&url=${encodeURIComponent(ytUrl)}`
        );
        const more = extractAudioData(dlRes);
        info = {
          ...info,
          audio: more.audio || info.audio,
          title: info.title || more.title,
          author: info.author || more.author,
          views: info.views || more.views,
          duration: info.duration || more.duration,
          date: info.date || more.date,
          thumbnail: info.thumbnail || more.thumbnail,
          description: info.description || more.description,
        };
      }
    }

    if (!info.audio) {
      return m.reply("Unable to fetch audio. Please try another song.");
    }

    const finalTitle = info.title || text;
    const caption = buildCaption(info, text);

    // ⚡ START downloading the audio NOW, in parallel with caption send
    const audioPromise = download(info.audio).catch((e) => {
      console.error('Prefetch failed:', e.message);
      return null;
    });

    // 2) Send caption (thumbnail + text). Download runs in the background.
    if (info.thumbnail) {
      try {
        await sock.sendMessage(m.from, {
          image: { url: info.thumbnail },
          caption,
          contextInfo: { ...NEWSLETTER },
        }, { quoted: m });
      } catch (imgErr) {
        console.error('Thumbnail send failed:', imgErr.message);
        await sock.sendMessage(m.from, {
          text: caption,
          contextInfo: { ...NEWSLETTER },
        }, { quoted: m });
      }
    } else {
      await sock.sendMessage(m.from, {
        text: caption,
        contextInfo: { ...NEWSLETTER },
      }, { quoted: m });
    }

    // 3) Send the audio. Buffer is likely already ready.
    try {
      let audioBuffer = await audioPromise;

      // If prefetch failed, try once more
      if (!audioBuffer) {
        audioBuffer = await download(info.audio);
      }

      // ⚡ audio is already MP3 (128kbps) from the API - no toMp3 re-encode!
      await sock.sendMessage(m.from, {
        audio: audioBuffer,
        fileName: `${finalTitle}.mp3`,
        mimetype: "audio/mpeg",
        contextInfo: { ...NEWSLETTER },
      }, { quoted: m });
    } catch (audioErr) {
      console.error('Play audio send failed:', audioErr.message);
      m.reply('❌ Found the song but failed to send the audio file. Try again.');
    }

  } catch (error) {
    console.error("Error in play command:", error);
    m.reply("An error occurred while processing your request. Please try again later.");
  }
});