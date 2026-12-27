// Every command reply quotes this contact card (like .ping). One place for all commands.
import { AsyncLocalStorage } from 'async_hooks';

const store = new AsyncLocalStorage();

const card = number => ({
  key: { fromMe: false, participant: '0@s.whatsapp.net', remoteJid: 'status@broadcast' },
  message: {
    contactMessage: {
      displayName: 'VORTEX_XMD',
      vcard: `BEGIN:VCARD\nVERSION:3.0\nN:;a,;;;\nFN:'Vortex_Xmd-Bot'\nitem1.TEL;waid=${number}:${number}\nitem1.X-ABLabel:Ponsel\nEND:VCARD`,
    },
  },
});

// run one command; everything it sends to the same chat gets the card
export function withCard(m, fn) {
  const number = String(m.sender || '').split('@')[0].split(':')[0];
  return store.run({ chat: m.from, id: m.key?.id, quoted: card(number) }, fn);
}

// reactions, deletes, edits and quotes of OTHER messages are left as they are
export function quoteFor(jid, content, quoted) {
  const s = store.getStore();
  if (!s || jid !== s.chat || content?.react || content?.delete || content?.edit) return quoted;
  if (quoted && quoted.key?.id !== s.id) return quoted;
  return s.quoted;
}
