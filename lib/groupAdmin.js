// Shared group-admin helper.
//
// WHY THE OLD CHECK FAILED
// WhatsApp now lists group members by LID (1234...@lid) instead of phone
// number (255...@s.whatsapp.net). The bot compared its phone-number JID
// with that list, found no match, and answered "I'm not a group admin"
// even when the linked account (the owner) really was admin.
//
// RULES IMPLEMENTED HERE
//  - The bot runs on the owner's account, so "owner" and "bot" are the same
//    WhatsApp user. If the owner/bot account is an admin, BOTH the sender
//    check and the bot check pass.
//  - The owner (OWNER_NUMBER, or any message sent from the bot's own
//    account) always passes the "sender is admin" check.
//  - Participants are matched by every id form they expose
//    (id, lid, phoneNumber, jid), comparing only the user part.

import fs from 'fs';
import config from '../config.js';

function ownerNumber() {
  try { return JSON.parse(fs.readFileSync('./lib/allsettings.json', 'utf8')).owner?.number || config.OWNER_NUMBER; } catch { return config.OWNER_NUMBER; }
}

// "255603878403:12@s.whatsapp.net" / "1234@lid" / "255..@c.us" -> "255603878403"
export function jidUser(jid) {
  if (!jid || typeof jid !== 'string') return '';
  return jid.split('@')[0].split(':')[0];
}

function participantUsers(p) {
  const out = new Set();
  for (const v of [p?.id, p?.lid, p?.phoneNumber, p?.jid, p?.phone_number]) {
    const u = jidUser(v);
    if (u) out.add(u);
  }
  return out;
}

const isAdminRole = (p) => p?.admin === 'admin' || p?.admin === 'superadmin';

export function findParticipant(participants, jid) {
  if (!Array.isArray(participants) || !jid) return undefined;
  const wanted = Array.isArray(jid) ? jid.map(jidUser).filter(Boolean) : [jidUser(jid)];
  if (!wanted.length) return undefined;
  return participants.find(p => {
    const users = participantUsers(p);
    return wanted.some(w => users.has(w));
  });
}

export function isParticipantAdmin(participants, jid) {
  return isAdminRole(findParticipant(participants, jid));
}

// All user-ids that mean "the bot / owner account".
function selfUsers(sock, m) {
  const set = new Set();
  const add = (v) => { const u = jidUser(v); if (u) set.add(u); };
  add(sock?.user?.id);
  add(sock?.user?.lid);
  add(sock?.user?.jid);
  add(ownerNumber());
  // Messages sent from the bot's own account: remember the id it uses in
  // groups (this is the LID when WhatsApp uses LIDs).
  if (m && (m.isSelf || m.key?.fromMe)) {
    add(m.sender);
    add(m.key?.participant);
    if (sock) {
      sock._selfUsers = sock._selfUsers || new Set();
      for (const x of [m.sender, m.key?.participant]) {
        const u = jidUser(x);
        if (u) sock._selfUsers.add(u);
      }
    }
  }
  if (sock?._selfUsers) for (const u of sock._selfUsers) set.add(u);
  return set;
}

// Main entry point used by the handler and every group command.
// Returns { isOwner, isAdmins, isBotAdmins }.
export function checkGroupAdmins(sock, participants, m) {
  const self = selfUsers(sock, m);
  const senderUser = jidUser(m?.sender);

  const senderPart = findParticipant(participants, m?.sender);
  const senderUsers = senderPart ? participantUsers(senderPart) : new Set([senderUser]);

  const fromSelf = !!(m && (m.isSelf || m.key?.fromMe));
  const isOwner = fromSelf || [...senderUsers].some(u => self.has(u));

  // The owner/bot account as it appears in the group member list.
  const selfPart = (participants || []).find(p =>
    [...participantUsers(p)].some(u => self.has(u)));
  const selfIsAdmin = isAdminRole(selfPart) || (fromSelf && isAdminRole(senderPart));

  const isAdmins = isAdminRole(senderPart) || isOwner;
  // Owner and bot are the same account: owner admin => bot admin.
  const isBotAdmins = selfIsAdmin || (isOwner && isAdminRole(senderPart));

  return { isOwner, isAdmins, isBotAdmins };
}

// True when the message comes from the owner / the bot's own account,
// whether WhatsApp reports the sender as phone number, LID or legacy JID.
export function isOwnerMessage(sock, m) {
  if (!m) return false;
  if (m.isSelf || m.key?.fromMe) return true;
  return selfUsers(sock, m).has(jidUser(m.sender));
}
