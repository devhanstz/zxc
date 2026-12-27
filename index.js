import os from 'os';
import { registerSocket } from './lib/sessionContext.js';
import baileysPkg from './lib/baileys.js';
const _B = typeof baileysPkg?.makeWASocket === 'function' ? baileysPkg
  : typeof baileysPkg?.default?.makeWASocket === 'function' ? baileysPkg.default
  : baileysPkg;
const makeWASocket = _B.makeWASocket || _B.default;
const { fetchLatestBaileysVersion, DisconnectReason, useMultiFileAuthState, delay, makeCacheableSignalKeyStore } = _B;
// WhatsApp only sends view-once media to Android identities, so a logged-in number connects as Android 13.
// The QR fallback keeps the web identity. Set WA_BROWSER=web to switch Android off.
const WEB_BROWSER = _B.Browsers?.ubuntu ? _B.Browsers.ubuntu('Chrome') : ['Ubuntu', 'Chrome', '20.0.04'];
const ANDROID_BROWSER = _B.Browsers?.android ? _B.Browsers.android('13') : ['Android', 'Chrome', '13'];

import { Handler, Callupdate } from './Hans/HansTz/index.js';
import { loadPlugins } from './Hans/HansTz/handler.js';
import express from 'express';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import moment from 'moment-timezone';
import axios from 'axios';
import config from './config.js';
import { emojis, doReact } from './lib/autoreact.js';
import { setupAutoStatus } from './lib/autoStatus.js';
import { cacheViewOnce } from './lib/viewOnce.js';
import { NEWSLETTER_CONTEXT, CHANNEL_JID, GROUP_INVITE, warmMenuMedia, sendMenuAudio } from './lib/menuMedia.js';
import { isActive } from './lib/presence.js';
import { quoteFor } from './lib/quoteCard.js';

// ---- console logs ----
// Everything is shown, except the WhatsApp library's session dumps (they print secret keys).
const LIBRARY_NOISE = /^(Closing (open )?session|Removing old closed session|Opening session|Migrating session|Session already)/i;
for (const name of ['log', 'info', 'warn', 'error', 'debug', 'trace']) {
  const original = console[name].bind(console);
  console[name] = (...args) => {
    if (typeof args[0] === 'string' && LIBRARY_NOISE.test(args[0])) return;
    original(...args);
  };
}
const out = text => process.stdout.write(text + '\n');
const C = {
  orange: chalk.bold.hex('#FFA500'),
  pink: chalk.bold.hex('#FF69B4'),
  green: chalk.bold.hex('#32CD32'),
  cyan: chalk.hex('#00FFFF'),
  blue: chalk.hex('#1E90FF'),
  purple: chalk.hex('#BA55D3'),
  yellow: chalk.hex('#FFD700'),
  white: chalk.hex('#FFFFFF'),
  gray: chalk.hex('#808080'),
};
const sessionLog = text => out(C.cyan('📥 [SESSION] ') + text);
// ----------------------

// one bad command or network error must not switch the bot off
process.on('uncaughtException', err => console.error('Uncaught error:', err));
process.on('unhandledRejection', err => console.error('Unhandled rejection:', err));

const sessionDir = './Hans_Session';
const credsPath = path.join(sessionDir, 'creds.json');
const PORT = process.env.PORT || 3000;
const SESSION_PREFIX = 'HansTz&';

let useQR = false;
let followedChannel = false; // follow / join once per start
let joinedGroup = false;
let connectMessageSent = false; // once per start, not on every reconnect
let reconnectCount = 0;
let reconnectTimer = null;

const app = express();
const logger = pino({ level: 'silent' });
if (!fs.existsSync(sessionDir)) fs.mkdirSync(sessionDir);

function readSettings() {
  try { return JSON.parse(fs.readFileSync('./lib/allsettings.json', 'utf8')); } catch { return {}; }
}

// messages the bot sent, so a WhatsApp "send again" request gets the real message
const sentMessages = new Map();
function remember(sent) {
  if (!sent?.key?.id || !sent.message) return;
  sentMessages.set(sent.key.id, sent.message);
  if (sentMessages.size > 500) sentMessages.delete(sentMessages.keys().next().value);
}

