import { cmd } from '../../lib/commandRegistry.js';
import { changeMembers } from '../../lib/targets.js';

cmd({ pattern: 'demote', alias: ['unadmin'], desc: 'Remove admin', category: 'group', react: '📉' },
  (m, sock) => changeMembers(m, sock, 'demote', 'No longer admin'));
