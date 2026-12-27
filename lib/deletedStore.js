// Messages kept for anti-delete: in memory and on disk (survives a restart), for 24 hours.
import fs from 'fs';
import path from 'path';

const ROOT = path.join(process.cwd(), 'data', 'antidelete');
const KEEP_MS = 24 * 3600 * 1000;
const MAX_BYTES = 500 * 1024 * 1024; // oldest files go first above this
const mem = new Map(); // "number/id" -> record
const taken = new Set(); // being reported now, so never reported twice

const safe = text => String(text || 'x').replace(/[^\w.-]/g, '_').slice(0, 150);
const file = (number, id, ext) => path.join(ROOT, safe(number), safe(id) + ext);

// the record is available AT ONCE; "media" is a promise that may still be downloading
export function remember(number, id, record, media) {
  const key = `${number}/${id}`;
  const entry = { ...record, timestamp: Date.now() };
  mem.set(key, entry);
  if (mem.size > 20000) mem.delete(mem.keys().next().value); // still on disk
  const json = file(number, id, '.json');
  const bin = file(number, id, '.bin');
  entry.saved = (async () => {
    await fs.promises.mkdir(path.dirname(json), { recursive: true });
    await fs.promises.writeFile(json, JSON.stringify(record));
    const buffer = media ? await media.catch(() => null) : null;
    if (buffer) await fs.promises.writeFile(bin, buffer);
  })().catch(err => console.error('Antidelete save:', err.message));
  entry.media = media;
  return entry;
}

// checked without waiting, so a delete can never slip past its message
export const has = (number, id) => !taken.has(`${number}/${id}`) &&
  (mem.has(`${number}/${id}`) || fs.existsSync(file(number, id, '.json')));

// returns the record once (with its media); call forget() when it has been delivered
export async function take(number, id) {
  const key = `${number}/${id}`;
  const json = file(number, id, '.json');
  const bin = file(number, id, '.bin');
  if (taken.has(key)) return null;
  taken.add(key);
  if (taken.size > 5000) taken.delete(taken.values().next().value);
  let entry = mem.get(key);
  mem.delete(key);
  if (!entry) {
    try { entry = JSON.parse(await fs.promises.readFile(json, 'utf8')); } catch { return null; }
  }
  let buffer = entry.media ? await entry.media.catch(() => null) : null;
  await entry.saved;
  if (!buffer && entry.mediaType) buffer = await fs.promises.readFile(bin).catch(() => null);
  return { ...entry, mediaBuffer: buffer };
}

// delete it from the bot's storage
export async function forget(number, id) {
  for (const ext of ['.json', '.bin']) await fs.promises.rm(file(number, id, ext), { force: true }).catch(() => {});
}

async function sweep() {
  const files = [];
  for (const dir of await fs.promises.readdir(ROOT).catch(() => [])) {
    for (const name of await fs.promises.readdir(path.join(ROOT, dir)).catch(() => [])) {
      const full = path.join(ROOT, dir, name);
      const stat = await fs.promises.stat(full).catch(() => null);
      if (stat) files.push({ full, time: stat.mtimeMs, size: stat.size });
    }
  }
  let total = files.reduce((n, f) => n + f.size, 0);
  for (const f of files.sort((a, b) => a.time - b.time)) {
    if (Date.now() - f.time < KEEP_MS && total <= MAX_BYTES) break;
    await fs.promises.rm(f.full, { force: true }).catch(() => {});
    total -= f.size;
  }
  for (const [key, e] of mem) if (Date.now() - e.timestamp > KEEP_MS) mem.delete(key);
}
sweep().catch(() => {});
setInterval(() => sweep().catch(() => {}), 10 * 60 * 1000).unref?.();
