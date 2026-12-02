const rawSocketUrl =
  import.meta.env?.VITE_API_URL ||
  import.meta.env?.VITE_SOCKET_URL ||
  'http://localhost:5000';

export const SOCKET_URL = rawSocketUrl.trim().replace(/\/+$/, '') || 'http://localhost:5000';
export const CHUNK_INTERVAL_MS = 250;
export const AUDIO_MIME_TYPE = 'audio/webm;codecs=opus';
export const DEFAULT_LANGUAGE_CODE = 'hi';

export const RECONNECT_DELAY_MS = 1000;
export const RECONNECT_DELAY_MAX_MS = 30000;

export const VAD_SILENCE_THRESHOLD = 0.015;
export const VAD_SILENCE_DURATION_MS = 3000;
export const VAD_CHECK_INTERVAL_MS = 100;
