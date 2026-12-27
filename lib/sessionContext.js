// The session bot runs ONE number. Plugins shared with the mini bot ask for "all sockets"
// and "run as this socket": here that is simply the one connected socket.
let current;
export const allSockets = () => (current ? [current] : []);
export const runAsSock = (sock, fn) => fn();
export function registerSocket(sock) {
  current = sock;
  global.sock = sock;
  for (const hook of global.socketHooks || []) { try { hook(sock); } catch {} }
}
global.allSockets = allSockets;
global.runAsSock = runAsSock;
