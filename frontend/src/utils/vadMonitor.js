import {
  VAD_CHECK_INTERVAL_MS,
  VAD_SILENCE_DURATION_MS,
  VAD_SILENCE_THRESHOLD,
} from '../config/constants.js';

/**
 * Computes normalized RMS amplitude [0..1] from Web Audio byte time-domain samples.
 * @param {Uint8Array | number[]} samples
 * @returns {number}
 */
export function computeRmsAmplitude(samples) {
  if (!samples || samples.length === 0) {
    return 0;
  }
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const normalized = (samples[i] - 128) / 128;
    sumSquares += normalized * normalized;
  }
  return Math.sqrt(sumSquares / samples.length);
}

/**
 * Tracks continuous silence duration and invokes `onSilenceTimeout` once.
 */
export function createSilenceTracker({
  threshold = VAD_SILENCE_THRESHOLD,
  silenceDurationMs = VAD_SILENCE_DURATION_MS,
  nowFn = () => Date.now(),
  onSilenceTimeout,
} = {}) {
  let lastSpeechAt = nowFn();
  let triggered = false;
  let stopped = false;

  return {
    sample(rmsAmplitude) {
      if (stopped || triggered) {
        return false;
      }
      const now = nowFn();
      if (rmsAmplitude >= threshold) {
        lastSpeechAt = now;
        return false;
      }
      if (now - lastSpeechAt >= silenceDurationMs) {
        triggered = true;
        onSilenceTimeout?.();
        return true;
      }
      return false;
    },
    stop() {
      stopped = true;
    },
  };
}

/**
 * Monitors a MediaStream via Web Audio AnalyserNode and invokes `onSilenceTimeout`
 * after `silenceDurationMs` (default 3000ms) of continuous silence.
 */
export function createVadMonitor({
  stream,
  threshold = VAD_SILENCE_THRESHOLD,
  silenceDurationMs = VAD_SILENCE_DURATION_MS,
  checkIntervalMs = VAD_CHECK_INTERVAL_MS,
  onSilenceTimeout,
} = {}) {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || window.webkitAudioContext
      : null;

  if (!AudioCtx || !stream) {
    return { stop() {} };
  }

  let audioCtx = null;
  let source = null;
  let analyser = null;
  let intervalId = null;
  let stopped = false;

  const stop = () => {
    if (stopped) {
      return;
    }
    stopped = true;
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
    tracker.stop();
    if (source) {
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
      source = null;
    }
    if (analyser) {
      try {
        analyser.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
      analyser = null;
    }
    if (audioCtx && audioCtx.state !== 'closed') {
      audioCtx.close().catch(() => {});
    }
    audioCtx = null;
  };

  const tracker = createSilenceTracker({
    threshold,
    silenceDurationMs,
    onSilenceTimeout: () => {
      stop();
      onSilenceTimeout?.();
    },
  });

  try {
    audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      audioCtx.resume().catch(() => {});
    }
    source = audioCtx.createMediaStreamSource(stream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const sampleBuffer = new Uint8Array(analyser.fftSize);
    intervalId = setInterval(() => {
      if (stopped || !analyser) {
        return;
      }
      analyser.getByteTimeDomainData(sampleBuffer);
      const rms = computeRmsAmplitude(sampleBuffer);
      tracker.sample(rms);
    }, checkIntervalMs);
  } catch {
    stop();
  }

  return { stop };
}
