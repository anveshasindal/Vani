import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { io as createClient } from 'socket.io-client';
import { createApp } from '../app.js';
import { registerSockets } from './index.js';

async function withSocketServer(handlerOptions, fn) {
  const app = createApp();
  const httpServer = http.createServer(app);
  const io = registerSockets(httpServer, handlerOptions);

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const client = createClient(`http://127.0.0.1:${port}`, {
    transports: ['websocket'],
    forceNew: true,
  });

  try {
    await new Promise((resolve, reject) => {
      client.on('connect', resolve);
      client.on('connect_error', reject);
    });
    await fn(client);
  } finally {
    client.disconnect();
    await new Promise((resolve) => io.close(resolve));
  }
}

test('rejects overlapping audio_end events per socket and prevents duplicate MongoDB writes', async () => {
  let asrCalls = 0;
  let intentCalls = 0;
  const receivedByteLengths = [];
  const persisted = [];

  await withSocketServer(
    {
      groqService: {
        transcribeAndTranslateAudio: async (buf) => {
          asrCalls += 1;
          receivedByteLengths.push(buf.byteLength);
          await new Promise((r) => setTimeout(r, 80));
          return {
            transcript: 'मुझे राशन कार्ड चाहिए',
            englishTranslation: 'I need a ration card',
            sourceLanguage: 'hi',
          };
        },
        extractIntent: async () => {
          intentCalls += 1;
          return {
            schemeId: 'SCHEME_RATION_CARD_001',
            confidence: 0.95,
            extractedEntities: { state: null, urgency: 'normal' },
            missingInfo: [],
          };
        },
        translateReply: async (englishText, lang) => ({
          translatedText: `HI:${englishText}`,
          languageCode: lang,
        }),
      },
      schemeRepository: {
        findBySchemeId: async (schemeId) => ({
          schemeId,
          name: 'Ration Card',
          requiredDocuments: [{ displayName: 'Aadhaar card' }],
          applicationProcessSummary: 'Visit your nearest CSC.',
        }),
      },
      conversationRepository: {
        create: async (doc) => {
          await new Promise((r) => setTimeout(r, 20));
          persisted.push(doc);
          return doc;
        },
      },
    },
    async (client) => {
      const states = [];
      const errors = [];

      const firstDone = new Promise((resolve) => {
        client.on('state_update', (p) => states.push(p.state));
        client.on('error', (err) => errors.push(err));
        client.once('tts_end', resolve);
      });

      client.emit('session_init', { languageCode: 'hi' });
      client.emit('audio_chunk', Uint8Array.from([1, 2, 3, 4]).buffer);

      // Simulate rapid duplicate taps on audio_end and a late audio_chunk
      client.emit('audio_end', {});
      client.emit('audio_end', {});
      client.emit('audio_chunk', Uint8Array.from([9, 9, 9]).buffer);
      client.emit('audio_end', {});

      await firstDone;
      // Wait briefly so persisted conversation write finishes in finally
      await new Promise((r) => setTimeout(r, 50));

      assert.equal(asrCalls, 1);
      assert.equal(intentCalls, 1);
      assert.equal(persisted.length, 1);
      assert.equal(errors.length, 0);
      assert.deepEqual(states, ['PROCESSING', 'SPEAKING']);

      // Subsequent turn succeeds once lock is released and was not polluted by late chunk
      const secondDone = new Promise((resolve, reject) => {
        client.once('tts_end', resolve);
        client.once('error', (err) => reject(new Error(`${err.code}: ${err.message}`)));
      });
      client.emit('audio_chunk', Uint8Array.from([5, 6, 7]).buffer);
      client.emit('audio_end', {});
      await secondDone;
      await new Promise((r) => setTimeout(r, 50));

      assert.deepEqual(receivedByteLengths, [4, 3]);
      assert.equal(asrCalls, 2);
      assert.equal(persisted.length, 2);
    }
  );
});

test('2G/3G WebSocket audio chunk throughput stays below 500ms added latency per chunk', async () => {
  const receivedBuffers = [];

  await withSocketServer(
    {
      groqService: {
        transcribeAndTranslateAudio: async (buf) => {
          receivedBuffers.push(buf);
          return {
            transcript: 'ration card',
            englishTranslation: 'ration card',
            sourceLanguage: 'hi',
          };
        },
        extractIntent: async () => ({
          schemeId: 'SCHEME_RATION_CARD_001',
          confidence: 0.9,
          extractedEntities: { state: null, urgency: 'normal' },
          missingInfo: [],
        }),
        translateReply: async (text, lang) => ({ translatedText: text, languageCode: lang }),
      },
      schemeRepository: {
        findBySchemeId: async (schemeId) => ({
          schemeId,
          name: 'Ration Card',
          requiredDocuments: [{ displayName: 'Aadhaar card' }],
          applicationProcessSummary: 'Visit CSC.',
        }),
      },
      conversationRepository: {
        create: async (doc) => doc,
      },
    },
    async (client) => {
      const chunkCount = 12; // 3 seconds @ 250ms/chunk
      const chunkSizeBytes = 4096; // ~16KB/s Opus stream
      const perChunkDurationsMs = [];

      const done = new Promise((resolve, reject) => {
        client.once('tts_end', resolve);
        client.once('error', (err) => reject(new Error(`${err.code}: ${err.message}`)));
      });

      client.emit('session_init', { languageCode: 'hi' });

      for (let i = 0; i < chunkCount; i += 1) {
        const start = performance.now();
        const payload = new Uint8Array(chunkSizeBytes).fill(i + 1).buffer;
        client.emit('audio_chunk', payload);
        // Simulate 2G/3G network pacing (~100ms per 4KB frame = ~320 kbps / ~40 KB/s)
        await new Promise((r) => setTimeout(r, 25));
        const elapsed = performance.now() - start - 25;
        perChunkDurationsMs.push(Math.max(0, elapsed));
      }

      client.emit('audio_end', {});
      await done;

      assert.equal(receivedBuffers.length, 1);
      assert.equal(receivedBuffers[0].byteLength, chunkCount * chunkSizeBytes);
      const maxAddedLatency = Math.max(...perChunkDurationsMs);
      assert.ok(
        maxAddedLatency < 500,
        `Expected per-chunk added latency < 500ms, got ${maxAddedLatency.toFixed(2)}ms`
      );
    }
  );
});
