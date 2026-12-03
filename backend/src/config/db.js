import { execFile } from 'node:child_process';
import dns from 'node:dns';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ENV_PATH = path.resolve(__dirname, '../../.env');

dotenv.config({ path: BACKEND_ENV_PATH });

/**
 * On Windows, Node's c-ares resolver can default to loopback (127.0.0.1),
 * which causes mongodb+srv:// SRV lookups to fail with ECONNREFUSED.
 * Populates dns.setServers from active IPv4 DNS settings when only loopback is configured.
 * @returns {Promise<void>}
 */
export async function ensureValidDnsServersOnWindows() {
  if (process.platform !== 'win32') {
    return;
  }
  const current = dns.getServers();
  const onlyLoopback =
    current.length === 0 || current.every((addr) => addr === '127.0.0.1' || addr === '::1');
  if (!onlyLoopback) {
    return;
  }

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        "(Get-DnsClientServerAddress -AddressFamily IPv4 | Where-Object { $_.ServerAddresses } | Select-Object -ExpandProperty ServerAddresses) -join ','",
      ],
      { timeout: 3000, windowsHide: true }
    );
    const resolved = stdout
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== '127.0.0.1');
    if (resolved.length > 0) {
      dns.setServers(resolved);
      logger.info('Configured Windows DNS servers for MongoDB SRV lookup', { servers: resolved });
    }
  } catch (err) {
    logger.warn('Could not auto-detect Windows DNS servers', { error: err.message });
  }
}

/**
 * Validates that a MongoDB connection string is configured before connecting.
 * @param {string | undefined} uri
 * @returns {string}
 */
export function validateMongoUri(uri) {
  if (typeof uri !== 'string' || uri.trim().length === 0) {
    throw new Error(
      `MONGODB_URI is not set. Paste your MongoDB connection string into ${BACKEND_ENV_PATH}`
    );
  }
  const trimmed = uri.trim();
  if (trimmed.includes('<user>') || trimmed.includes('<pass>') || trimmed.includes('<cluster>')) {
    throw new Error(
      `MONGODB_URI still contains placeholder values. Update ${BACKEND_ENV_PATH} with your real MongoDB URI.`
    );
  }
  return trimmed;
}

/**
 * Connects Mongoose to MongoDB using MONGODB_URI (or an explicit URI override).
 * @param {string} [uri]
 * @returns {Promise<import('mongoose').Connection>}
 */
export async function connectDB(uri = process.env.MONGODB_URI) {
  const validUri = validateMongoUri(uri);
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (validUri.startsWith('mongodb+srv://')) {
    await ensureValidDnsServersOnWindows();
  }

  await mongoose.connect(validUri);
  logger.info('Connected to MongoDB', {
    dbName: mongoose.connection.name,
    host: mongoose.connection.host,
  });
  return mongoose.connection;
}

/**
 * Gracefully closes the active Mongoose connection if open.
 * @returns {Promise<void>}
 */
export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB');
  }
}
