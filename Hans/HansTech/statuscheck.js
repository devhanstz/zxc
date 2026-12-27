// Shows what autostatusview.js and autostatusreact.js have each seen since connecting.
import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';

const ago = ms => {
  if (!ms) return 'never';
  const s = Math.round((Date.now() - ms) / 1000);
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
};

cmd({
  pattern: 'statuscheck',
  alias: ['statustest', 'statusinfo'],
  desc: 'Check auto status view/react: settings and what arrived',
  category: 'owner',
  react: '🔎',
}, async (m, Matrix) => {
  if (!isOwnerMessage(Matrix, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  const viewOn = global.getAutoStatusView?.() === true;
  const reactOn = global.getAutoStatusReact?.() === true;
  const v = global.autoStatusViewStats?.get(Matrix) || {};
  const r = global.autoStatusReactStats?.get(Matrix) || {};
  const presenceAt = Math.max(v.presenceAt || 0, r.presenceAt || 0);
  const presenceError = v.presenceError || r.presenceError || '';
  const received = Math.max(v.received || 0, r.received || 0);
  const lastAt = Math.max(v.lastAt || 0, r.lastAt || 0);

  const lines = [
    '*🔎 STATUS CHECK*',
    `👀 View: ${viewOn ? 'on ✅' : 'off ❌'}`,
    `💚 React: ${reactOn ? 'on ✅' : 'off ❌'}`,
    `🟢 Online signal: ${presenceAt ? `sent ${ago(presenceAt)}` : 'not sent'}${presenceError ? ` (${presenceError})` : ''}`,
    `📖 Read receipts: ${v.readReceipts ? (v.readReceipts === 'all' ? 'everyone ✅' : `${v.readReceipts} ❌ (poster will NOT see your views: WhatsApp > Settings > Privacy > Read receipts > ON)`) : 'unknown yet'}`,
    `📨 Any message seen: ${v.anyMessageAt ? ago(v.anyMessageAt) : 'never'}`,
    '',
    `📥 Statuses received: ${received} (last ${ago(lastAt)})`,
    `✅ Viewed: ${v.viewed || 0}   ✅ Reacted: ${r.reacted || 0}`,
    `🛰️ WhatsApp answers: view ✔${v.serverOk || 0} ✖${v.serverErr || 0} ?${v.noAnswer || 0}   react ✔${r.serverOk || 0} ✖${r.serverErr || 0} ?${r.noAnswer || 0}`,
    `🔑 Poster id used: ${v.via || r.via || 'none yet'}`,
  ];
  const lastError = v.lastError || r.lastError || v.lastServerError || r.lastServerError || '';
  if (lastError) lines.push(`⚠️ Last error: ${lastError}`);
  lines.push('');
  if (!viewOn && !reactOn) lines.push('Both are off: turn one on with .autostatusview on / .autostatusreact on');
  else if (!presenceAt) lines.push('The online signal was not sent yet. Wait a minute and run .statuscheck again.');
  else if (!received && !v.anyMessageAt) lines.push('No message of any kind has reached the bot yet. Send the bot a normal chat message, then run .statuscheck again — if it still says never, the connection itself is not receiving.');
  else if (!received) lines.push('Normal messages arrive but no status has. Post a status from ANOTHER saved number, wait 10 seconds, then run .statuscheck again — this would point at status being filtered specifically.');
  else if (!v.viewed && !r.reacted) lines.push('Statuses arrive but no action ran: see the last error above.');
  else lines.push('Everything is working.');
  return m.reply(lines.join('\n'));
});
