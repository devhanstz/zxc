import { cmd } from '../../lib/commandRegistry.js';
import { changeMembers } from '../../lib/targets.js';

cmd({ pattern: 'promote', alias: ['admin', 'toadmin'], desc: 'Make admin (or: promote all)', category: 'group', react: '📈' },
  (m, sock) => changeMembers(m, sock, 'promote', 'Now admin'));
