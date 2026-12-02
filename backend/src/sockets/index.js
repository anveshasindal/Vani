import { Server } from 'socket.io';
import { isAllowedCorsOrigin } from '../config/env.js';
import { createAudioBufferAssembler } from '../utils/audioBufferAssembler.js';
import { logger } from '../utils/logger.js';
import { registerAudioSessionHandlers } from './audioSessionHandler.js';

/**
 * Registers Socket.io with websocket-only transport per PRD Section 4.1.
 * @param {import('node:http').Server} httpServer
 * @param {object} [handlerOptions]
 * @returns {Server}
 */
export function registerSockets(httpServer, handlerOptions = {}) {
  const io = new Server(httpServer, {
    transports: ['websocket'],
    cors: {
      origin(origin, callback) {
        callback(null, isAllowedCorsOrigin(origin));
      },
      methods: ['GET', 'POST'],
    },
  });

  const assembler = createAudioBufferAssembler();

  io.on('connection', (socket) => {
    logger.info('Socket connected', { socketId: socket.id });
    registerAudioSessionHandlers(socket, { assembler, ...handlerOptions });
  });

  return io;
}
