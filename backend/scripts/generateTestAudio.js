import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_OUTPUT_PATH = path.resolve(__dirname, '../assets/test-response.wav');

/**
 * Generates a 1.5-second 22050Hz 16-bit mono PCM WAV chime (~66KB)
 * so Phase 2 can stream multi-frame <=16KB audio chunks without external APIs.
 * @param {string} [outputPath]
 * @returns {string}
 */
export function generateTestWav(outputPath = DEFAULT_OUTPUT_PATH) {
  const sampleRate = 22050;
  const durationSeconds = 1.5;
  const numSamples = Math.floor(sampleRate * durationSeconds);
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataByteLength = numSamples * blockAlign;

  const buffer = Buffer.alloc(44 + dataByteLength);

  // RIFF header
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8, 'ascii');

  // fmt subchunk
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM
  buffer.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);

  // data subchunk
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataByteLength, 40);

  // Pleasant two-note ascending chime (C5 -> E5 -> G5) with smooth fade-in/out
  const notes = [
    { start: 0, end: 0.45, freq: 523.25 },
    { start: 0.45, end: 0.9, freq: 659.25 },
    { start: 0.9, end: 1.5, freq: 783.99 },
  ];

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const activeNote = notes.find((n) => t >= n.start && t < n.end) || notes[notes.length - 1];
    const localDuration = activeNote.end - activeNote.start;
    const localT = t - activeNote.start;
    const attack = Math.min(1, localT / 0.025);
    const decay = Math.max(0, 1 - localT / localDuration);
    const envelope = attack * (0.35 + 0.65 * decay);
    const sample = Math.sin(2 * Math.PI * activeNote.freq * t) * 0.45 * envelope;
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, buffer);
  return outputPath;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const writtenPath = generateTestWav();
  const stats = fs.statSync(writtenPath);
  console.log(`Generated dummy test audio at ${writtenPath} (${stats.size} bytes)`);
}
