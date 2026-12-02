import express from 'express';
import cors from 'cors';
import { isAllowedCorsOrigin } from './config/env.js';

/**
 * Creates the Express app (health check endpoint only; no REST business logic per PRD).
 */
export function createApp() {
  const app = express();

  app.use(
    cors({
      origin(origin, callback) {
        callback(null, isAllowedCorsOrigin(origin));
      },
      credentials: false,
    })
  );

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'vani-backend', phase: 2 });
  });

  return app;
}