const sessionMarker = path.join(sessionDir, '.session_id'); // which SESSION_ID the local session came from

// download the session behind SESSION_ID (nothing on disk is touched yet)
async function fetchSession(sessionId) {
  sessionLog('Initializing session recovery...');
  let pasteId = String(sessionId || '').trim();
  if (pasteId.startsWith(SESSION_PREFIX)) pasteId = pasteId.slice(SESSION_PREFIX.length).trim();
  if (!pasteId) {
    sessionLog(C.orange('❌ SESSION_ID is empty'));
    return null;
  }
  try {
    sessionLog('Connecting to HansTz servers...');
    const { data } = await axios.get(`https://pastebin.com/raw/${pasteId}`, {
      responseType: 'text',
      timeout: 20000,
      transformResponse: (res) => res,
    });
    sessionLog('Session payload received — validating...');
    return JSON.parse(data);
  } catch (err) {
    sessionLog(C.orange(`❌ Session recovery failed: ${err instanceof SyntaxError ? 'invalid session data' : err.message}`));
    return null;
  }
}

function showBanner(Matrix) {
  const selfJid = Matrix.user.id.split(':')[0] + '@s.whatsapp.net';
  const prefix = readSettings().bot?.prefix ?? '.';
  const mode = readSettings().bot?.mode || 'public';

  // ---- Mixed-color connected banner ----
  const line1 = C.orange('╭━━━〔 ') + C.pink('*VORTEX-XMD*') + C.orange(' 〕━━━');
  const line2 = C.gray('┃ ') + C.green('✅') + ' ' + C.green('Bot Connected Successfully!');
  const line3 = C.gray('┃ ') + C.cyan('🤖') + ' Bot: ' + C.yellow(Matrix.user.name || 'HansTz');
  const line4 = C.gray('┃ ') + C.blue('📱') + ' Number: ' + C.white(selfJid.split('@')[0]);
  const line5 = C.gray('┃ ') + C.purple('🧩') + ' Prefix: ' + C.yellow(prefix || 'non');
  const line6 = C.gray('┃ ') + C.orange('⚙️') + ' Mode: ' + C.green(mode);
  const line7 = C.orange('╰━━━━━━━━━━━━━━━━━━━');
  out([line1, line2, line3, line4, line5, line6, line7].join('\n'));
}

async function sendConnectMessage(Matrix) {
  const selfJid = Matrix.user.id.split(':')[0] + '@s.whatsapp.net';
  const prefix = readSettings().bot?.prefix ?? '.';
  const mode = readSettings().bot?.mode || 'public';

  const text = `╭━〔  CONNECTED 〕━━━┈⊷
┃📱┃ Number: ${selfJid.split('@')[0]}
┃🧩┃ Prefix: ${prefix || 'non'}
┃🔧┃ Mode: ${mode}
┃⚙️┃ All Settings in buttons ⬇️
╰━━━━━━━━━━━━━━━━━┈⊷`;

  const { sendStartMessage } = await import('./Hans/HansTech/ownermenu.js');
  const me = { from: selfJid, sender: selfJid, prefix, mode };
  // the first send right after connecting is often refused, so retry
  const waits = [1000, 3000, 8000];
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    if (attempt > 0) await delay(waits[attempt - 1]);
    try {
      if (isActive(readSettings())) await Matrix.sendPresenceUpdate('available').catch(() => {});
      await sendStartMessage(Matrix, me, text);
      break;
    } catch (err) {
      console.error('Connect message failed:', err.message);
    }
  }

  await sendMenuAudio(Matrix, { from: selfJid }); // converted to a real voice note
}

const CHANNEL_REACTIONS = ['🧡', '💛', '💥', '💗', '🥰', '😍', '🥰', '😍', '💚', '🌟', '✨', '💫', '💯'];

