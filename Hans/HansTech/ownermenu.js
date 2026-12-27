// Owner menu: short text with settings buttons
import { cmd, commands } from '../../lib/commandRegistry.js';
import { isOwnerMessage } from '../../lib/groupAdmin.js';
import { NEWSLETTER_CONTEXT, getUploadedImage, sendMenuCard, sendMenuAudio } from '../../lib/menuMedia.js';
import { relay } from '../../lib/fastMedia.js';
import { isActive } from '../../lib/presence.js';
import fs from 'fs';
import { proto } from '@whiskeysockets/baileys';

function readAll() {
  try { return JSON.parse(fs.readFileSync('./lib/allsettings.json', 'utf8')); } catch { return {}; }
}

const shortCaption = m => `╭━〔  OWNER MENU 〕━━━┈⊷
┃🧩┃ Prefix: ${m.prefix || 'non'}
┃🔧┃ Mode: ${m.mode}
┃⚙️┃ All Settings in buttons ⬇️
╰━━━━━━━━━━━━━━━━━┈⊷`;

function buildButtons(prefix, mode, settings) {
  const known = new Set(commands.flatMap(c => [c.pattern, ...(c.alias || [])]));
  const row = (title, command, description = '') => ({ title, description, id: prefix + command });
  const toggle = (name, label) => {
    const active = name === 'alwaysonline' ? isActive(settings) : settings[name]?.[name] === true;
    return row(`${label}: ${active ? '✅ ON (turn off)' : '❌ OFF (turn on)'}`, `${name} ${active ? 'off' : 'on'}`);
  };
  const toggles = list => list.filter(([n]) => known.has(n)).map(([n, l]) => toggle(n, l));
  const select = (title, sections) => ({
    name: 'single_select',
    buttonParamsJson: JSON.stringify({ title, sections })
  });
  const quick = (text, command) => ({
    name: 'quick_reply',
    buttonParamsJson: JSON.stringify({ display_text: text, id: prefix + command })
  });

  return [
    select('🔧 ᴍᴀɴᴀɢᴇ ғᴇᴀᴛᴜʀᴇs', [
      { title: '🤖 Bot Mode', rows: [
        row(`🔒 Private Mode${mode === 'private' ? ' ✅' : ''}`, 'mode private', 'Only the owner can use commands'),
        row(`🔓 Public Mode${mode === 'public' ? ' ✅' : ''}`, 'mode public', 'Everyone can use commands')
      ] },
      { title: '⚡ Auto Features', rows: toggles([['autoreact', 'Auto React'], ['autotyping', 'Auto Typing'],
        ['autorecording', 'Auto Recording'], ['autoread', 'Auto Read'], ['alwaysonline', 'Always Online'],
        ['autosticker', 'Auto Sticker'], ['chatbot', 'Chatbot']]) },
      { title: '👀 Status', rows: toggles([['autostatusview', 'Status View'], ['autostatusreact', 'Status React']]) },
      { title: '🛡️ Security', rows: [
        ...toggles([['anticall', 'Anti-Call']]),
        row('📥 Anti-Delete DM', 'antidelete dm', 'Send deleted messages to your inbox'),
        row('📢 Anti-Delete All', 'antidelete all', 'Resend in the same chat'),
        row('❌ Anti-Delete Off', 'antidelete off'),
        row('📥 Anti-ViewOnce DM', 'antiviewonce dm', 'Send view-once media to your inbox'),
        row('📢 Anti-ViewOnce All', 'antiviewonce all', 'Resend in the same chat'),
        row('❌ Anti-ViewOnce Off', 'antiviewonce off')
      ] }
    ]),
    select('⚙️ ᴏᴛʜᴇʀ sᴇᴛᴛɪɴɢs', [
      { title: '🔧 Prefix', rows: [
        row('Change Prefix', 'setprefix', 'Shows how to set a new prefix'),
        row('Reset Prefix', 'setprefix .', 'Back to .'),
        row('No Prefix', 'setprefix non', 'Type commands without a prefix')
      ] },
      { title: '🤖 Bot Control', rows: [
        row('Restart Bot', 'restart'),
        row('Alive', 'alive'),
        row('Ping', 'ping'),
        row('Update', 'update', 'Pull the latest code')
      ] }
    ]),
    quick('📃 ᴏᴡɴᴇʀ ᴍᴇɴᴜ ʟɪsᴛ', 'ownermenu'),
    quick('🔙 ʙᴀᴄᴋ ᴛᴏ ᴍᴇɴᴜ', 'menu')
  ];
}

// plain picture + text
async function sendPlain(sock, m, caption) {
  await sendMenuCard(sock, m.from, caption, { ...NEWSLETTER_CONTEXT, mentionedJid: [m.sender] }, m);
}

export async function sendWithButtons(sock, m, caption, buttons, footer = 'HansTz - Vortex-Xmd') {
  const imageMessage = await getUploadedImage(sock);
  const content = {
    interactiveMessage: proto.Message.InteractiveMessage.fromObject({
      header: { hasMediaAttachment: !!imageMessage, ...(imageMessage ? { imageMessage } : {}) },
      body: { text: caption },
      ...(footer ? { footer: { text: footer } } : {}),
      nativeFlowMessage: { buttons, messageParamsJson: '' },
      contextInfo: { ...NEWSLETTER_CONTEXT, mentionedJid: [m.sender] }
    })
  };
  await relay(sock, m.from, content, {
    quoted: m,
    additionalNodes: [{
      tag: 'biz', attrs: {},
      content: [{
        tag: 'interactive', attrs: { type: 'native_flow', v: '1' },
        content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }]
      }]
    }]
  });
}

// the owner menu: short text and buttons (no button that opens itself)
async function sendOwnerMenu(sock, m) {
  const caption = shortCaption(m);
  const buttons = buildButtons(m.prefix, m.mode, readAll())
    .filter(btn => !btn.buttonParamsJson.includes(`${m.prefix}ownermenu"`));
  try {
    await sendWithButtons(sock, m, caption, buttons);
  } catch (err) {
    console.error('Owner menu buttons failed:', err.message);
    await sendPlain(sock, m, caption);
  }
}

// connected message: only the start text, with the settings buttons under it
export async function sendStartMessage(sock, m, text) {
  try {
    await sendWithButtons(sock, m, text, buildButtons(m.prefix, m.mode, readAll()), '');
  } catch (err) {
    console.error('Start message buttons failed:', err.message);
    await sendPlain(sock, m, text);
  }
}


cmd({ pattern: 'ownermenu', alias: ['omenu', 'ownerlist'], desc: 'Owner menu', category: 'owner', react: '👑' }, async (m, sock) => {
  if (!isOwnerMessage(sock, m)) return m.reply('*📛 THIS IS AN OWNER COMMAND*');
  await sendOwnerMenu(sock, m);
  sendMenuAudio(sock, m);
});
