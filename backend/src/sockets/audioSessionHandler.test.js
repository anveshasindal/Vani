import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { io as createClient } from 'socket.io-client';
import { createApp } from '../app.js';
import { registerSockets } from './index.js';
import { MAX_TTS_FRAME_BYTES, chunkBuffer } from './audioSessionHandler.js';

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

test('chunkBuffer splits buffers into <= 16KB frames without data loss', () => {
  const input = Buffer.alloc(40 * 1024, 0xab);
  const frames = chunkBuffer(input);
  assert.equal(frames.length, 3);
  assert.equal(frames[0].byteLength, MAX_TTS_FRAME_BYTES);
  assert.equal(frames[1].byteLength, MAX_TTS_FRAME_BYTES);
  assert.equal(frames[2].byteLength, 8 * 1024);
  assert.deepEqual(Buffer.concat(frames), input);
});

test('streams PROCESSING -> SPEAKING -> tts_text -> tts_end and logs resolved conversation', async () => {
  const persisted = [];
  let lookedUpSchemeId = null;

  await withSocketServer(
    {
      groqService: {
        transcribeAndTranslateAudio: async (_buf, lang) => ({
          transcript: 'I need to make a ration card',
          englishTranslation: 'I need to make a ration card',
          sourceLanguage: lang,
        }),
        extractIntent: async () => ({
          schemeId: 'SCHEME_RATION_CARD_001',
          confidence: 0.92,
          extractedEntities: { state: null, urgency: 'normal' },
          missingInfo: [],
        }),
        translateReply: async (englishText, lang) => ({
          translatedText: `HI:${englishText}`,
          languageCode: lang,
        }),
      },
      schemeRepository: {
        findBySchemeId: async (schemeId) => {
          lookedUpSchemeId = schemeId;
          return {
            schemeId,
            name: 'Ration Card',
            requiredDocuments: [{ displayName: 'Aadhaar card' }],
            applicationProcessSummary: 'Visit your nearest CSC.',
          };
        },
      },
      conversationRepository: {
        create: async (doc) => {
          persisted.push(doc);
          return doc;
        },
      },
    },
    async (client) => {
      const receivedStates = [];
      let receivedTtsText = null;

      const ttsDone = new Promise((resolve, reject) => {
        client.on('state_update', (payload) => receivedStates.push(payload.state));
        client.on('tts_text', (payload) => {
          receivedTtsText = payload;
        });
        client.on('tts_end', resolve);
        client.on('error', (err) => reject(new Error(`${err.code}: ${err.message}`)));
      });

      client.emit('session_init', { languageCode: 'hi' });
      client.emit('audio_chunk', Uint8Array.from([1, 2, 3, 4]).buffer);
      client.emit('audio_end', {});

      const endPayload = await ttsDone;
      assert.equal(lookedUpSchemeId, 'SCHEME_RATION_CARD_001');
      assert.deepEqual(receivedStates, ['PROCESSING', 'SPEAKING']);
      assert.equal(receivedTtsText.languageCode, 'hi');
      assert.match(receivedTtsText.text, /^HI:For Ration Card, you need: Aadhaar card\./);
      assert.equal(endPayload.totalChunks, 0);
      assert.equal(persisted.length, 1);
      assert.equal(persisted[0].resolved, true);
      assert.equal(persisted[0].errorCode, null);
      assert.equal(persisted[0].replyTranslated, receivedTtsText.text);
    }
  );
});

test('low-confidence or UNKNOWN intent skips scheme lookup and emits clarification tts_text with resolved=false', async () => {
  const persisted = [];
  let schemeLookupCalled = false;

  await withSocketServer(
    {
      groqService: {
        transcribeAndTranslateAudio: async () => ({
          transcript: 'I need help',
          englishTranslation: 'I need help',
          sourceLanguage: 'hi',
        }),
        extractIntent: async () => ({
          schemeId: 'UNKNOWN',
          confidence: 0.4,
          extractedEntities: { state: null, urgency: 'normal' },
          missingInfo: ['Need specific topic'],
        }),
        translateReply: async (englishText, lang) => ({
          translatedText: `HI:${englishText}`,
          languageCode: lang,
        }),
      },
      schemeRepository: {
        findBySchemeId: async () => {
          schemeLookupCalled = true;
          return null;
        },
      },
      conversationRepository: {
        create: async (doc) => {
          persisted.push(doc);
          return doc;
        },
      },
    },
    async (client) => {
      let receivedTtsText = null;
      const done = new Promise((resolve, reject) => {
        client.on('tts_text', (payload) => {
          receivedTtsText = payload;
        });
        client.on('tts_end', resolve);
        client.on('error', (err) => reject(new Error(`${err.code}: ${err.message}`)));
      });

      client.emit('session_init', { languageCode: 'hi' });
      client.emit('audio_chunk', Uint8Array.from([1, 2, 3]).buffer);
      client.emit('audio_end', {});

      await done;
      assert.equal(schemeLookupCalled, false);
      assert.equal(persisted.length, 1);
      assert.equal(persisted[0].resolved, false);
      assert.match(persisted[0].replyText, /ration card, pension, housing, or health insurance/i);
      assert.equal(receivedTtsText.text, `HI:${persisted[0].replyText}`);
    }
  );
});

