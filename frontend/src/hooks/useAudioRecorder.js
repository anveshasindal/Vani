import { useCallback, useEffect, useRef } from 'react';
import { AUDIO_MIME_TYPE, CHUNK_INTERVAL_MS } from '../config/constants';
import { blobToArrayBuffer } from '../utils/audioEncoding';
import { createVadMonitor } from '../utils/vadMonitor';

function resolveSupportedMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  if (MediaRecorder.isTypeSupported(AUDIO_MIME_TYPE)) {
    return AUDIO_MIME_TYPE;
  }
  if (MediaRecorder.isTypeSupported('audio/webm')) {
    return 'audio/webm';
  }
  return '';
}

/**
 * Captures microphone audio via MediaRecorder in 250ms binary chunks
 * with client-side VAD silence timeout detection.
 */
export function useAudioRecorder() {
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const vadMonitorRef = useRef(null);
  const pendingConversionsRef = useRef(new Set());
  const onStopCompleteRef = useRef(null);

  const stopVad = useCallback(() => {
    if (vadMonitorRef.current) {
      vadMonitorRef.current.stop();
      vadMonitorRef.current = null;
    }
  }, []);

  const releaseStream = useCallback(() => {
    stopVad();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, [stopVad]);

  const startRecording = useCallback(
    async ({ onChunk, onSilenceTimeout, onStopComplete, onError } = {}) => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        return true;
      }

      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        onError?.(new Error('Audio recording is not supported in this browser'));
        return false;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        onStopCompleteRef.current = onStopComplete || null;

        const mimeType = resolveSupportedMimeType();
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        recorderRef.current = recorder;

        recorder.ondataavailable = (event) => {
          if (!event.data || event.data.size === 0) {
            return;
          }
          const conversion = blobToArrayBuffer(event.data)
            .then((buffer) => {
              onChunk?.(buffer);
            })
            .catch((err) => {
              onError?.(err);
            })
            .finally(() => {
              pendingConversionsRef.current.delete(conversion);
            });

          pendingConversionsRef.current.add(conversion);
        };

        recorder.onstop = async () => {
          stopVad();
          await Promise.allSettled([...pendingConversionsRef.current]);
          recorderRef.current = null;
          releaseStream();
          const stopCb = onStopCompleteRef.current;
          onStopCompleteRef.current = null;
          stopCb?.();
        };

        recorder.onerror = (event) => {
          stopVad();
          onError?.(event.error || new Error('MediaRecorder error'));
        };

        recorder.start(CHUNK_INTERVAL_MS);

        if (typeof onSilenceTimeout === 'function') {
          vadMonitorRef.current = createVadMonitor({
            stream,
            onSilenceTimeout,
          });
        }

        return true;
      } catch (err) {
        releaseStream();
        recorderRef.current = null;
        onError?.(err);
        return false;
      }
    },
    [releaseStream, stopVad]
  );

  const stopRecording = useCallback((onStopComplete) => {
    stopVad();
    if (onStopComplete) {
      onStopCompleteRef.current = onStopComplete;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      return;
    }
    releaseStream();
    const stopCb = onStopCompleteRef.current;
    onStopCompleteRef.current = null;
    stopCb?.();
  }, [releaseStream, stopVad]);

  useEffect(() => {
    return () => {
      onStopCompleteRef.current = null;
      stopVad();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      releaseStream();
    };
  }, [releaseStream, stopVad]);

  return {
    startRecording,
    stopRecording,
  };
}