// follow the channel and join the group
async function autoFollowAndJoin(Matrix) {
  if (!followedChannel) {
    try {
      await Matrix.newsletterFollow(CHANNEL_JID);
      followedChannel = true;
      out(C.green('📢 Channel followed'));
    } catch (err) {
      const text = String(err?.message || err);
      if (/already|exist|409/i.test(text)) followedChannel = true;
      else out(C.orange(`⚠️ Could not follow channel: ${text}`));
    }
  }
  // get the channel's live updates so new posts reach the bot
  try { await (Matrix.subscribeNewsletterUpdates || Matrix.newsletterSubscribe)?.call(Matrix, CHANNEL_JID); } catch {}

  if (!joinedGroup) {
    try {
      await Matrix.groupAcceptInvite(GROUP_INVITE);
      joinedGroup = true;
      out(C.green('👥 Group joined'));
    } catch (err) {
      const text = String(err?.message || err);
      if (/already|conflict|409/i.test(text)) joinedGroup = true;
      else out(C.orange(`⚠️ Could not join group: ${text}`));
    }
  }
}

// react to every new post of the channel
async function reactToChannelPost(Matrix, mek) {
  const serverId = mek.key.server_id || mek.newsletter_server_id || mek.key.serverId;
  if (!serverId) return console.error('Channel post without server id:', JSON.stringify(mek.key));
  const emoji = CHANNEL_REACTIONS[Math.floor(Math.random() * CHANNEL_REACTIONS.length)];
  try {
    await Matrix.newsletterReactMessage(CHANNEL_JID, String(serverId), emoji);
    console.log(`Reacted ${emoji} to channel post ${serverId}`);
  } catch (err) {
    console.error('Channel react error:', err?.message || err);
  }
}

// remove old temporary media files
setInterval(() => {
  try {
    const tmp = os.tmpdir();
    for (const f of fs.readdirSync(tmp)) {
      if (!/(-enc|-original|-plain|-plain-\d+)$/.test(f) && !(f.startsWith('hans-') && f !== 'hans-vv')) continue;
      try {
        const full = path.join(tmp, f);
        const st = fs.statSync(full);
        if (st.isFile() && Date.now() - st.mtimeMs > 10 * 60 * 1000) fs.unlinkSync(full);
      } catch {}
    }
  } catch {}
}, 5 * 60 * 1000).unref();

// keep the linked device "Active" (only when .alwaysonline is on): now, then every 20 seconds
let heartbeat = null;
function startHeartbeat(sock) {
  clearInterval(heartbeat);
  const beat = () => { if (isActive(readSettings())) sock.sendPresenceUpdate('available').catch(() => {}); };
  beat();
  heartbeat = setInterval(beat, 20_000);
}

function reconnect(wait) {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(start, wait);
}

const getStatusCode = lastDisconnect => {
  try {
    const error = lastDisconnect?.error;
    if (!error) return 0;
    const statusCode = error.output?.statusCode ??
      error.statusCode ??
      error.data?.statusCode ??
      error.data?.output?.statusCode ??
      error.cause?.output?.statusCode ??
      error.cause?.statusCode ??
      error.cause?.data?.statusCode;
    return Number(statusCode) || 0;
  } catch {
    return 0;
  }
};

