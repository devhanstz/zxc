import { cmd } from '../../lib/commandRegistry.js';
import { changeMembers } from '../../lib/targets.js';

cmd({ pattern: 'kick', alias: ['remove'], desc: 'Remove a member', category: 'group', react: '👢' },
  (m, sock) => changeMembers(m, sock, 'remove', 'Removed'));
