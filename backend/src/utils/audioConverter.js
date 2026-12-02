import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import ffmpegStaticPath from 'ffmpeg-static';
import { env } from '../config/env.js';

const execFileAsync = promisify(execFile);

/**
 * Checks whether a Buffer has a valid RIFF/WAVE header.
 * @param {Buffer} buffer
 * @returns {boolean}
 */
export function isValidWavBuffer(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.byteLength >= 44 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  );
}

/**
 * Converts browser-recorded audio (e.g. WebM/Opus, Ogg, MP4, or WAV)
 * to 16kHz mono 16-bit PCM WAV required by Bhashini ASR.
 *
 * @param {Buffer} inputBuffer
 * @param {object} [options]
 * @param {string} [options.ffmpegPath]
 * @param {number} [options.timeoutMs]
 * @returns {Promise<Buffer>}
 */
export async function convertTo16kMonoWav(inputBuffer, options = {}) {
  if (!Buffer.isBuffer(inputBuffer) || inputBuffer.byteLength === 0) {
    const err = new Error('Cannot convert empty audio buffer');
    err.code = 'ASR_FAILED';
    throw err;
  }

  const ffmpegPath = options.ffmpegPath || ffmpegStaticPath;
  if (!ffmpegPath) {
    const err = new Error('ffmpeg binary path is not available');
    err.code = 'ASR_FAILED';
    throw err;
  }

  const timeoutMs = options.timeoutMs ?? env.UPSTREAM_TIMEOUT_MS;
  const id = randomUUID();
  const tempDir = os.tmpdir();
  const inputPath = path.join(tempDir, `vani-in-${id}.bin`);
  const outputPath = path.join(tempDir, `vani-out-${id}.wav`);

  try {
    await fs.writeFile(inputPath, inputBuffer);

    await execFileAsync(
      ffmpegPath,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inputPath,
        '-ac',
        '1',
        '-ar',
        '16000',
        '-acodec',
        'pcm_s16le',
        '-f',
        'wav',
        outputPath,
      ],
      {
        timeout: timeoutMs,
        windowsHide: true,
      }
    );

    const wavBuffer = await fs.readFile(outputPath);
    if (!isValidWavBuffer(wavBuffer)) {
      const err = new Error('Audio conversion produced an invalid WAV buffer');
      err.code = 'ASR_FAILED';
      throw err;
    }

    return wavBuffer;
  } catch (err) {
    if (err.code === 'ASR_FAILED') {
      throw err;
    }
    const wrapped = new Error(`Failed to convert audio to 16kHz mono WAV: ${err.message}`);
    wrapped.code = err.killed || err.signal === 'SIGTERM' ? 'UPSTREAM_TIMEOUT' : 'ASR_FAILED';
    wrapped.cause = err;
    throw wrapped;
  } finally {
    await Promise.allSettled([
      fs.unlink(inputPath).catch(() => {}),
      fs.unlink(outputPath).catch(() => {}),
    ]);
  }
}
