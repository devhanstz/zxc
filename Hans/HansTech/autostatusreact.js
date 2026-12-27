import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import { ensureStatusSettings, readStatusSetting, writeStatusSetting, markOnline } from '../../lib/autoStatus.js';

// settings live in allsettings.json -> "autostatusreact" (see lib/autoStatus.js)
ensureStatusSettings();

cmd({
  pattern: 'autostatusreact',
  alias: ['autosreact', 'statusreact', 'autolikestatus'],
  desc: 'Turn Auto Status React on/off',
  category: 'owner',
  react: '❤️',
}, async (m, Matrix) => {
  if (!isOwnerMessage(Matrix, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  const text = (m.text || '').trim().toLowerCase();
  if (text !== 'on' && text !== 'off') {
    return m.reply(`*Auto Status React* is ${readStatusSetting('autostatusreact') ? 'on ✅' : 'off ❌'}\n\nUse: ${m.prefix}autostatusreact on | off`);
  }
  writeStatusSetting('autostatusreact', text === 'on');
  if (text === 'on') { markOnline(Matrix); global.ensureStatusReadReceipts?.(Matrix); } // online + read receipts ON
  return m.reply(`✅ Auto Status React is ${text}`);
});
