import { getMenuImage, MENU_IMAGE_URL } from '../../lib/menuMedia.js';
import { cmd } from '../../lib/commandRegistry.js';
import fs from 'fs/promises';
import { toVoiceNote, VOICE_MIME } from '../../lib/audio.js';
import config from '../../config.js';
import fetch from 'node-fetch';

cmd({
  pattern: "repo",
  alias: [],
  desc: "Show bot repo",
  category: "main",
  react: "📦",
}, async (m, sock) => {
  try {
    const repoUrl = "https://api.github.com/repos/mrhanstz/HANS-XMD_V3";
    const response = await fetch(repoUrl);
    const repoData = await response.json();

    const styles = [
      `
╭━〔 *VORTEX-XMD_V2 REPO* 〕━⬣
┃🔧║*Repo:* ${repoData.html_url}
┃⭐║*Stars:* ${repoData.stargazers_count}
┃🍴║*Forks:* ${repoData.forks_count}
┃👁║*Watchers:* ${repoData.watchers_count}
┃💫║*Owner:* ${repoData.owner.login}
┃⚙️║*Status:* ${repoData.archived ? "Archived" : "Active"}
╰───────────────⬣`,

      `
═══❖*VORTEX-XMD_V3*═══
═══════════════
> ★║ GitHub Repo Info
> ★║ Stars: ${repoData.stargazers_count}
> ★║ Forks: ${repoData.forks_count}
> ★║ Watchers: ${repoData.watchers_count}
> ★║ Owner: ${repoData.owner.login}
> ★║ Status: ${repoData.archived ? "Archived" : "Active"}
> ★║ URL: ${repoData.html_url}
═══════════════❥`,

      `
╭───────────────◆
│    *VORTEX-XMD_V2 GITHUB*
║───────────────◆
│🔗 ${repoData.html_url}
│⭐ Stars: ${repoData.stargazers_count}
│🍴 Forks: ${repoData.forks_count}
│👁 Watchers: ${repoData.watchers_count}
│🛠 Status: ${repoData.archived ? "Archived" : "Active"}
╰────────────────◆`
    ];

    const caption = styles[Math.floor(Math.random() * styles.length)];

    await sock.sendMessage(m.from, {
      image: (await getMenuImage()) || { url: MENU_IMAGE_URL },
      caption: caption,
      contextInfo: {
        forwardingScore: 5,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
          newsletterName: "HansTz - Vortex-Xmd",
          newsletterJid: "120363421513037430@newsletter"
        }
      }
    }, { quoted: m });

    try {
      const mp3 = await fs.readFile(new URL('../../Hans-Tz/HansTz.mp3', import.meta.url));
      await sock.sendMessage(m.from, {
        audio: await toVoiceNote(mp3),
        mimetype: VOICE_MIME,
        ptt: true
      }, { quoted: m });
    } catch (audioErr) {
      console.error('Repo audio send failed (non-fatal):', audioErr.message);
    }

  } catch (e) {
    await sock.sendMessage(m.from, { text: `❌ Error fetching repo info:\n${e.message}` }, { quoted: m });
    console.log("Repo Error:", e);
  }
});
