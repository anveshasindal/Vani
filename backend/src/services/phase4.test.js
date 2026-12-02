import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertTo16kMonoWav, isValidWavBuffer } from '../utils/audioConverter.js';
import { createBhashiniService } from './bhashiniService.js';
import {
  GROQ_WHISPER_MODEL,
  createGroqService,
  validateIntentPayload,
} from './groqService.js';
import {
  DEFAULT_CLARIFICATION_PROMPT,
  buildClarificationReply,
  buildReply,
} from './responseComposer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEST_WAV_PATH = path.resolve(__dirname, '../../assets/test-response.wav');

test('convertTo16kMonoWav converts audio buffer into 16kHz mono PCM16 WAV', async () => {
  const inputWav = await fs.readFile(TEST_WAV_PATH);
  const converted = await convertTo16kMonoWav(inputWav);

  assert.equal(isValidWavBuffer(converted), true);
  assert.equal(converted.readUInt16LE(22), 1);
  assert.equal(converted.readUInt32LE(24), 16000);
  assert.equal(converted.readUInt16LE(34), 16);
});

test('convertTo16kMonoWav rejects empty buffer with ASR_FAILED', async () => {
  await assert.rejects(
    () => convertTo16kMonoWav(Buffer.alloc(0)),
    (err) => err.code === 'ASR_FAILED'
  );
});

test('groqService transcribes and translates audio via whisper-large-v3 using 16kHz mono WAV', async () => {
  let capturedUrl;
  let capturedForm;
  const fakeWav = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'ascii');

  const fetchFn = async (url, init) => {
    capturedUrl = url;
    capturedForm = init.body;
    assert.equal(init.headers.Authorization, 'Bearer gsk_test_123');
    return new Response(
      JSON.stringify({ text: 'I need to make a ration card' }),
      { status: 200 }
    );
  };

  const groq = createGroqService({
    fetchFn,
    audioConverter: async () => fakeWav,
    config: {
      apiKey: 'gsk_test_123',
      model: 'openai/gpt-oss-120b',
      timeoutMs: 8000,
    },
  });

  const result = await groq.transcribeAndTranslateAudio(Buffer.from([1, 2, 3]), 'hi');
  assert.equal(capturedUrl, 'https://api.groq.com/openai/v1/audio/translations');
  assert.equal(capturedForm.get('model'), GROQ_WHISPER_MODEL);
  assert.equal(capturedForm.get('response_format'), 'json');
  assert.deepEqual(result, {
    transcript: 'I need to make a ration card',
    englishTranslation: 'I need to make a ration card',
    sourceLanguage: 'hi',
  });
});

test('groqService calls openai/gpt-oss-120b and validates structured JSON intent', async () => {
  let capturedBody;
  const fetchFn = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                schemeId: 'SCHEME_RATION_CARD_001',
                confidence: 0.92,
                extractedEntities: { state: 'Bihar', urgency: 'normal' },
                missingInfo: [],
              }),
            },
          },
        ],
      }),
      { status: 200 }
    );
  };

  const groq = createGroqService({
    fetchFn,
    config: {
      apiKey: 'gsk_test_123',
      model: 'openai/gpt-oss-120b',
      timeoutMs: 8000,
    },
  });

  const intent = await groq.extractIntent('I need to make a ration card in Bihar');
  assert.equal(capturedBody.model, 'openai/gpt-oss-120b');
  assert.equal(capturedBody.temperature, 0);
  assert.deepEqual(capturedBody.response_format, { type: 'json_object' });
  assert.deepEqual(intent, {
    schemeId: 'SCHEME_RATION_CARD_001',
    confidence: 0.92,
    extractedEntities: { state: 'Bihar', urgency: 'normal' },
    missingInfo: [],
  });
});

