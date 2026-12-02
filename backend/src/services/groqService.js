import { env, isPlaceholderOrEmpty } from '../config/env.js';
import { GROQ_SYSTEM_PROMPT, VALID_SCHEME_IDS } from '../constants/groqPrompt.js';
import { SUPPORTED_LANGUAGES } from '../constants/languages.js';
import { convertTo16kMonoWav } from '../utils/audioConverter.js';

export const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const GROQ_AUDIO_TRANSLATIONS_URL = 'https://api.groq.com/openai/v1/audio/translations';
export const GROQ_WHISPER_MODEL = 'whisper-large-v3';

const LANGUAGE_NAMES = Object.freeze({
  hi: 'Hindi',
  bn: 'Bengali',
  ta: 'Tamil',
  te: 'Telugu',
  mr: 'Marathi',
  gu: 'Gujarati',
  kn: 'Kannada',
  or: 'Odia',
  pa: 'Punjabi',
  as: 'Assamese',
});

function createServiceError(code, message, cause) {
  const err = new Error(message);
  err.code = code;
  if (cause) {
    err.cause = cause;
  }
  return err;
}

function createIntentParseError(message, cause) {
  const err = createServiceError('INTENT_LOW_CONFIDENCE', message, cause);
  err.name = 'INTENT_PARSE_ERROR';
  return err;
}

function createTimeoutError(timeoutMs, cause) {
  return createServiceError('UPSTREAM_TIMEOUT', `Groq request timed out after ${timeoutMs}ms`, cause);
}

function stripCodeFences(text) {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

/**
 * Validates and normalizes the raw JSON object returned by Groq.
 * Throws INTENT_PARSE_ERROR if required structure or types are invalid.
 * @param {unknown} raw
 * @returns {{ schemeId: string, confidence: number, extractedEntities: { state: string|null, urgency: 'normal'|'urgent' }, missingInfo: string[] }}
 */
export function validateIntentPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw createIntentParseError('Groq intent response must be a JSON object');
  }

  const { schemeId, confidence, extractedEntities, missingInfo } = raw;

  if (typeof schemeId !== 'string' || !VALID_SCHEME_IDS.includes(schemeId)) {
    throw createIntentParseError(`Invalid schemeId returned by Groq: ${String(schemeId)}`);
  }

  if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw createIntentParseError(`Invalid confidence score returned by Groq: ${String(confidence)}`);
  }

  const state =
    extractedEntities &&
    typeof extractedEntities.state === 'string' &&
    extractedEntities.state.trim().length > 0
      ? extractedEntities.state.trim()
      : null;

  const urgency =
    extractedEntities && extractedEntities.urgency === 'urgent' ? 'urgent' : 'normal';

  const normalizedMissingInfo = Array.isArray(missingInfo)
    ? missingInfo.filter((item) => typeof item === 'string' && item.trim().length > 0)
    : [];

  return {
    schemeId,
    confidence,
    extractedEntities: {
      state,
      urgency,
    },
    missingInfo: normalizedMissingInfo,
  };
}

/**
 * Creates a Groq-only AI service covering:
 * 1) Whisper audio transcription + English translation (whisper-large-v3)
 * 2) Scheme intent extraction (openai/gpt-oss-120b)
 * 3) Final reply translation into the citizen's selected language (openai/gpt-oss-120b)
 *
 * @param {object} [deps]
 * @param {typeof fetch} [deps.fetchFn]
 * @param {typeof convertTo16kMonoWav} [deps.audioConverter]
 * @param {object} [deps.config]
 */
