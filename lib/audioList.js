// Random menu audio from the GitHub folder. Every audio plays once before any repeats.
const LIST_URL = 'https://api.github.com/repos/Mrhanstz/HansTz-Sever/contents/databaseaudios';
const REFRESH_MS = 60 * 60 * 1000; // GitHub limits requests, so look for new files once an hour

let files = [], checked = 0, loading = null;

export function listAudios() {
  if (Date.now() - checked > REFRESH_MS && !loading) {
    loading = fetch(LIST_URL, { headers: { 'User-Agent': 'Vortex-Xmd' }, signal: AbortSignal.timeout(10000) })
      .then(async res => {
        if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
        const found = (await res.json()).filter(f => f.type === 'file' && /\.mp3$/i.test(f.name));
        files = [...new Map(found.map(f => [f.sha, f])).values()]; // same audio twice counts once
        checked = Date.now();
      })
      .catch(err => {
        console.error('Audio list:', err.message);
        checked = Date.now() - REFRESH_MS + 60_000; // try again in 1 minute
      })
      .finally(() => { loading = null; });
  }
  // the old list keeps working while a new one loads
  return files.length ? Promise.resolve(files) : (loading || Promise.resolve()).then(() => files);
}

const bags = new WeakMap(); // socket (one per number) -> { queue, last }

// the next audio for this number, without taking it
export async function peekAudio(sock) {
  const all = await listAudios();
  if (!all.length) return null;
  let bag = bags.get(sock);
  if (!bag) bags.set(sock, bag = { queue: [], last: null });
  bag.queue = bag.queue.filter(sha => all.some(f => f.sha === sha));
  if (!bag.queue.length) {
    bag.queue = all.map(f => f.sha);
    for (let i = bag.queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag.queue[i], bag.queue[j]] = [bag.queue[j], bag.queue[i]];
    }
    // a new round never starts with the audio that just played
    if (bag.queue.length > 1 && bag.queue[0] === bag.last) bag.queue.push(bag.queue.shift());
  }
  return all.find(f => f.sha === bag.queue[0]);
}

export async function takeAudio(sock) {
  const file = await peekAudio(sock);
  if (!file) return null;
  const bag = bags.get(sock);
  // two menus at the same moment must not take the same audio
  bag.queue = bag.queue.filter(sha => sha !== file.sha);
  bag.last = file.sha;
  return file;
}
