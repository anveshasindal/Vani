import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const BACKEND_ENV_PATH = path.resolve(__dirname, '../../.env');

dotenv.config({ path: BACKEND_ENV_PATH });

const rawOrigins = process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:4173';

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
  CORS_ORIGINS: rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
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