async function start() {
  try {
    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    let version;
    try { ({ version } = await fetchLatestBaileysVersion()); } catch {}

    await loadPlugins(); // load commands before connecting

    const Matrix = makeWASocket({
      ...(version ? { version } : {}),
      logger: pino({ level: 'silent' }),
      printQRInTerminal: useQR,
      browser: state.creds.me && String(process.env.WA_BROWSER || 'android').toLowerCase() !== 'web' ? ANDROID_BROWSER : WEB_BROWSER,
      auth: makeCacheableSignalKeyStore
        ? { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'fatal' })) }
        : state,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
      keepAliveIntervalMs: 30000,
      generateHighQualityLinkPreview: false,
      markOnlineOnConnect: isActive(readSettings()),
      // group replies do not ask WhatsApp for the member list every time
      cachedGroupMetadata: async jid => Matrix.groupMetadata(jid).catch(() => undefined),
      // status@broadcast must never be dropped, or auto status sees nothing
      shouldIgnoreJid: jid => typeof jid === 'string' && jid.endsWith('@broadcast') && jid !== 'status@broadcast',
      // never send a placeholder text: only the real message, or nothing
      getMessage: async (key) => sentMessages.get(key.id),
    });

    Matrix.remember = remember;
    Matrix.wasSent = id => sentMessages.has(id);
    if (state.creds.me?.id) Matrix.sessionNumber = state.creds.me.id.split(/[:@]/)[0];

    setupAutoStatus(Matrix); // auto status view / react (lib/autoStatus.js)

    // outgoing-send wrapper
    const _rawSend = Matrix.sendMessage.bind(Matrix);
    const SEND_GAP_MS = 20;
    let _nextSlot = 0;
    const _noRetry = (e) => /rate-overlimit|too many|429|Media upload failed/i.test(String(e?.message || e));
    global.botDeleted ||= new Set();

    async function deliver(jid, content, opts) {
      try {
        return await _rawSend(jid, content, opts);
      } catch (err) {
        console.error(`sendMessage to ${jid} failed:`, err?.message || err);
        if (/rate-overlimit|too many|429/i.test(String(err?.message || err))) {
          _nextSlot = Math.max(_nextSlot, Date.now() + 10_000);
        }
        if (_noRetry(err)) throw err;
        if (typeof jid === 'string' && jid.endsWith('@lid')) {
          try {
            const pn = await Matrix.signalRepository?.lidMapping?.getPNForLID?.(jid);
            if (typeof pn === 'string' && pn.includes('@')) return await _rawSend(pn, content, opts);
          } catch {}
        }
        if (opts?.quoted) {
          const { quoted, ...rest } = opts;
          return await _rawSend(jid, content, rest);
        }
        throw err;
      }
    }

    Matrix.sendMessage = async (jid, content, opts = {}) => {
      if (content?.delete?.id) { // antidelete must ignore the bot's own deletes
        global.botDeleted.add(content.delete.id);
        if (global.botDeleted.size > 1000) global.botDeleted.delete(global.botDeleted.values().next().value);
      }
      const now = Date.now();
      const slot = Math.max(now, _nextSlot);
      _nextSlot = slot + SEND_GAP_MS;
      if (slot > now) await new Promise(r => setTimeout(r, slot - now));
      const quoted = quoteFor(jid, content, opts.quoted);
      if (quoted) opts = { ...opts, quoted };
      const sent = await deliver(jid, content, opts);
      remember(sent);
      return sent;
    };

    // cached group metadata
    const _rawGroupMetadata = Matrix.groupMetadata.bind(Matrix);
    const _gmCache = new Map();
    const _gmInflight = new Map();
    Matrix.groupMetadata = async (jid) => {
      const hit = _gmCache.get(jid);
      if (hit && Date.now() - hit.at < 5 * 60_000) return hit.data;
      if (_gmInflight.has(jid)) return _gmInflight.get(jid);
      const p = (async () => {
        try {
          const data = await Promise.race([
            _rawGroupMetadata(jid),
            new Promise((_, rej) => setTimeout(() => rej(new Error('groupMetadata timeout')), 25000)),
          ]);
          _gmCache.set(jid, { at: Date.now(), data });
          return data;
        } catch (err) {
          if (hit) return hit.data;
          throw err;
        } finally {
          _gmInflight.delete(jid);
        }
      })();
      _gmInflight.set(jid, p);
      return p;
    };
    Matrix.ev.on('group-participants.update', (u) => { if (u?.id) _gmCache.delete(u.id); });
    Matrix.ev.on('groups.update', (arr) => { for (const g of arr || []) if (g?.id) _gmCache.delete(g.id); });

    if (typeof Matrix.ev.setMaxListeners === 'function') Matrix.ev.setMaxListeners(50);

    registerSocket(Matrix); // antidelete, antimention, status, schedules attach to this

    Matrix.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect } = update;
      if (connection === 'close') {
        clearInterval(heartbeat);
        const statusCode = getStatusCode(lastDisconnect);
        out(C.orange(`⚠️ Connection closed (status ${statusCode})`));
        if (statusCode === DisconnectReason.loggedOut) {
          out(C.orange('❌ Logged out: you need a new SESSION_ID'));
        } else if (statusCode === DisconnectReason.connectionReplaced) {
          out(C.orange('❌ Connection replaced: another copy of the bot is running'));
        } else {
          reconnectCount++;
          reconnect(statusCode === DisconnectReason.restartRequired ? 250 : Math.min(2000 * reconnectCount, 60000));
        }
      } else if (connection === 'open') {
        reconnectCount = 0;
        Matrix.sessionNumber = Matrix.user.id.split(/[:@]/)[0];
        showBanner(Matrix);
        startHeartbeat(Matrix);
        warmMenuMedia(Matrix);
        autoFollowAndJoin(Matrix).catch(() => {});
        if (!connectMessageSent) {
          connectMessageSent = true;
          await sendConnectMessage(Matrix);
        }
      }
    });

    Matrix.ev.on('creds.update', saveCreds);
    Matrix.ev.on('call', async (json) => Callupdate(json, Matrix));

    async function processMessage(chatUpdate, mek) {
      if (!mek?.key) return;
      if (mek.key.remoteJid === CHANNEL_JID) {
        if (!mek.key.fromMe) reactToChannelPost(Matrix, mek);
        return;
      }
      if (!mek.key.fromMe && mek.message && readSettings().autoreact?.autoreact === true) {
        const randomEmoji = emojis[Math.floor(Math.random() * emojis.length)];
        doReact(randomEmoji, mek, Matrix); // no waiting
      }
      await Handler({ ...chatUpdate, messages: [mek] }, Matrix, logger);
    }

    // every message of a batch is handled (not only the first), all at the same time
    Matrix.ev.on('messages.upsert', (chatUpdate) => {
      for (const message of chatUpdate.messages || []) {
        cacheViewOnce(message); // save view-once media the moment it arrives (never throws)
        if (message?.key?.remoteJid === 'status@broadcast') continue; // statuses: lib/autoStatus.js
        processMessage(chatUpdate, message).catch(err => console.error('Error handling message:', err));
      }
    });
  } catch (error) {
    console.error('Critical Error:', error);
    reconnectCount++;
    reconnect(Math.min(5000 * reconnectCount, 60000));
  }
}

