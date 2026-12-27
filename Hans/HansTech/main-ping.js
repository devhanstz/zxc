import { cmd } from '../../lib/commandRegistry.js';
import config from '../../config.js';
import { performance } from 'perf_hooks'; // Node built-in, no npm package needed

cmd({
  pattern: "ping",
  alias: ["speed"],
  desc: "Check bot speed",
  category: "main",
  react: "⚡",
}, async (m, conn) => {
  let fgg = {
    key: { fromMe: false, participant: `0@s.whatsapp.net`, remoteJid: 'status@broadcast' },
    message: {
      contactMessage: {
        displayName: `VORTEX_XMD`,
        vcard: `BEGIN:VCARD\nVERSION:3.0\nN:;a,;;;\nFN:'Vortex_Xmd-Bot'\nitem1.TEL;waid=${m.sender.split('@')[0]}:${m.sender.split('@')[0]}\nitem1.X-ABLabel:Ponsel\nEND:VCARD`,
      },
    },
  };
  const start = performance.now();
  let pingMsg = await conn.sendMessage(m.from, { text: 'SPEED...' }, { quoted: fgg });
  const latency = (performance.now() - start).toFixed(2);

  try {
    await conn.relayMessage(
      m.from,
      {
        protocolMessage: {
          key: pingMsg.key,
          type: 14,
          editedMessage: {
            conversation: `*VORTEX_XMD:* *${latency} ms*`,
          },
        },
      },
      {}
    );
  } catch (err) {
    // Editing the placeholder isn't supported on every WA client/version;
    // fall back to a normal reply instead of failing silently.
    await m.reply(`*VORTEX_XMD:* *${latency} ms*`);
  }
});
