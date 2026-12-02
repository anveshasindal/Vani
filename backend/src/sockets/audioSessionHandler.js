import { env } from '../config/env.js';
import { SUPPORTED_LANGUAGES } from '../constants/languages.js';
import { SESSION_STATES } from '../constants/sessionStates.js';
import { conversationRepository as defaultConversationRepository } from '../repositories/conversationRepository.js';
import { schemeRepository as defaultSchemeRepository } from '../repositories/schemeRepository.js';
import {
  extractIntent as defaultExtractIntent,
  transcribeAndTranslateAudio as defaultTranscribeAndTranslateAudio,
  translateReply as defaultTranslateReply,
} from '../services/groqService.js';
import { responseComposer as defaultResponseComposer } from '../services/responseComposer.js';
import { createAudioBufferAssembler } from '../utils/audioBufferAssembler.js';
import { logger } from '../utils/logger.js';
import { emitStateUpdate } from './sessionStateEmitter.js';

export const MAX_TTS_FRAME_BYTES = 16 * 1024; // 16KB max frame size per PRD Section 4.3

const ALLOWED_ERROR_CODES = new Set([
  'ASR_FAILED',
  'INTENT_LOW_CONFIDENCE',
  'SCHEME_NOT_FOUND',
  'TTS_FAILED',
  'UPSTREAM_TIMEOUT',
]);

/**
 * Splits a Buffer into sequential frames no larger than `maxFrameBytes`.
 * @param {Buffer} buffer
 * @param {number} [maxFrameBytes]
 * @returns {Buffer[]}
 */
export function chunkBuffer(buffer, maxFrameBytes = MAX_TTS_FRAME_BYTES) {
  if (!buffer || buffer.byteLength === 0) {
    return [];
  }
  const chunks = [];
  for (let offset = 0; offset < buffer.byteLength; offset += maxFrameBytes) {
    chunks.push(buffer.subarray(offset, Math.min(offset + maxFrameBytes, buffer.byteLength)));
  }
  return chunks;
}

function resolveErrorCode(err, fallbackCode) {
  if (err?.code && ALLOWED_ERROR_CODES.has(err.code)) {
    return err.code;
  }
  if (err?.name === 'INTENT_PARSE_ERROR') {
    return 'INTENT_LOW_CONFIDENCE';
  }
  return fallbackCode;
}

async function persistConversationSafely(conversationRepo, payload) {
  try {
    await conversationRepo.create(payload);
  } catch (err) {
    logger.warn('Failed to persist conversation audit record', {
      sessionId: payload.sessionId,
      error: err.message,
    });
  }
}

/**
 * Registers Phase 4 WebSocket event handlers on a connected Socket.io socket.
 * Orchestrates Groq-only pipeline:
 *   Whisper (16kHz mono WAV -> English) -> Groq Intent -> MongoDB Scheme Lookup -> Compose -> Groq Translation -> tts_text -> Frontend Web Speech API.
 *
 * @param {import('socket.io').Socket} socket
 * @param {object} [options]
 */
