import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ENV_PATH = path.resolve(__dirname, '../../.env');

dotenv.config({ path: BACKEND_ENV_PATH });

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
