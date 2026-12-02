import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SESSION_STATES } from '../constants/sessionStates.js';
import { SUPPORTED_LANGUAGES } from '../constants/languages.js';
import { createAudioBufferAssembler } from '../utils/audioBufferAssembler.js';
import { logger } from '../utils/logger.js';
import { emitStateUpdate } from './sessionStateEmitter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_TEST_AUDIO_PATH = path.resolve(__dirname, '../../assets/test-response.wav');
export const MAX_TTS_FRAME_BYTES = 16 * 1024; // 16KB max frame size per PRD Section 4.3
export const STUB_PROCESSING_DELAY_MS = 2000;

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

/**
 * Registers Phase 2 WebSocket event handlers on a connected Socket.io socket.
 * Streams back a local test audio file after a 2s PROCESSING stub delay.
 * @param {import('socket.io').Socket} socket
 * @param {object} [options]
 * @param {ReturnType<typeof createAudioBufferAssembler>} [options.assembler]
 * @param {string} [options.testAudioPath]
 * @param {number} [options.processingDelayMs]
 */
export function registerAudioSessionHandlers(socket, options = {}) {
  const assembler = options.assembler || createAudioBufferAssembler();
  const testAudioPath = options.testAudioPath || DEFAULT_TEST_AUDIO_PATH;
  const processingDelayMs =
    typeof options.processingDelayMs === 'number'
      ? options.processingDelayMs
      : STUB_PROCESSING_DELAY_MS;

  let languageCode = 'hi';
  let pendingTimer = null;

  const clearPendingTimer = () => {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  };

  socket.on('session_init', (payload) => {
    const requested = payload?.languageCode;
    languageCode = SUPPORTED_LANGUAGES.includes(requested) ? requested : 'hi';
    logger.info('Session initialized', { socketId: socket.id, languageCode });
  });

  socket.on('audio_chunk', (chunk) => {
    assembler.appendChunk(socket.id, chunk);
  });

  socket.on('audio_end', () => {
    clearPendingTimer();

    const { chunkCount, byteLength } = assembler.assemble(socket.id);
    assembler.clear(socket.id);

    logger.info('Audio utterance received', {
      socketId: socket.id,
      languageCode,
      chunkCount,
      byteLength,
    });

    emitStateUpdate(socket, SESSION_STATES.PROCESSING);

    pendingTimer = setTimeout(async () => {
      pendingTimer = null;
      if (!socket.connected) {
        return;
      }

      try {
        const audioBuffer = await fs.readFile(testAudioPath);
        const frames = chunkBuffer(audioBuffer, MAX_TTS_FRAME_BYTES);

        emitStateUpdate(socket, SESSION_STATES.SPEAKING);

        for (const frame of frames) {
          socket.emit('tts_audio_chunk', frame);
        }

        socket.emit('tts_end', { totalChunks: frames.length });
        logger.info('Streamed test audio response', {
          socketId: socket.id,
          totalChunks: frames.length,
          byteLength: audioBuffer.byteLength,
        });
      } catch (err) {
        logger.error('Failed to stream test audio clip', {
          socketId: socket.id,
          error: err.message,
        });
        socket.emit('error', {
          code: 'TTS_FAILED',
          message: 'Failed to load local test audio response',
        });
      }
    }, processingDelayMs);
  });

  socket.on('disconnect', (reason) => {
    clearPendingTimer();
    assembler.clear(socket.id);
    logger.info('Socket disconnected', { socketId: socket.id, reason });
  });
}
