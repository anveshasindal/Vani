import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const BACKEND_ENV_PATH = path.resolve(__dirname, '../../.env');

dotenv.config({ path: BACKEND_ENV_PATH });

const DEFAULT_LOCAL_ORIGINS = ['http://localhost:5173', 'http://localhost:4173'];
const VERCEL_ORIGIN_PATTERN = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.vercel\.app$/i;

function normalizeOrigin(origin) {
  return typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : '';
}

const rawOrigins = [
  ...DEFAULT_LOCAL_ORIGINS,
  ...(process.env.CORS_ORIGIN || '').split(','),
  ...(process.env.CORS_ORIGINS || '').split(','),
  ...(process.env.FRONTEND_URL || '').split(','),
];

const configuredOrigins = Array.from(new Set(rawOrigins.map(normalizeOrigin).filter(Boolean)));

/**
 * Checks whether an incoming Origin header is permitted by backend CORS
 * (local dev origins, configured CORS_ORIGIN/FRONTEND_URL, or HTTPS Vercel URLs).
 * @param {string | undefined} origin
 * @param {string[]} [allowedOrigins]
 * @returns {boolean}
 */
export function isAllowedCorsOrigin(origin, allowedOrigins = configuredOrigins) {
  if (!origin) {
    return true;
  }
  const normalized = normalizeOrigin(origin);
  if (!normalized) {
    return false;
  }
  if (allowedOrigins.includes('*') || allowedOrigins.includes(normalized)) {
    return true;
  }
  return VERCEL_ORIGIN_PATTERN.test(normalized);
}

function parsePositiveNumber(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function parseThreshold(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 && num <= 1 ? num : fallback;
}

/**
 * Checks whether an API credential value is missing or still uses a placeholder.
 * @param {string | undefined} value
 * @returns {boolean}
 */
export function isPlaceholderOrEmpty(value) {
  if (typeof value !== 'string') {
    return true;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return true;
  }
  return (
    trimmed.startsWith('PASTE_YOUR_') ||
    trimmed.includes('<user>') ||
    trimmed.includes('<pass>') ||
    trimmed.includes('<cluster>') ||
    (trimmed.startsWith('<') && trimmed.endsWith('>'))
  );
}

export const env = Object.freeze({
  PORT: Number(process.env.PORT) || 5000,
  CORS_ORIGINS: configuredOrigins,
  BHASHINI_API_KEY: (process.env.BHASHINI_API_KEY || '').trim(),
  BHASHINI_USER_ID: (process.env.BHASHINI_USER_ID || '').trim(),
  BHASHINI_ENDPOINT: (
    process.env.BHASHINI_ENDPOINT || 'https://meity-auth.ulcacontrib.org/ulca/apis/v0'
  )
    .trim()
    .replace(/\/+$/, ''),
  BHASHINI_PIPELINE_ID: (process.env.BHASHINI_PIPELINE_ID || '64392f96daac500b55c543cd').trim(),
  GROQ_API_KEY: (process.env.GROQ_API_KEY || '').trim(),
  GROQ_MODEL: (process.env.GROQ_MODEL || 'openai/gpt-oss-120b').trim(),
  CONFIDENCE_THRESHOLD: parseThreshold(process.env.CONFIDENCE_THRESHOLD, 0.55),
  UPSTREAM_TIMEOUT_MS: parsePositiveNumber(process.env.UPSTREAM_TIMEOUT_MS, 8000),
});
