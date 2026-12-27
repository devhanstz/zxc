import { cmd } from '../../lib/commandRegistry.js';
import fs from 'fs';
import { isActive } from '../../lib/presence.js';

const isOn = (all, name) => all[name]?.[name] === true;

const SHOW_MS = 6200; // "typing..." / "recording..." lasts this long, then stops
const running = new WeakMap(); // socket -> chats where it is showing now

async function show(sock, chat, state, active) {
  if (!running.has(sock)) running.set(sock, new Set());
  const chats = running.get(sock);
  if (chats.has(chat)) return; // already showing: more messages do not make it longer
  chats.add(chat);
  setTimeout(async () => {
    chats.delete(chat);
    try {
      await sock.sendPresenceUpdate('paused', chat);
      if (!active && !chats.size) await sock.sendPresenceUpdate('unavailable');
    } catch {}
  }, SHOW_MS);
  // online goes FIRST, otherwise it cancels "typing..."
  await sock.sendPresenceUpdate('available');
  await sock.sendPresenceUpdate(state, chat);
}

cmd({
  pattern: null,
  desc: 'Auto-behavior middleware',
  category: 'system',
  react: null,
}, async (m, sock) => {
  try {
    const all = JSON.parse(fs.readFileSync('./lib/allsettings.json', 'utf8'));
    const typing = isOn(all, 'autotyping');
    const recording = isOn(all, 'autorecording');
    const active = isActive(all);
    // only for messages from other people: never for our own, statuses or channels
    const chat = m.from;
    if (chat && !m.key?.fromMe && chat !== 'status@broadcast' && !chat.endsWith('@newsletter')) {
      if (typing || recording) await show(sock, chat, recording ? 'recording' : 'composing', active);
      else if (!active) await sock.sendPresenceUpdate('unavailable');
    }
    if (isOn(all, 'autoread')) await sock.readMessages([m.key]);
  } catch (err) {
    console.error('Auto-behavior middleware error:', err.message);
  }
});