test('emits all PRD error codes: ASR_FAILED, INTENT_LOW_CONFIDENCE, SCHEME_NOT_FOUND, TTS_FAILED, UPSTREAM_TIMEOUT', async () => {
  const cases = [
    {
      name: 'ASR_FAILED',
      options: {
        groqService: {
          transcribeAndTranslateAudio: async () => {
            const err = new Error('Whisper ASR failed');
            err.code = 'ASR_FAILED';
            throw err;
          },
          extractIntent: async () => {},
          translateReply: async () => {},
        },
      },
      expectedCode: 'ASR_FAILED',
    },
    {
      name: 'INTENT_LOW_CONFIDENCE',
      options: {
        groqService: {
          transcribeAndTranslateAudio: async () => ({
            transcript: 'x',
            englishTranslation: 'x',
            sourceLanguage: 'hi',
          }),
          extractIntent: async () => {
            const err = new Error('Bad JSON');
            err.name = 'INTENT_PARSE_ERROR';
            throw err;
          },
          translateReply: async () => {},
        },
      },
      expectedCode: 'INTENT_LOW_CONFIDENCE',
    },
    {
      name: 'SCHEME_NOT_FOUND',
      options: {
        groqService: {
          transcribeAndTranslateAudio: async () => ({
            transcript: 'ration card',
            englishTranslation: 'ration card',
            sourceLanguage: 'hi',
          }),
          extractIntent: async () => ({
            schemeId: 'SCHEME_RATION_CARD_001',
            confidence: 0.9,
            extractedEntities: { state: null, urgency: 'normal' },
            missingInfo: [],
          }),
          translateReply: async () => {},
        },
        schemeRepository: { findBySchemeId: async () => null },
      },
      expectedCode: 'SCHEME_NOT_FOUND',
    },
    {
      name: 'TTS_FAILED',
      options: {
        groqService: {
          transcribeAndTranslateAudio: async () => ({
            transcript: 'ration card',
            englishTranslation: 'ration card',
            sourceLanguage: 'hi',
          }),
          extractIntent: async () => ({
            schemeId: 'SCHEME_RATION_CARD_001',
            confidence: 0.9,
            extractedEntities: { state: null, urgency: 'normal' },
            missingInfo: [],
          }),
          translateReply: async () => {
            const err = new Error('Translation failed');
            err.code = 'TTS_FAILED';
            throw err;
          },
        },
        schemeRepository: {
          findBySchemeId: async (schemeId) => ({
            schemeId,
            name: 'Ration Card',
            requiredDocuments: [{ displayName: 'Aadhaar' }],
            applicationProcessSummary: 'Visit CSC.',
          }),
        },
      },
      expectedCode: 'TTS_FAILED',
    },
    {
      name: 'UPSTREAM_TIMEOUT',
      options: {
        groqService: {
          transcribeAndTranslateAudio: async () => {
            const err = new Error('Timed out');
            err.code = 'UPSTREAM_TIMEOUT';
            throw err;
          },
          extractIntent: async () => {},
          translateReply: async () => {},
        },
      },
      expectedCode: 'UPSTREAM_TIMEOUT',
    },
  ];

  for (const testCase of cases) {
    await withSocketServer(
      {
        ...testCase.options,
        conversationRepository: { create: async (doc) => doc },
      },
      async (client) => {
        const errorPromise = new Promise((resolve) => {
          client.on('error', resolve);
        });
        client.emit('audio_chunk', Uint8Array.from([1, 2, 3]).buffer);
        client.emit('audio_end', {});
        const errPayload = await errorPromise;
        assert.equal(errPayload.code, testCase.expectedCode, `Failed case ${testCase.name}`);
      }
    );
  }
});
