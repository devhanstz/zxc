// Group ban (silence): a banned member cannot send anything in that group.
//   .ban @Hans            tag the member
//   .ban 255753668403     or write the number
//   .ban                  or reply to the member's message
//   .unban @Hans          (same ways) lets the member write again
//   .banlist              shows who is banned in this group
//
// Saved like antimention: allsettings.json -> "groupban" -> <group jid> -> banned numbers.
// Everything a banned member sends (text, photo, video, sticker, voice...) is deleted silently:
// no warning is sent. Only the ban / unban itself gets a message. The bot must be a group admin
// to delete messages.
import { cmd } from '../../lib/commandRegistry.js';
import { checkGroupAdmins, findParticipant, jidUser } from '../../lib/groupAdmin.js';
import fs from 'fs';

const MAX_AGE_SECONDS = 5 * 60; // messages older than this (waiting while the bot was offline) are left alone
const MAX_TARGETS = 5;

const NEWSLETTER_CONTEXT = {
  forwardingScore: 5,
  isForwarded: true,
  forwardedNewsletterMessageInfo: {
    newsletterName: 'HansTz - Vortex-Xmd',
    newsletterJid: '120363421513037430@newsletter',
  },
};

// -------------------- JSON HELPERS (allsettings.json -> "groupban") --------------------
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function readBans() {
  try { return readAll().groupban || {}; } catch { return {}; }
}

function writeBans(value) {
  const all = readAll();
  all.groupban = value;
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

try { if (!readAll().groupban) writeBans({}); } catch (e) { console.error('allsettings.json:', e.message); }

function ownerNumber() {
  try { return readAll().owner?.number || ''; } catch { return ''; }
}

// shape: { "<group>@g.us": { banned: { "<number>": { number, lid, since, by } } } }
const bannedIn = (data, groupJid) => data[groupJid]?.banned || {};

// does this banned entry belong to one of these users?
const entryMatches = (entry, users) =>
  users.some(u => u && (u === entry.number || (entry.lid && u === entry.lid)));

// -------------------- WHO IS THE TARGET --------------------
// A tag, a reply and a typed number can all point at the same person: they are merged.
function resolveTargets(m, participants) {
  // the serializer puts the tags and the replied-to member in m.mentions
  const candidates = [...(m.mentions || []), ...(m.mentionedJid || [])];
  if (m.quoted?.participant) candidates.push(m.quoted.participant);

  const people = new Map(); // key -> { person, users, jid }
  const add = (jid) => {
    const user = jidUser(jid);
    if (!user) return;
    const person = findParticipant(participants, jid);
    const pn = jidUser(person?.phoneNumber) || (String(person?.id || '').endsWith('@s.whatsapp.net') ? jidUser(person.id) : '');
    const lid = String(person?.id || '').endsWith('@lid') ? jidUser(person.id) : jidUser(person?.lid);
    const key = pn || lid || user;
    const info = people.get(key) || { person, users: new Set(), jid: person?.id || jid, number: pn || '', lid: lid || '' };
    for (const u of [user, pn, lid]) if (u) info.users.add(u);
    if (!info.number && !person && /^\d{8,15}$/.test(user)) info.number = user;
    people.set(key, info);
  };
  for (const jid of candidates) add(jid);
  // numbers written in the text (tags show up as digits too: they are merged above when they match)
  for (const num of (m.text || '').match(/\d{8,15}/g) || []) add(num + '@s.whatsapp.net');

  return [...people.values()].map(info => ({
    ...info,
    number: info.number || [...info.users][0],
    users: [...info.users],
  }));
}

function protectedUsers(Matrix) {
  return [Matrix.user?.id, Matrix.user?.lid, ownerNumber()].map(jidUser).filter(Boolean);
}

const tagOf = target => jidUser(target.jid) || target.number;

// -------------------- MESSAGES --------------------
const banText = tag =>
  `🚫 *BANNED* 🚫\n\n` +
  `@${tag} you are banned from this group.\n` +
  `🔇 You can't send anything in this group: no text, photos, videos, stickers or voice notes.\n` +
  `🗑️ Everything you send will be deleted.\n\n` +
  `_by Vortex-Xmd bot_`;

const unbanText = tag =>
  `✅ *UNBANNED* 🕊️\n\n` +
  `@${tag} now you can send messages in our group again, you are free! 🎉\n\n` +
  `⚠️🚨 *WARNING* 🚨⚠️\n` +
  `📛 When you make another mistake you will be banned again.\n` +
  `🛑 Please follow the group rules.\n\n` +
  `_by Vortex-Xmd bot_`;

const send = (Matrix, groupJid, text, mentions) =>
  Matrix.sendMessage(groupJid, { text, mentions, contextInfo: { ...NEWSLETTER_CONTEXT } }).catch(() => {});

// -------------------- ENFORCEMENT (silent delete) --------------------
const CONTENT_TO_SKIP = new Set([
  'protocolMessage', 'reactionMessage', 'senderKeyDistributionMessage', 'messageContextInfo', 'pollUpdateMessage',
]);

function hasDeletableContent(message) {
  let m = message;
  for (let i = 0; m && i < 4; i++) {
    const inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message ||
      m.documentWithCaptionMessage?.message || m.editedMessage?.message;
    if (!inner) break;
    m = inner;
  }
  return !!m && Object.keys(m).some(k => !CONTENT_TO_SKIP.has(k));
}

const handled = new Set();
const noAdminLogged = new Map(); // group -> time of the last "bot is not admin" log
const lookedUp = new Map();      // group|user -> time of the last member-list lookup

async function enforce(Matrix, msg, groupJid, banned) {
  const senderIds = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn, msg.participant]
    .filter(j => typeof j === 'string' && j.includes('@'));
  const users = senderIds.map(jidUser).filter(Boolean);
  if (!users.length) return;

  let hit = Object.values(banned).find(entry => entryMatches(entry, users));

  // A banned number whose LID is not known yet: find it through the member list once
  if (!hit && Object.values(banned).some(e => !e.lid)) {
    const stamp = `${groupJid}|${users[0]}`;
    if (Date.now() - (lookedUp.get(stamp) || 0) > 10 * 60 * 1000) {
      lookedUp.set(stamp, Date.now());
      if (lookedUp.size > 2000) lookedUp.delete(lookedUp.keys().next().value);
      try {
        const participants = (await Matrix.groupMetadata(groupJid)).participants;
        const person = findParticipant(participants, senderIds);
        const personUsers = [person?.id, person?.lid, person?.phoneNumber].map(jidUser).filter(Boolean);
        hit = Object.values(banned).find(entry => entryMatches(entry, personUsers));
        const lid = String(person?.id || '').endsWith('@lid') ? jidUser(person.id) : jidUser(person?.lid);
        if (hit && lid && !hit.lid) { // remember it, so the next message is recognised at once
          const data = readBans();
          const saved = bannedIn(data, groupJid)[hit.number];
          if (saved) { saved.lid = lid; writeBans(data); }
        }
      } catch {}
    }
  }
  if (!hit) return;

  try {
    await Matrix.sendMessage(groupJid, {
      delete: { remoteJid: groupJid, fromMe: false, id: msg.key.id, participant: msg.key.participant },
    });
  } catch (err) {
    // usually: the bot is not a group admin. Said once an hour in the console, never in the group.
    if (Date.now() - (noAdminLogged.get(groupJid) || 0) > 60 * 60 * 1000) {
      noAdminLogged.set(groupJid, Date.now());
      console.log(`[ban] could not delete a message from a banned member in ${groupJid}: ${err.message} (the bot must be a group admin)`);
    }
  }
}

