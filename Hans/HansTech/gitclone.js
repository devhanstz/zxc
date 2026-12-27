// .gitclone <GitHub link>: downloads the repository zip and sends it
import { cmd } from '../../lib/commandRegistry.js';

const MAX = 100 * 1024 * 1024;

cmd({ pattern: 'gitclone', desc: 'Download a GitHub repo as zip', category: 'download', react: '📥' }, async (m, sock) => {
  const found = (m.text || '').match(/github\.com[/:]([\w.-]+)\/([\w.-]+)(?:\/tree\/([^\s?#]+))?/i);
  if (!found) return m.reply(`Example: ${m.prefix}gitclone https://github.com/user/repo`);
  const [, user, name, branch] = found;
  const repo = name.replace(/\.git$/i, '');
  const url = `https://api.github.com/repos/${user}/${repo}/zipball` + (branch ? `/${branch.replace(/\/$/, '')}` : '');
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Vortex-Xmd' }, signal: AbortSignal.timeout(120_000) });
    if (res.status === 404) return m.reply('❌ Repository not found (it may be private).');
    if (res.status === 403 || res.status === 429) return m.reply('❌ GitHub limit reached. Try again later.');
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX) return m.reply('❌ Repository is bigger than 100 MB.');
      chunks.push(chunk);
    }
    await sock.sendMessage(m.from,
      { document: Buffer.concat(chunks), fileName: `${repo}.zip`, mimetype: 'application/zip' }, { quoted: m });
  } catch (err) {
    await m.reply(`❌ Download failed: ${err.message}`);
  }
});