export function registerAudioSessionHandlers(socket, options = {}) {
  const assembler = options.assembler || createAudioBufferAssembler();
  const groq = options.groqService || {
    transcribeAndTranslateAudio: defaultTranscribeAndTranslateAudio,
    extractIntent: defaultExtractIntent,
    translateReply: defaultTranslateReply,
  };
  const schemeRepo = options.schemeRepository || defaultSchemeRepository;
  const conversationRepo = options.conversationRepository || defaultConversationRepository;
  const composer = options.responseComposer || defaultResponseComposer;
  const confidenceThreshold =
    typeof options.confidenceThreshold === 'number'
      ? options.confidenceThreshold
      : env.CONFIDENCE_THRESHOLD;

  let languageCode = 'hi';
  let activeRunId = 0;
  let isProcessing = false;

  socket.on('session_init', (payload) => {
    const requested = payload?.languageCode;
    languageCode = SUPPORTED_LANGUAGES.includes(requested) ? requested : 'hi';
    logger.info('Session initialized', { socketId: socket.id, languageCode });
  });

  socket.on('audio_chunk', (chunk) => {
    if (isProcessing) {
      return;
    }
    assembler.appendChunk(socket.id, chunk);
  });

  socket.on('audio_end', async () => {
    if (isProcessing) {
      logger.warn('Ignoring overlapping audio_end while pipeline is active', {
        socketId: socket.id,
      });
      return;
    }

    isProcessing = true;
    const runId = ++activeRunId;
    try {
      const { buffer, chunkCount, byteLength } = assembler.assemble(socket.id);
      assembler.clear(socket.id);

      logger.info('Audio utterance received', {
        socketId: socket.id,
        languageCode,
        chunkCount,
        byteLength,
      });

      if (byteLength === 0) {
        socket.emit('error', {
          code: 'ASR_FAILED',
          message: 'No audio data received for transcription',
        });
        return;
      }

      emitStateUpdate(socket, SESSION_STATES.PROCESSING);

      const isStale = () => !socket.connected || runId !== activeRunId;

      let asrResult;
      try {
        asrResult = await groq.transcribeAndTranslateAudio(buffer, languageCode);
      } catch (err) {
        const code = resolveErrorCode(err, 'ASR_FAILED');
        logger.error('Whisper ASR stage failed', { socketId: socket.id, code, error: err.message });
        if (!isStale()) {
          socket.emit('error', { code, message: err.message });
        }
        await persistConversationSafely(conversationRepo, {
          sessionId: socket.id,
          languageCode,
          transcript: '[ASR_FAILED]',
          englishTranslation: '[ASR_FAILED]',
          replyText: err.message,
          resolved: false,
          errorCode: code,
        });
        return;
      }

      if (isStale()) return;

      let intent;
      try {
        intent = await groq.extractIntent(asrResult.englishTranslation);
      } catch (err) {
        const code = resolveErrorCode(err, 'INTENT_LOW_CONFIDENCE');
        logger.error('Groq intent stage failed', { socketId: socket.id, code, error: err.message });
        if (!isStale()) {
          socket.emit('error', { code, message: err.message });
        }
        await persistConversationSafely(conversationRepo, {
          sessionId: socket.id,
          languageCode,
          transcript: asrResult.transcript,
          englishTranslation: asrResult.englishTranslation,
          replyText: err.message,
          resolved: false,
          errorCode: code,
        });
        return;
      }

      if (isStale()) return;

      const isLowConfidenceOrUnknown =
        intent.schemeId === 'UNKNOWN' || intent.confidence < confidenceThreshold;

      let replyText;
      let resolved = false;

      if (isLowConfidenceOrUnknown) {
        replyText = composer.buildClarificationReply();
        resolved = false;
      } else {
        let scheme;
        try {
          scheme = await schemeRepo.findBySchemeId(intent.schemeId);
        } catch (err) {
          logger.error('Scheme lookup failed', {
            socketId: socket.id,
            schemeId: intent.schemeId,
            error: err.message,
          });
          if (!isStale()) {
            socket.emit('error', {
              code: 'SCHEME_NOT_FOUND',
              message: 'Failed to look up government scheme details',
            });
          }
          await persistConversationSafely(conversationRepo, {
            sessionId: socket.id,
            languageCode,
            transcript: asrResult.transcript,
            englishTranslation: asrResult.englishTranslation,
            intentResult: {
              schemeId: intent.schemeId,
              confidence: intent.confidence,
              extractedEntities: intent.extractedEntities,
            },
            replyText: err.message,
            resolved: false,
            errorCode: 'SCHEME_NOT_FOUND',
          });
          return;
        }

        if (!scheme) {
          const message = `Scheme ${intent.schemeId} was not found in the database`;
          logger.warn('Matched scheme not found in MongoDB', {
            socketId: socket.id,
            schemeId: intent.schemeId,
          });
          if (!isStale()) {
            socket.emit('error', { code: 'SCHEME_NOT_FOUND', message });
          }
          await persistConversationSafely(conversationRepo, {
            sessionId: socket.id,
            languageCode,
            transcript: asrResult.transcript,
            englishTranslation: asrResult.englishTranslation,
            intentResult: {
              schemeId: intent.schemeId,
              confidence: intent.confidence,
              extractedEntities: intent.extractedEntities,
            },
            replyText: message,
            resolved: false,
            errorCode: 'SCHEME_NOT_FOUND',
          });
          return;
        }

        replyText = composer.buildReply(scheme, intent.extractedEntities);
        resolved = true;
      }

      if (isStale()) return;

      let translationResult;
      try {
        translationResult = await groq.translateReply(replyText, languageCode);
      } catch (err) {
        const code = resolveErrorCode(err, 'TTS_FAILED');
        logger.error('Reply translation stage failed', {
          socketId: socket.id,
          code,
          error: err.message,
        });
        if (!isStale()) {
          socket.emit('error', { code, message: err.message });
        }
        await persistConversationSafely(conversationRepo, {
          sessionId: socket.id,
          languageCode,
          transcript: asrResult.transcript,
          englishTranslation: asrResult.englishTranslation,
          intentResult: {
            schemeId: intent.schemeId,
            confidence: intent.confidence,
            extractedEntities: intent.extractedEntities,
          },
          replyText,
          resolved: false,
          errorCode: code,
        });
        return;
      }

      if (isStale()) return;

      emitStateUpdate(socket, SESSION_STATES.SPEAKING);
      socket.emit('tts_text', {
        text: translationResult.translatedText,
        languageCode,
      });
      socket.emit('tts_end', { totalChunks: 0 });

      logger.info('Completed Groq voice pipeline turn', {
        socketId: socket.id,
        languageCode,
        schemeId: intent.schemeId,
        confidence: intent.confidence,
        resolved,
      });

      await persistConversationSafely(conversationRepo, {
        sessionId: socket.id,
        languageCode,
        transcript: asrResult.transcript,
        englishTranslation: asrResult.englishTranslation,
        intentResult: {
          schemeId: intent.schemeId,
          confidence: intent.confidence,
          extractedEntities: intent.extractedEntities,
        },
        replyText,
        replyTranslated: translationResult.translatedText,
        resolved,
        errorCode: null,
      });
    } finally {
      if (runId === activeRunId) {
        isProcessing = false;
      }
    }
  });

  socket.on('disconnect', (reason) => {
    activeRunId += 1;
    isProcessing = false;
    assembler.clear(socket.id);
    logger.info('Socket disconnected', { socketId: socket.id, reason });
  });
}