const attached = new WeakSet();

function setupListener(Matrix) {
  if (attached.has(Matrix)) return;
  attached.add(Matrix);

  Matrix.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages || []) {
      try {
        const from = msg?.key?.remoteJid;
        if (!from?.endsWith('@g.us') || !msg.message || msg.key.fromMe) continue;
        const banned = bannedIn(readBans(), from);
        if (!Object.keys(banned).length) continue;
        if (!hasDeletableContent(msg.message)) continue;
        const sentAt = Number(msg.messageTimestamp?.low ?? msg.messageTimestamp ?? 0);
        if (sentAt && Date.now() / 1000 - sentAt > MAX_AGE_SECONDS) continue;
        if (handled.has(msg.key.id)) continue;
        handled.add(msg.key.id);
        if (handled.size > 2000) handled.delete(handled.values().next().value);
        await enforce(Matrix, msg, from, banned);
      } catch (err) {
        console.error('Ban error:', err.message);
      }
    }
  });
}

// Starts by itself for every paired number, also after a restart
setInterval(() => { for (const s of global.allSockets?.() || []) if (s?.ev) setupListener(s); }, 1000).unref();

// -------------------- COMMANDS --------------------
async function groupContext(m, Matrix) {
  if (!m.from.endsWith('@g.us')) { await m.reply('❌ This command can only be used inside a group.'); return null; }
  setupListener(Matrix);
  let participants;
  try { participants = (await Matrix.groupMetadata(m.from)).participants; }
  catch { await m.reply('❌ Could not read the group members. Try again.'); return null; }
  const roles = checkGroupAdmins(Matrix, participants, m);
  if (!roles.isAdmins) { await m.reply('*🚫 Only group admins or the bot owner can use this command.*'); return null; }
  return { participants, roles };
}

