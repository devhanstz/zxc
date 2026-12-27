import { serialize, decodeJid } from '../../lib/Serializer.js';
import path from 'path';
import { readFileSync } from 'fs';
import fs from 'fs/promises';
import config from '../../config.js';
import { handleAntilink } from './antilink.js';
import { fileURLToPath } from 'url';
import { commands } from '../../lib/commandRegistry.js';
import { withCard } from '../../lib/quoteCard.js';
import { checkGroupAdmins } from '../../lib/groupAdmin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let pluginsLoaded = false;
let pluginsLoadingPromise = null;

export async function loadPlugins() {
  if (pluginsLoaded) return;
  // If a load is already in flight (concurrent messages), wait for that one
  // instead of starting a second, overlapping scan.
  if (pluginsLoadingPromise) return pluginsLoadingPromise;

  pluginsLoadingPromise = (async () => {
    const pluginDir = path.join(__dirname, '..', 'HansTech');
    const failed = [];
    let loadedCount = 0;

    const files = await fs.readdir(pluginDir);
    // index.js is the bot starter, not a command file: loading it would start the bot twice
    for (const file of files.filter(f => f.endsWith('.js') && f !== 'index.js')) {
      try {
        await import(`file://${path.join(pluginDir, file)}`);
        loadedCount++;
      } catch (err) {
        failed.push(file);
        console.error(`❌ Failed to load plugin ${file}:`, err.message);
      }
    }

    // Only mark as loaded once the scan has actually finished, so a crash
    // partway through (e.g. a transient filesystem error) doesn't leave the
    // bot permanently thinking it's "loaded" with an empty command list.
    pluginsLoaded = true;
    if (loadedCount < 30) {
      console.error(`⚠️ Only ${loadedCount} plugin files found in Hans/HansTech (the full bot has about 77). ` +
        'Upload the WHOLE Hans folder from the zip, and keep index.js in the main folder only.');
    }
    console.log(`✅ Loaded ${commands.length} commands from ${loadedCount} plugin files` +
      (failed.length ? ` (${failed.length} failed: ${failed.join(', ')})` : ''));
  })();

  try {
    await pluginsLoadingPromise;
  } catch (err) {
    // Let the next message try again instead of being stuck forever.
    pluginsLoadingPromise = null;
    throw err;
  }
}

export const getGroupAdmins = (participants) => {
  let admins = [];
  for (let i of participants) {
    if (i.admin === 'superadmin' || i.admin === 'admin') admins.push(i.id);
  }
  return admins || [];
};

function rawTimestampMs(mek) {
  const ts = mek?.messageTimestamp;
  if (ts == null) return 0;
  if (typeof ts === 'number') return ts * 1000;
  if (typeof ts.toNumber === 'function') return ts.toNumber() * 1000; // Long instance
  if (typeof ts === 'object' && typeof ts.low === 'number') return (ts.low >>> 0) * 1000;
  return 0;
}

// prefix, mode and owner saved by .setprefix / .mode / .setowner
function botSettings() {
  let all = {};
  try { all = JSON.parse(readFileSync('./lib/allsettings.json', 'utf8')); } catch {}
  return {
    prefix: all.bot?.prefix ?? '.', // '' = no prefix
    mode: all.bot?.mode || 'public',
    ownerNumber: all.owner?.number || config.OWNER_NUMBER,
  };
}

