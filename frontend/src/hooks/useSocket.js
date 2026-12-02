import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { DEFAULT_LANGUAGE_CODE, SOCKET_URL } from '../config/constants';

/**
 * Manages a websocket-only Socket.io connection per VANI_PRD.md Section 4.
 */
export function useSocket({
  languageCode = DEFAULT_LANGUAGE_CODE,
  onStateUpdate,
  onTtsChunk,
  onTtsText,
  onTtsEnd,
  onError,
  onDisconnect,
} = {}) {
  const socketRef = useRef(null);
  const [isConnected, setIsConnected] = useState(false);

  const callbacksRef = useRef({
    onStateUpdate,
    onTtsChunk,
    onTtsText,
    onTtsEnd,
    onError,
    onDisconnect,
  });
  callbacksRef.current = {
    onStateUpdate,
    onTtsChunk,
    onTtsText,
    onTtsEnd,
    onError,
    onDisconnect,
  };

  useEffect(() => {
    const socket = io(SOCKET_URL, {
      transports: ['websocket'],
      autoConnect: true,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setIsConnected(true);
      socket.emit('session_init', { languageCode });
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
      callbacksRef.current.onDisconnect?.();
    });

    socket.on('connect_error', () => {
      setIsConnected(false);
    });

    socket.on('state_update', (payload) => {
      callbacksRef.current.onStateUpdate?.(payload);
    });

    socket.on('tts_audio_chunk', (chunk) => {
      callbacksRef.current.onTtsChunk?.(chunk);
    });

    socket.on('tts_text', (payload) => {
      callbacksRef.current.onTtsText?.(payload);
    });

    socket.on('tts_end', (payload) => {
      callbacksRef.current.onTtsEnd?.(payload);
    });

    socket.on('error', (payload) => {
      callbacksRef.current.onError?.(payload);
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [languageCode]);

  const ensureConnected = useCallback(() => {
    if (socketRef.current && !socketRef.current.connected) {
      socketRef.current.connect();
    }
  }, []);

  const emitAudioChunk = useCallback((arrayBuffer) => {
    const socket = socketRef.current;
    if (socket && socket.connected && arrayBuffer) {
      socket.emit('audio_chunk', arrayBuffer);
    }
  }, []);

  const emitAudioEnd = useCallback(() => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit('audio_end', {});
    }
  }, []);

  return {
    isConnected,
    ensureConnected,
    emitAudioChunk,
    emitAudioEnd,
  };
}