export function createGroqService(deps = {}) {
  const fetchFn = deps.fetchFn || globalThis.fetch;
  const audioConverter = deps.audioConverter || convertTo16kMonoWav;
  const config = {
    apiKey: deps.config?.apiKey ?? env.GROQ_API_KEY,
    model: deps.config?.model ?? env.GROQ_MODEL,
    whisperModel: deps.config?.whisperModel ?? GROQ_WHISPER_MODEL,
    timeoutMs: deps.config?.timeoutMs ?? env.UPSTREAM_TIMEOUT_MS,
    chatEndpoint: deps.config?.chatEndpoint ?? deps.config?.endpoint ?? GROQ_CHAT_COMPLETIONS_URL,
    audioEndpoint: deps.config?.audioEndpoint ?? GROQ_AUDIO_TRANSLATIONS_URL,
  };

  /**
   * Converts browser audio to 16kHz mono WAV and translates speech to English via Groq whisper-large-v3.
   * @param {Buffer} audioBuffer
   * @param {string} [sourceLanguage='hi']
   * @param {object} [options]
   * @returns {Promise<{ transcript: string, englishTranslation: string, sourceLanguage: string }>}
   */
  async function transcribeAndTranslateAudio(audioBuffer, sourceLanguage = 'hi', options = {}) {
    if (isPlaceholderOrEmpty(config.apiKey)) {
      throw createServiceError('ASR_FAILED', 'GROQ_API_KEY is not configured in backend/.env');
    }

    const lang = SUPPORTED_LANGUAGES.includes(sourceLanguage) ? sourceLanguage : 'hi';
    const timeoutMs = options.timeoutMs ?? config.timeoutMs;
    const deadline = Date.now() + timeoutMs;

    const wavBuffer = await audioConverter(audioBuffer, {
      timeoutMs: Math.max(1, deadline - Date.now()),
    });

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw createTimeoutError(timeoutMs);
    }

    const formData = new FormData();
    formData.append('file', new Blob([wavBuffer], { type: 'audio/wav' }), 'utterance.wav');
    formData.append('model', config.whisperModel);
    formData.append('response_format', 'json');
    formData.append('temperature', '0');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1, remainingMs));

    try {
      const response = await fetchFn(config.audioEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: formData,
        signal: controller.signal,
      });

      const rawBody = await response.text();
      if (!response.ok) {
        throw createServiceError(
          'ASR_FAILED',
          `Groq Whisper API error (${response.status}): ${rawBody || response.statusText}`
        );
      }

      let parsed;
      try {
        parsed = JSON.parse(rawBody);
      } catch (err) {
        throw createServiceError('ASR_FAILED', 'Failed to parse Groq Whisper response JSON', err);
      }

      const englishTranslation = typeof parsed?.text === 'string' ? parsed.text.trim() : '';
      if (!englishTranslation) {
        throw createServiceError('ASR_FAILED', 'Groq Whisper returned an empty transcription');
      }

      return {
        transcript: englishTranslation,
        englishTranslation,
        sourceLanguage: lang,
      };
    } catch (err) {
      if (err.name === 'AbortError') {
        throw createTimeoutError(timeoutMs, err);
      }
      if (err.code === 'ASR_FAILED' || err.code === 'UPSTREAM_TIMEOUT') {
        throw err;
      }
      throw createServiceError('ASR_FAILED', `Groq Whisper request failed: ${err.message}`, err);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Classifies an English user utterance into a canonical schemeId and confidence score.
   * @param {string} englishText
   * @param {object} [options]
   */
  async function extractIntent(englishText, options = {}) {
    if (isPlaceholderOrEmpty(config.apiKey)) {
      throw createIntentParseError('GROQ_API_KEY is not configured in backend/.env');
    }

    if (typeof englishText !== 'string' || !englishText.trim()) {
      throw createIntentParseError('Cannot extract intent from empty text');
    }

    const timeoutMs = options.timeoutMs ?? config.timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));

    try {
      const response = await fetchFn(config.chatEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: GROQ_SYSTEM_PROMPT },
            { role: 'user', content: englishText.trim() },
          ],
        }),
        signal: controller.signal,
      });

      const rawBody = await response.text();
      if (!response.ok) {
        throw createIntentParseError(
          `Groq API error (${response.status}): ${rawBody || response.statusText}`
        );
      }

      let completion;
      try {
        completion = JSON.parse(rawBody);
      } catch (err) {
        throw createIntentParseError('Failed to parse Groq HTTP response JSON', err);
      }

      const content = completion?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw createIntentParseError('Groq completion missing message content');
      }

      let parsedIntent;
      try {
        parsedIntent = JSON.parse(stripCodeFences(content));
      } catch (err) {
        throw createIntentParseError('Groq message content is not valid JSON', err);
      }

      return validateIntentPayload(parsedIntent);
    } catch (err) {
      if (err.name === 'AbortError') {
        throw createTimeoutError(timeoutMs, err);
      }
      if (err.name === 'INTENT_PARSE_ERROR' || err.code === 'UPSTREAM_TIMEOUT') {
        throw err;
      }
      throw createIntentParseError(`Groq request failed: ${err.message}`, err);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Translates the final English reply into the user's selected Indian language using openai/gpt-oss-120b.
   * @param {string} englishText
   * @param {string} [targetLanguage='hi']
   * @param {object} [options]
   * @returns {Promise<{ translatedText: string, languageCode: string }>}
   */
  async function translateReply(englishText, targetLanguage = 'hi', options = {}) {
    if (isPlaceholderOrEmpty(config.apiKey)) {
      throw createServiceError('TTS_FAILED', 'GROQ_API_KEY is not configured in backend/.env');
    }

    if (typeof englishText !== 'string' || !englishText.trim()) {
      throw createServiceError('TTS_FAILED', 'Cannot translate empty reply text');
    }

    const lang = SUPPORTED_LANGUAGES.includes(targetLanguage) ? targetLanguage : 'hi';
    const languageName = LANGUAGE_NAMES[lang] || 'Hindi';
    const timeoutMs = options.timeoutMs ?? config.timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));

    const translationPrompt =
      `You are a translator for Vani, a voice assistant for rural Indian citizens. ` +
      `Translate the user's English message into natural, clear spoken ${languageName} (${lang}). ` +
      `Respond ONLY with a valid JSON object: {"translatedText":"<translation>"} and nothing else.`;

    try {
      const response = await fetchFn(config.chatEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: translationPrompt },
            { role: 'user', content: englishText.trim() },
          ],
        }),
        signal: controller.signal,
      });

      const rawBody = await response.text();
      if (!response.ok) {
        throw createServiceError(
          'TTS_FAILED',
          `Groq translation error (${response.status}): ${rawBody || response.statusText}`
        );
      }

      const completion = JSON.parse(rawBody);
      const content = completion?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw createServiceError('TTS_FAILED', 'Groq translation returned empty content');
      }

      const parsed = JSON.parse(stripCodeFences(content));
      const translatedText =
        typeof parsed?.translatedText === 'string' ? parsed.translatedText.trim() : '';

      if (!translatedText) {
        throw createServiceError('TTS_FAILED', 'Groq translation JSON missing translatedText');
      }

      return {
        translatedText,
        languageCode: lang,
      };
    } catch (err) {
      if (err.name === 'AbortError') {
        throw createTimeoutError(timeoutMs, err);
      }
      if (err.code === 'TTS_FAILED' || err.code === 'UPSTREAM_TIMEOUT') {
        throw err;
      }
      throw createServiceError('TTS_FAILED', `Groq translation failed: ${err.message}`, err);
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    transcribeAndTranslateAudio,
    extractIntent,
    translateReply,
  });
}

const defaultGroqService = createGroqService();

export const transcribeAndTranslateAudio = defaultGroqService.transcribeAndTranslateAudio;
export const extractIntent = defaultGroqService.extractIntent;
export const translateReply = defaultGroqService.translateReply;
