import { useCallback, useEffect, useRef } from 'react';
import { chunksToAudioBlob } from '../utils/audioEncoding';

/**
 * Buffers incoming binary TTS chunks and plays them via an HTML <audio> element.
 */
export function useAudioPlayer() {
  const chunksRef = useRef([]);
  const audioRef = useRef(null);
  const objectUrlRef = useRef(null);

  const cleanupPlayback = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  const appendChunk = useCallback((chunk) => {
    if (chunk) {
      chunksRef.current.push(chunk);
    }
  }, []);

  const stop = useCallback(() => {
    chunksRef.current = [];
    cleanupPlayback();
  }, [cleanupPlayback]);

  const playBufferedAudio = useCallback(
    (onComplete) => {
      const buffered = chunksRef.current;
      chunksRef.current = [];
      cleanupPlayback();

      const blob = chunksToAudioBlob(buffered);
      if (!blob) {
        onComplete?.();
        return;
      }

      const url = URL.createObjectURL(blob);
      objectUrlRef.current = url;

      const audio = new Audio(url);
      audioRef.current = audio;

      let completed = false;
      const finish = () => {
        if (completed) {
          return;
        }
        completed = true;
        cleanupPlayback();
        onComplete?.();
      };

      audio.onended = finish;
      audio.onerror = finish;

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          finish();
        });
      }
    },
    [cleanupPlayback]
  );

  useEffect(() => {
    return () => {
      chunksRef.current = [];
      cleanupPlayback();
    };
  }, [cleanupPlayback]);

  return {
    appendChunk,
    playBufferedAudio,
    stop,
  };
}
