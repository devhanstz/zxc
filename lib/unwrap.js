// Message-shape helpers with no dependencies.
//
// Group messages (and your own messages sent from your phone) often carry
// extra bookkeeping parts next to the real content, e.g.
//   { senderKeyDistributionMessage: {...}, conversation: ".ping" }
// If the first key is taken as the message type, the bot reads an EMPTY
// body and silently ignores the command. That only happens in groups,
// which is why DMs worked while every group command did nothing.

const IGNORE = ['senderKeyDistributionMessage', 'messageContextInfo', 'messageSecret'];
const WRAPPERS = ['deviceSentMessage', 'documentWithCaptionMessage', 'viewOnceMessage',
  'viewOnceMessageV2Extension', 'editedMessage', 'groupMentionedMessage'];

export function pickType(msg) {
  if (!msg || typeof msg !== 'object') return undefined;
  const keys = Object.keys(msg).filter(k => !IGNORE.includes(k));
  return keys.find(k => k !== 'protocolMessage') || keys[0];
}

// Returns { message, type } with wrapper layers removed.
export function unwrapMessage(message) {
  let msg = message;
  for (let i = 0; i < 5; i++) {
    const t = pickType(msg);
    if (t && WRAPPERS.includes(t) && msg[t]?.message) msg = msg[t].message;
    else break;
  }
  return { message: msg, type: pickType(msg) };
}