// 1) check SESSION_ID in config.js  2) otherwise use the local Hans_Session folder
async function init() {
  const sessionId = String(config.SESSION_ID || '').trim();
  const hasLocal = fs.existsSync(credsPath);
  const marker = fs.existsSync(sessionMarker) ? fs.readFileSync(sessionMarker, 'utf8').trim() : '';

  if (hasLocal && !marker) {
    fs.writeFileSync(sessionMarker, sessionId); // session from an older version: keep it
  }
  const sameSession = hasLocal && (!marker || marker === sessionId || !sessionId);

  if (sameSession) {
    sessionLog('🔒 Local session detected — resuming without recovery');
  } else {
    if (hasLocal) sessionLog('SESSION_ID in config.js changed — replacing the local session');
    const creds = await fetchSession(sessionId);
    if (creds) {
      // the old keys belong to the old session: remove them only now that the new one is ready
      fs.rmSync(sessionDir, { recursive: true, force: true });
      fs.mkdirSync(sessionDir, { recursive: true });
      fs.writeFileSync(credsPath, JSON.stringify(creds));
      fs.writeFileSync(sessionMarker, sessionId);
      sessionLog(C.green('✅ Session restored successfully from HansTz servers'));
    } else if (hasLocal) {
      sessionLog('🔒 Using the local session instead');
    } else {
      useQR = true;
      out('No session found: scan the QR code.');
    }
  }
  await start();
}

app.use(express.static(path.join(process.cwd(), 'Hans')));
app.get('/', (req, res) => res.sendFile(path.join(process.cwd(), 'Hans', 'index.html')));
const server = app.listen(PORT, () => {
  out(C.green(`🌐 Server is running on port ${PORT}`));
});
// a busy port only stops the web page, never the bot
server.on('error', err => {
  out(C.orange(`⚠️ Web page not started (${err.code || err.message}). The bot keeps running.`));
});

init();
