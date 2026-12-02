import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  DEFAULT_LANGUAGE_CODE,
  RECONNECT_DELAY_MAX_MS,
  RECONNECT_DELAY_MS,
  SOCKET_URL,
} from '../config/constants';

/**
 * Manages a websocket-only Socket.io connection with infinite exponential
 * backoff reconnection and browser online/offline handling per VANI_PRD.md.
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
      autoConnect: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: RECONNECT_DELAY_MS,
      reconnectionDelayMax: RECONNECT_DELAY_MAX_MS,
      randomizationFactor: 0.5,
    });
    socketRef.current = socket;

    const handleOnline = () => {
      if (!socket.connected) {
        socket.connect();
      }
    };

    const handleOffline = () => {
      setIsConnected(false);
      callbacksRef.current.onDisconnect?.();
    };

    socket.on('connect', () => {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      setIsConnected(online);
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

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [languageCode]);

  const ensureConnected = useCallback(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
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