cmd({
  pattern: 'ban',
  alias: ['banuser', 'silence'],
  desc: 'Ban a member: everything they send in this group is deleted',
  category: 'group',
  react: '🚫',
}, async (m, Matrix) => {
  const ctx = await groupContext(m, Matrix);
  if (!ctx) return;
  const { participants, roles } = ctx;

  const targets = resolveTargets(m, participants);
  if (!targets.length) {
    return m.reply(`🚫 *Ban a member*\n\n> ${m.prefix}ban @member\n> ${m.prefix}ban 255753668403\n> reply to a member's message with ${m.prefix}ban\n\nUnban: ${m.prefix}unban\nList: ${m.prefix}banlist`);
  }

  const mine = protectedUsers(Matrix);
  const data = readBans();
  data[m.from] ||= { banned: {} };
  data[m.from].banned ||= {};
  const banned = data[m.from].banned;
  const done = [];

  for (const t of targets.slice(0, MAX_TARGETS)) {
    const tag = tagOf(t);
    if (t.users.some(u => mine.includes(u))) { await m.reply('❌ I will not ban the bot or its owner.'); continue; }
    if (t.person?.admin === 'admin' || t.person?.admin === 'superadmin') {
      await send(Matrix, m.from, `❌ @${tag} is a group admin. Remove their admin first, then ban.`, [t.jid]);
      continue;
    }
    if (Object.values(banned).some(e => entryMatches(e, t.users))) {
      await send(Matrix, m.from, `ℹ️ @${tag} is already banned.`, [t.jid]);
      continue;
    }
    banned[t.number] = { number: t.number, lid: t.lid || '', since: Date.now(), by: jidUser(m.sender) };
    done.push(t);
  }

  if (!done.length) return;
  try { writeBans(data); } catch (err) { return m.reply('❌ Could not save the ban: ' + err.message); }

  for (const t of done) await send(Matrix, m.from, banText(tagOf(t)), [t.jid]);
  if (!roles.isBotAdmins) {
    await m.reply('⚠️ The ban is saved, but I am not a group admin, so I cannot delete their messages. Make me admin.');
  }
});

cmd({
  pattern: 'unban',
  alias: ['unbanuser', 'unsilence'],
  desc: 'Unban a member so they can write in this group again',
  category: 'group',
  react: '✅',
}, async (m, Matrix) => {
  const ctx = await groupContext(m, Matrix);
  if (!ctx) return;

  const targets = resolveTargets(m, ctx.participants);
  if (!targets.length) {
    return m.reply(`✅ *Unban a member*\n\n> ${m.prefix}unban @member\n> ${m.prefix}unban 255753668403\n> reply to a member's message with ${m.prefix}unban`);
  }

  const data = readBans();
  const banned = bannedIn(data, m.from);
  const done = [];

  for (const t of targets.slice(0, MAX_TARGETS)) {
    const key = Object.keys(banned).find(k => entryMatches(banned[k], t.users));
    if (!key) { await send(Matrix, m.from, `ℹ️ @${tagOf(t)} is not banned.`, [t.jid]); continue; }
    delete banned[key];
    done.push(t);
  }

  if (!done.length) return;
  try { writeBans(data); } catch (err) { return m.reply('❌ Could not save the unban: ' + err.message); }
  for (const t of done) await send(Matrix, m.from, unbanText(tagOf(t)), [t.jid]);
});

cmd({
  pattern: 'banlist',
  alias: ['banned', 'listban'],
  desc: 'Show the banned members of this group',
  category: 'group',
  react: '📋',
}, async (m, Matrix) => {
  const ctx = await groupContext(m, Matrix);
  if (!ctx) return;
  const entries = Object.values(bannedIn(readBans(), m.from));
  if (!entries.length) return m.reply('✅ Nobody is banned in this group.');
  // the tag text has to be the same user id that is in the mention list
  const lines = entries.map((e, i) => `${i + 1}. @${e.lid || e.number} 🚫`);
  return send(Matrix, m.from, `🚫 *Banned members (${entries.length})*\n\n${lines.join('\n')}`,
    entries.map(e => (e.lid ? e.lid + '@lid' : e.number + '@s.whatsapp.net')));
});
