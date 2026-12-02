import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import { io as createClient } from 'socket.io-client';
import { createApp } from '../app.js';
import { registerSockets } from './index.js';
import {
  DEFAULT_TEST_AUDIO_PATH,
  MAX_TTS_FRAME_BYTES,
  chunkBuffer,
} from './audioSessionHandler.js';

test('chunkBuffer splits buffers into <= 16KB frames without data loss', () => {
  const input = Buffer.alloc(40 * 1024, 0xab);
  const frames = chunkBuffer(input);
  assert.equal(frames.length, 3);
  assert.equal(frames[0].byteLength, MAX_TTS_FRAME_BYTES);
  assert.equal(frames[1].byteLength, MAX_TTS_FRAME_BYTES);
  assert.equal(frames[2].byteLength, 8 * 1024);
  assert.deepEqual(Buffer.concat(frames), input);
});

test('streams PROCESSING -> SPEAKING -> <=16KB test audio chunks -> tts_end over websocket', async () => {
  const app = createApp();
  const httpServer = http.createServer(app);
  const io = registerSockets(httpServer, { processingDelayMs: 50 });

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const url = `http://127.0.0.1:${port}`;

  const client = createClient(url, {
    transports: ['websocket'],
    forceNew: true,
  });

  const receivedStates = [];
  const receivedChunks = [];

  try {
    await new Promise((resolve, reject) => {
      client.on('connect', resolve);
      client.on('connect_error', reject);
    });

    const ttsDone = new Promise((resolve, reject) => {
      client.on('state_update', (payload) => {
        receivedStates.push(payload.state);
      });
      client.on('tts_audio_chunk', (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        assert.ok(buf.byteLength > 0);
        assert.ok(buf.byteLength <= MAX_TTS_FRAME_BYTES);
        receivedChunks.push(buf);
      });
      client.on('tts_end', (payload) => {
        resolve(payload);
      });
      client.on('error', (err) => reject(new Error(err.message)));
    });

    client.emit('session_init', { languageCode: 'hi' });
    client.emit('audio_chunk', Uint8Array.from([1, 2, 3, 4]).buffer);
    client.emit('audio_chunk', Uint8Array.from([5, 6, 7, 8]).buffer);
    client.emit('audio_end', {});

    const endPayload = await ttsDone;
    const expectedWav = await fs.readFile(DEFAULT_TEST_AUDIO_PATH);
    const reassembled = Buffer.concat(receivedChunks);

    assert.deepEqual(receivedStates, ['PROCESSING', 'SPEAKING']);
    assert.equal(endPayload.totalChunks, receivedChunks.length);
    assert.equal(reassembled.byteLength, expectedWav.byteLength);
    assert.deepEqual(reassembled, expectedWav);
    assert.equal(reassembled.subarray(0, 4).toString('ascii'), 'RIFF');
  } finally {
    client.disconnect();
    await new Promise((resolve) => io.close(resolve));
  }
});
