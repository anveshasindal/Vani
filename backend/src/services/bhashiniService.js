import { env, isPlaceholderOrEmpty } from '../config/env.js';
import { SUPPORTED_LANGUAGES } from '../constants/languages.js';
import { convertTo16kMonoWav, isValidWavBuffer } from '../utils/audioConverter.js';

function createServiceError(code, message, cause) {
  const err = new Error(message);
  err.code = code;
  if (cause) {
    err.cause = cause;
  }
  return err;
}

function detectAudioFormat(buffer) {
  return isValidWavBuffer(buffer) ? 'wav' : 'mp3';
}

async function fetchJsonWithTimeout(fetchFn, url, requestInit, timeoutMs, fallbackCode) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));

  try {
    const response = await fetchFn(url, {
      ...requestInit,
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    return { response, parsed, rawText };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw createServiceError(
        'UPSTREAM_TIMEOUT',
        `Bhashini request timed out after ${timeoutMs}ms`,
        err
      );
    }
    throw createServiceError(fallbackCode, `Bhashini network error: ${err.message}`, err);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Creates a Bhashini service instance implementing the two-step ULCA/Dhruva
 * pipeline config + compute flow with 16kHz mono WAV ASR normalization.
 *
 * @param {object} [deps]
 * @param {typeof fetch} [deps.fetchFn]
 * @param {typeof convertTo16kMonoWav} [deps.audioConverter]
 * @param {object} [deps.config]
 */
export function createBhashiniService(deps = {}) {
  const fetchFn = deps.fetchFn || globalThis.fetch;
  const audioConverter = deps.audioConverter || convertTo16kMonoWav;
  const config = {
    apiKey: deps.config?.apiKey ?? env.BHASHINI_API_KEY,
    userId: deps.config?.userId ?? env.BHASHINI_USER_ID,
    endpoint: (deps.config?.endpoint ?? env.BHASHINI_ENDPOINT).replace(/\/+$/, ''),
    pipelineId: deps.config?.pipelineId ?? env.BHASHINI_PIPELINE_ID,
    timeoutMs: deps.config?.timeoutMs ?? env.UPSTREAM_TIMEOUT_MS,
  };

  const pipelineCache = new Map();

  function assertCredentials(failureCode) {
    if (isPlaceholderOrEmpty(config.userId) || isPlaceholderOrEmpty(config.apiKey)) {
      throw createServiceError(
        failureCode,
        'Bhashini credentials (BHASHINI_USER_ID / BHASHINI_API_KEY) are not configured in backend/.env'
      );
    }
  }

  async function getPipelineConfig(cacheKey, pipelineTasks, deadline, failureCode, forceRefresh = false) {
    if (!forceRefresh && pipelineCache.has(cacheKey)) {
      return pipelineCache.get(cacheKey);
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw createServiceError('UPSTREAM_TIMEOUT', 'Bhashini pipeline config timed out');
    }

    const configUrl = `${config.endpoint}/model/getModelsPipeline`;
    const { response, parsed, rawText } = await fetchJsonWithTimeout(
      fetchFn,
      configUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          userID: config.userId,
          ulcaApiKey: config.apiKey,
        },
        body: JSON.stringify({
          pipelineTasks,
          pipelineRequestConfig: {
            pipelineId: config.pipelineId,
          },
        }),
      },
      remainingMs,
      failureCode
    );

    if (!response.ok) {
      throw createServiceError(
        failureCode,
        `Bhashini pipeline config failed (${response.status}): ${rawText || response.statusText}`
      );
    }

    const callbackUrl = parsed?.pipelineInferenceAPIEndPoint?.callbackUrl;
    const authName = parsed?.pipelineInferenceAPIEndPoint?.inferenceApiKey?.name || 'Authorization';
    const authValue = parsed?.pipelineInferenceAPIEndPoint?.inferenceApiKey?.value;

    if (!callbackUrl || !authValue) {
      throw createServiceError(
        failureCode,
        'Bhashini pipeline config response missing callbackUrl or inferenceApiKey'
      );
    }

    const serviceIds = {};
    for (const item of parsed?.pipelineResponseConfig || []) {
      const taskType = item?.taskType;
      const serviceId = item?.config?.[0]?.serviceId;
      if (taskType && serviceId) {
        serviceIds[taskType] = serviceId;
      }
    }

    const resolved = { callbackUrl, authName, authValue, serviceIds };
    pipelineCache.set(cacheKey, resolved);
    return resolved;
  }

  async function runComputeWithConfig({
    cacheKey,
    configTasks,
    buildComputePayload,
    deadline,
    failureCode,
  }) {
    let resolvedConfig = await getPipelineConfig(cacheKey, configTasks, deadline, failureCode, false);

    for (let attempt = 0; attempt < 2; attempt++) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        throw createServiceError('UPSTREAM_TIMEOUT', 'Bhashini pipeline compute timed out');
      }

      const payload = buildComputePayload(resolvedConfig);
      const { response, parsed, rawText } = await fetchJsonWithTimeout(
        fetchFn,
        resolvedConfig.callbackUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            [resolvedConfig.authName]: resolvedConfig.authValue,
          },
          body: JSON.stringify(payload),
        },
        remainingMs,
        failureCode
      );

      if ((response.status === 401 || response.status === 403) && attempt === 0) {
        pipelineCache.delete(cacheKey);
        resolvedConfig = await getPipelineConfig(cacheKey, configTasks, deadline, failureCode, true);
        continue;
      }

      if (!response.ok) {
        throw createServiceError(
          failureCode,
          `Bhashini compute failed (${response.status}): ${rawText || response.statusText}`
        );
      }

      if (!Array.isArray(parsed?.pipelineResponse)) {
        throw createServiceError(failureCode, 'Bhashini compute response missing pipelineResponse');
      }

      return parsed.pipelineResponse;
    }

    throw createServiceError(failureCode, 'Bhashini compute failed after config refresh');
  }

  /**
   * Converts browser audio to 16kHz mono WAV and runs Bhashini ASR + NMT (sourceLanguage -> en).
   * @param {Buffer} audioBuffer
   * @param {string} sourceLanguage
   * @param {object} [options]
   * @returns {Promise<{ transcript: string, englishTranslation: string, sourceLanguage: string }>}
   */
  async function asrTranslate(audioBuffer, sourceLanguage = 'hi', options = {}) {
    assertCredentials('ASR_FAILED');

    const lang = SUPPORTED_LANGUAGES.includes(sourceLanguage) ? sourceLanguage : 'hi';
    const timeoutMs = options.timeoutMs ?? config.timeoutMs;
    const deadline = Date.now() + timeoutMs;

    const wavBuffer = await audioConverter(audioBuffer, {
      timeoutMs: Math.max(1, deadline - Date.now()),
    });

    const configTasks = [
      { taskType: 'asr', config: { language: { sourceLanguage: lang } } },
      { taskType: 'translation', config: { language: { sourceLanguage: lang, targetLanguage: 'en' } } },
    ];

    const pipelineResponse = await runComputeWithConfig({
      cacheKey: `asr:${lang}:en`,
      configTasks,
      deadline,
      failureCode: 'ASR_FAILED',
      buildComputePayload: (resolved) => ({
        pipelineTasks: [
          {
            taskType: 'asr',
            config: {
              language: { sourceLanguage: lang },
              ...(resolved.serviceIds.asr ? { serviceId: resolved.serviceIds.asr } : {}),
              audioFormat: 'wav',
              samplingRate: 16000,
            },
          },
          {
            taskType: 'translation',
            config: {
              language: { sourceLanguage: lang, targetLanguage: 'en' },
              ...(resolved.serviceIds.translation
                ? { serviceId: resolved.serviceIds.translation }
                : {}),
            },
          },
        ],
        inputData: {
          audio: [{ audioContent: wavBuffer.toString('base64') }],
        },
      }),
    });

    const asrTask = pipelineResponse.find((t) => t?.taskType === 'asr');
    const translationTask = pipelineResponse.find((t) => t?.taskType === 'translation');

    const transcript = (asrTask?.output?.[0]?.source || '').trim();
    const englishTranslation = (translationTask?.output?.[0]?.target || '').trim();

    if (!transcript || !englishTranslation) {
      throw createServiceError(
        'ASR_FAILED',
        'Bhashini ASR/Translation returned empty transcript or English translation'
      );
    }

    return {
      transcript,
      englishTranslation,
      sourceLanguage: lang,
    };
  }

  /**
   * Translates English text to targetLanguage and synthesizes speech via Bhashini NMT + TTS.
   * @param {string} englishText
   * @param {string} targetLanguage
   * @param {object} [options]
   * @returns {Promise<{ translatedText: string, audioContentBase64: string, audioBuffer: Buffer, audioFormat: 'wav'|'mp3' }>}
   */
  async function ttsTranslate(englishText, targetLanguage = 'hi', options = {}) {
    assertCredentials('TTS_FAILED');

    if (typeof englishText !== 'string' || !englishText.trim()) {
      throw createServiceError('TTS_FAILED', 'Cannot synthesize empty reply text');
    }

    const lang = SUPPORTED_LANGUAGES.includes(targetLanguage) ? targetLanguage : 'hi';
    const timeoutMs = options.timeoutMs ?? config.timeoutMs;
    const deadline = Date.now() + timeoutMs;

    const configTasks = [
      { taskType: 'translation', config: { language: { sourceLanguage: 'en', targetLanguage: lang } } },
      { taskType: 'tts', config: { language: { sourceLanguage: lang } } },
    ];

    const pipelineResponse = await runComputeWithConfig({
      cacheKey: `tts:en:${lang}`,
      configTasks,
      deadline,
      failureCode: 'TTS_FAILED',
      buildComputePayload: (resolved) => ({
        pipelineTasks: [
          {
            taskType: 'translation',
            config: {
              language: { sourceLanguage: 'en', targetLanguage: lang },
              ...(resolved.serviceIds.translation
                ? { serviceId: resolved.serviceIds.translation }
                : {}),
            },
          },
          {
            taskType: 'tts',
            config: {
              language: { sourceLanguage: lang },
              ...(resolved.serviceIds.tts ? { serviceId: resolved.serviceIds.tts } : {}),
              gender: 'female',
              samplingRate: 22050,
            },
          },
        ],
        inputData: {
          input: [{ source: englishText.trim() }],
        },
      }),
    });

    const translationTask = pipelineResponse.find((t) => t?.taskType === 'translation');
    const ttsTask = pipelineResponse.find((t) => t?.taskType === 'tts');

    const translatedText = (translationTask?.output?.[0]?.target || '').trim() || englishText.trim();
    const audioContentBase64 = (ttsTask?.audio?.[0]?.audioContent || '').trim();

    if (!audioContentBase64) {
      throw createServiceError('TTS_FAILED', 'Bhashini TTS returned empty audioContent');
    }

    const audioBuffer = Buffer.from(audioContentBase64, 'base64');
    if (audioBuffer.byteLength === 0) {
      throw createServiceError('TTS_FAILED', 'Bhashini TTS decoded to an empty audio buffer');
    }

    return {
      translatedText,
      audioContentBase64,
      audioBuffer,
      audioFormat: detectAudioFormat(audioBuffer),
    };
  }

  return Object.freeze({
    asrTranslate,
    ttsTranslate,
    clearCache: () => pipelineCache.clear(),
  });
}

const defaultBhashiniService = createBhashiniService();

export const asrTranslate = defaultBhashiniService.asrTranslate;
export const ttsTranslate = defaultBhashiniService.ttsTranslate;
