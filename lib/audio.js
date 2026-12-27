// Audio conversion using the ffmpeg that comes with the bot (system ffmpeg as fallback).
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
export let FFMPEG = 'ffmpeg';
try { FFMPEG = require('@ffmpeg-installer/ffmpeg').path; } catch {}

export async function convert(buffer, args, ext) {
  if (!buffer?.length) throw new Error('Empty media');
  const base = path.join(os.tmpdir(), 'hans-' + crypto.randomBytes(8).toString('hex'));
  const input = base + '.in';
  const output = `${base}.${ext}`;
  try {
    await fs.promises.writeFile(input, buffer);
    await new Promise((resolve, reject) => {
      execFile(FFMPEG, ['-y', '-v', 'error', '-i', input, ...args, output], { timeout: 120000 },
        (err, _out, stderr) => err ? reject(new Error(stderr?.trim() || err.message)) : resolve());
    });
    return await fs.promises.readFile(output);
  } finally {
    for (const f of [input, output]) fs.promises.unlink(f).catch(() => {});
  }
}

export const toMp3 = buf => convert(buf, ['-vn', '-ac', '2', '-ar', '44100', '-b:a', '128k'], 'mp3');

// WhatsApp voice notes only play as mono OGG/Opus.
export const toVoiceNote = buf =>
  convert(buf, ['-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k'], 'ogg');

export const VOICE_MIME = 'audio/ogg; codecs=opus';
