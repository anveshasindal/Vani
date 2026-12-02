import dotenv from 'dotenv';

dotenv.config();

const rawOrigins = process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:4173';

export const env = Object.freeze({
  PORT: Number(process.env.PORT) || 5000,
  CORS_ORIGINS: rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
});