test('groqService translates English reply to target Indian language via openai/gpt-oss-120b', async () => {
  let capturedBody;
  const fetchFn = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                translatedText: 'राशन कार्ड के लिए आपको आधार कार्ड चाहिए।',
              }),
            },
          },
        ],
      }),
      { status: 200 }
    );
  };

  const groq = createGroqService({
    fetchFn,
    config: {
      apiKey: 'gsk_test_123',
      model: 'openai/gpt-oss-120b',
      timeoutMs: 8000,
    },
  });

  const translated = await groq.translateReply('For Ration Card, you need: Aadhaar card.', 'hi');
  assert.equal(capturedBody.model, 'openai/gpt-oss-120b');
  assert.equal(capturedBody.temperature, 0);
  assert.deepEqual(capturedBody.response_format, { type: 'json_object' });
  assert.deepEqual(translated, {
    translatedText: 'राशन कार्ड के लिए आपको आधार कार्ड चाहिए।',
    languageCode: 'hi',
  });
});

test('groqService throws INTENT_PARSE_ERROR on malformed JSON or invalid schemeId', async () => {
  const malformedFetch = async () =>
    new Response(
      JSON.stringify({ choices: [{ message: { content: 'not valid json {' } }] }),
      { status: 200 }
    );

  const groq = createGroqService({
    fetchFn: malformedFetch,
    config: { apiKey: 'gsk_test_123', model: 'openai/gpt-oss-120b' },
  });

  await assert.rejects(
    () => groq.extractIntent('help me'),
    (err) => err.name === 'INTENT_PARSE_ERROR' && err.code === 'INTENT_LOW_CONFIDENCE'
  );

  assert.throws(
    () =>
      validateIntentPayload({
        schemeId: 'SCHEME_DOES_NOT_EXIST',
        confidence: 0.9,
      }),
    (err) => err.name === 'INTENT_PARSE_ERROR'
  );
});

test('groqService aborts with UPSTREAM_TIMEOUT when Groq exceeds timeoutMs', async () => {
  const fetchFn = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
      });
    });

  const groq = createGroqService({
    fetchFn,
    config: { apiKey: 'gsk_test_123', model: 'openai/gpt-oss-120b', timeoutMs: 25 },
  });

  await assert.rejects(
    () => groq.extractIntent('I need a ration card'),
    (err) => err.code === 'UPSTREAM_TIMEOUT'
  );
});

test('responseComposer builds deterministic scheme replies and clarification prompts', () => {
  const reply = buildReply(
    {
      name: 'Ration Card (National Food Security Act)',
      requiredDocuments: [
        { displayName: 'Aadhaar card' },
        { displayName: 'Proof of residence' },
      ],
      applicationProcessSummary: 'Visit your nearest Common Service Centre.',
    },
    { state: null, urgency: 'normal' }
  );

  assert.equal(
    reply,
    'For Ration Card (National Food Security Act), you need: Aadhaar card, Proof of residence. Visit your nearest Common Service Centre.'
  );
  assert.equal(buildClarificationReply(), DEFAULT_CLARIFICATION_PROMPT);
});

test('bhashiniService remains compatible with two-step config + compute flow', async () => {
  const fakeWav = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'ascii');
  const service = createBhashiniService({
    fetchFn: async (url) => {
      if (url.endsWith('/model/getModelsPipeline')) {
        return new Response(
          JSON.stringify({
            pipelineInferenceAPIEndPoint: {
              callbackUrl: 'https://dhruva.example.test/services/inference/pipeline',
              inferenceApiKey: { name: 'Authorization', value: 'dhruva-token-1' },
            },
            pipelineResponseConfig: [
              { taskType: 'asr', config: [{ serviceId: 'asr-svc-hi' }] },
              { taskType: 'translation', config: [{ serviceId: 'nmt-svc-hi-en' }] },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          pipelineResponse: [
            { taskType: 'asr', output: [{ source: 'मुझे राशन कार्ड बनवाना है' }] },
            { taskType: 'translation', output: [{ target: 'I need to make a ration card' }] },
          ],
        }),
        { status: 200 }
      );
    },
    audioConverter: async () => fakeWav,
    config: {
      userId: 'user-123',
      apiKey: 'ulca-key-123',
      endpoint: 'https://ulca.example.test/ulca/apis/v0',
      pipelineId: 'pipe-1',
      timeoutMs: 8000,
    },
  });

  const res = await service.asrTranslate(Buffer.from([1, 2, 3]), 'hi');
  assert.equal(res.englishTranslation, 'I need to make a ration card');
});
