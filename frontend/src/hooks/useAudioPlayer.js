import { useCallback, useEffect, useRef } from 'react';
import { chunksToAudioBlob } from '../utils/audioEncoding';

const SPEECH_LOCALE_MAP = Object.freeze({
  hi: 'hi-IN',
  bn: 'bn-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  mr: 'mr-IN',
  gu: 'gu-IN',
  kn: 'kn-IN',
  or: 'or-IN',
  pa: 'pa-IN',
  as: 'as-IN',
});

function resolveVoice(synth, languageCode, locale) {
  if (typeof synth.getVoices !== 'function') {
    return null;
  }
  const voices = synth.getVoices() || [];
  const lowerLocale = locale.toLowerCase();
  const lowerLang = (languageCode || '').toLowerCase();

  return (
    voices.find((v) => v.lang?.toLowerCase() === lowerLocale) ||
    voices.find((v) => v.lang?.toLowerCase().startsWith(`${lowerLang}-`)) ||
    voices.find((v) => v.lang?.toLowerCase() === lowerLang) ||
    null
  );
}

/**
 * Buffers incoming binary TTS chunks or TTS text payloads and plays them
 * during STATE_SPEAKING (via HTML <audio> or browser Web Speech API).
 */
export function useAudioPlayer() {
  const chunksRef = useRef([]);
  const speechPayloadRef = useRef(null);
  const audioRef = useRef(null);
  const objectUrlRef = useRef(null);
  const utteranceRef = useRef(null);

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
    if (utteranceRef.current) {
      utteranceRef.current.onend = null;
      utteranceRef.current.onerror = null;
      utteranceRef.current = null;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const appendChunk = useCallback((chunk) => {
    if (chunk) {
      chunksRef.current.push(chunk);
    }
  }, []);

  const setSpeechPayload = useCallback((payload) => {
    if (payload && typeof payload.text === 'string' && payload.text.trim()) {
      speechPayloadRef.current = {
        text: payload.text.trim(),
        languageCode: payload.languageCode || 'hi',
      };
    }
  }, []);

  const stop = useCallback(() => {
    chunksRef.current = [];
    speechPayloadRef.current = null;
    cleanupPlayback();
  }, [cleanupPlayback]);

  const playBufferedAudio = useCallback(
    (onComplete) => {
      const buffered = chunksRef.current;
      const speechPayload = speechPayloadRef.current;
      chunksRef.current = [];
      speechPayloadRef.current = null;
      cleanupPlayback();

      const blob = chunksToAudioBlob(buffered);
      if (blob) {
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
        return;
      }

      if (
        speechPayload &&
        typeof window !== 'undefined' &&
        window.speechSynthesis &&
        typeof SpeechSynthesisUtterance !== 'undefined'
      ) {
        const synth = window.speechSynthesis;
        const locale = SPEECH_LOCALE_MAP[speechPayload.languageCode] || 'hi-IN';
        const utterance = new SpeechSynthesisUtterance(speechPayload.text);
        utterance.lang = locale;

        const matchedVoice = resolveVoice(synth, speechPayload.languageCode, locale);
        if (matchedVoice) {
          utterance.voice = matchedVoice;
        }

        utteranceRef.current = utterance;

        let completed = false;
        const finish = () => {
          if (completed) {
            return;
          }
          completed = true;
          if (utteranceRef.current === utterance) {
            utterance.onend = null;
            utterance.onerror = null;
            utteranceRef.current = null;
          }
          onComplete?.();
        };

        utterance.onend = finish;
        utterance.onerror = finish;

        synth.cancel();
        synth.speak(utterance);
        return;
      }

      onComplete?.();
    },
    [cleanupPlayback]
  );

  useEffect(() => {
    return () => {
      chunksRef.current = [];
      speechPayloadRef.current = null;
      cleanupPlayback();
    };
  }, [cleanupPlayback]);

  return {
    appendChunk,
    setSpeechPayload,
    playBufferedAudio,
    stop,
  };
}
