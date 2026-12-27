// The ONE place where the bot loads Baileys (@whiskeysockets/baileys 7.2.4).
// In 7.x the default export is the socket function itself and the helpers are named exports,
// so everything is gathered here into one object that works the same in every file.
import * as ns from '@whiskeysockets/baileys';

const def = ns.default;
const makeWASocket =
  ns.makeWASocket ||
  (typeof def === 'function' ? def : def?.makeWASocket || def?.default) ||
  ns.makeSocket;
if (typeof makeWASocket !== 'function') {
  throw new Error(`makeWASocket not found in Baileys. Available exports: ${Object.keys(ns).join(', ')}`);
}

const B = { ...(def && typeof def === 'object' ? def : {}), ...ns, makeWASocket };
export default B;
