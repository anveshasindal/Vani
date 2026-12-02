import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blobToArrayBuffer,
  chunksToAudioBlob,
  detectAudioMimeType,
} from './audioEncoding.js';

test('blobToArrayBuffer converts Blob to ArrayBuffer', async () => {
  const blob = new Blob([new Uint8Array([10, 20, 30])]);
  const buffer = await blobToArrayBuffer(blob);
  assert.ok(buffer instanceof ArrayBuffer);
  assert.deepEqual([...new Uint8Array(buffer)], [10, 20, 30]);
});

test('detectAudioMimeType identifies WAV header and defaults to audio/mpeg', () => {
  const wavHeader = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, // RIFF
    0x24, 0x00, 0x00, 0x00,
    0x57, 0x41, 0x56, 0x45, // WAVE
  ]);
  assert.equal(detectAudioMimeType([wavHeader]), 'audio/wav');

  const mp3Header = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(detectAudioMimeType([mp3Header]), 'audio/mpeg');
});

test('chunksToAudioBlob combines ArrayBuffer and Uint8Array chunks cleanly', async () => {
  const part1 = new Uint8Array([
    0x52, 0x49, 0x46, 0x46,
    0x08, 0x00, 0x00, 0x00,
    0x57, 0x41, 0x56, 0x45,
  ]).buffer;
  const part2 = new Uint8Array([0x01, 0x02]);

  const blob = chunksToAudioBlob([part1, part2]);
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'audio/wav');
  assert.equal(blob.size, 14);
  assert.equal(chunksToAudioBlob([]), null);
});
