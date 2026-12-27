import { cmd } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import { ensureStatusSettings, readStatusSetting, writeStatusSetting, markOnline } from '../../lib/autoStatus.js';

// settings live in allsettings.json -> "autostatusview" (see lib/autoStatus.js)
ensureStatusSettings();

cmd({
  pattern: 'autostatusview',
  alias: ['autosview', 'autoview', 'statusview'],
  desc: 'Turn Auto Status View on/off',
  category: 'owner',
  react: '👀',
}, async (m, Matrix) => {
  if (!isOwnerMessage(Matrix, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  const text = (m.text || '').trim().toLowerCase();
  if (text !== 'on' && text !== 'off') {
    return m.reply(`*Auto Status View* is ${readStatusSetting('autostatusview') ? 'on ✅' : 'off ❌'}\n\nUse: ${m.prefix}autostatusview on | off`);
  }
  writeStatusSetting('autostatusview', text === 'on');
  if (text === 'on') { markOnline(Matrix); global.ensureStatusReadReceipts?.(Matrix); } // online + read receipts ON
  return m.reply(`✅ Auto Status View is ${text}`);
});