const Handler = async (chatUpdate, sock, logger) => {
  try {
    if (chatUpdate.type !== 'notify') {
      // Some Baileys forks (this project pins a third-party fork) label a
      // live message with something other than 'notify' in edge cases -
      // e.g. a command typed in your own "Message yourself" chat. Don't
      // silently drop it just because of that label: if it is clearly a
      // live message (very recent, not a bulk history-sync batch), process
      // it anyway. Old/batched syncs are still ignored.
      const mek0 = chatUpdate.messages?.[0];
      const isRecent = chatUpdate.messages?.length === 1 &&
        (Date.now() - rawTimestampMs(mek0)) < 60_000;
      if (!isRecent) {
        return;
      }
    }

    await loadPlugins();

    const m = serialize(JSON.parse(JSON.stringify(chatUpdate.messages[0])), sock, logger);
    m.raw = chatUpdate.messages[0]; // untouched original: view-once media keys are still real Buffers here
    if (m.from === 'status@broadcast') return; // handled by autoview / autoreactst
    if (!m.message) return; // no readable content (e.g. a protocol/receipt update): nothing to handle

    const bot = botSettings();
    m.prefix = bot.prefix;
    m.mode = bot.mode;
    m.ownerNumber = bot.ownerNumber;

    let participants = [];
    // Only look up the member list when this message needs it (a command or a
    // link for antilink). In big groups, fetching it for every chat message
    // is slow and gets throttled by WhatsApp.
    const _bodyStr = m.body || '';
    const _needsMeta = m.isGroup && (
      (bot.prefix
        ? _bodyStr.startsWith(bot.prefix)
        : commands.some(c => [c.pattern, ...(c.alias || [])].includes(_bodyStr.trim().split(/\s+/)[0].toLowerCase()))) ||
      /https?:\/\/[^\s]+/.test(_bodyStr)
    );
    if (_needsMeta) {
      try {
        const meta = await sock.groupMetadata(m.from);
        participants = meta.participants;
      } catch (err) {
        console.error(`groupMetadata failed for ${m.from}:`, err.message);
        participants = [];
      }
    }
    // checkGroupAdmins() matches LID / phone-number / legacy JIDs and treats the
    // owner account and the bot as the same user (see lib/groupAdmin.js).
    let roles = { isOwner: !!m.isSelf, isAdmins: !!m.isSelf, isBotAdmins: !!m.isSelf };
    if (m.isGroup) {
      try {
        roles = checkGroupAdmins(sock, participants, m);
      } catch (err) {
        // Never let an admin-lookup problem silence the bot.
        console.error('checkGroupAdmins failed (continuing):', err.message);
      }
    }
    const isBotAdmins = roles.isBotAdmins;
    const isAdmins = roles.isAdmins;

    // Only the saved prefix works (a space after it is allowed)
    const body = m.body || '';
    const afterPrefix = body.startsWith(bot.prefix) ? body.slice(bot.prefix.length).trim() : '';
    const cmd = afterPrefix.split(/\s+/)[0].toLowerCase();
    m.cmd = cmd;
    // Override the naive Serializer.js split so args are correct even when
    // there is an extra space after the prefix (e.g. ". autotyping on").
    m.text = afterPrefix.split(/\s+/).slice(1).join(' ').trim();

    const botNumber = await sock.decodeJid(sock.user.id);
    const ownerNumber = bot.ownerNumber + '@s.whatsapp.net';
    const isCreator = m.sender === ownerNumber || m.sender === botNumber || m.isSelf || roles.isOwner;

    m.hasMembers = participants.length > 0;

    try {
      // In private mode link protection still works, but only the owner can use commands
      const _mode = String(bot.mode || 'public').trim().toLowerCase();
      const locked = (_mode === 'private' || _mode === 'self') && !isCreator;
      if (!(locked && cmd === 'antilink')) await handleAntilink(m, sock, logger, isAdmins, isBotAdmins, isCreator);
    } catch (err) {
      console.error('Antilink handler error:', err.message);
    }

    // Run middleware commands (pattern: null) on every message
    // (started together with the command, so a slow middleware never delays a reply)
    for (const c of commands) {
      if (c.pattern === null || c.pattern === undefined) {
        Promise.resolve()
          .then(() => c.fn(m, sock))
          .catch(err => console.error(`Middleware error [${c.desc}]:`, err.message));
      }
    }

    // Private mode: only the owner can run commands
    if (['private', 'self'].includes(String(bot.mode).toLowerCase()) && !isCreator) return;

    // Route to matching command
    if (!cmd) return;

    const matched = commands.find(c => {
      if (!c.pattern) return false;
      return c.pattern === cmd || (Array.isArray(c.alias) && c.alias.includes(cmd));
    });

    // without a prefix, the bot's own replies must never run as commands
    if (matched && !bot.prefix && m.key?.fromMe) {
      await new Promise(r => setTimeout(r, 50));
      if (sock.wasSent?.(m.key.id)) return;
    }

    if (matched) {
      // Auto-react before executing
      if (matched.react) {
        m.React(matched.react).catch(() => {}); // don't make the command wait
      }
      try {
        await withCard(m, () => matched.fn(m, sock));
      } catch (err) {
        console.error(`Command error [${matched.pattern}]:`, err.message);
        try { withCard(m, () => m.reply('❌ Error: ' + err.message)); } catch (_) {}
      }
    } else {
    }

  } catch (e) {
    console.error('Handler error:', e);
  }
};

export default Handler;
