import http from 'node:http';
import { createApp } from './src/app.js';
import { connectDB } from './src/config/db.js';
import { env } from './src/config/env.js';
import { registerSockets } from './src/sockets/index.js';
import { logger } from './src/utils/logger.js';

async function startServer() {
  try {
    await connectDB();
  } catch (err) {
    logger.error('MongoDB connection failed at startup (scheme lookup requires DB)', {
      error: err.message,
    });
  }

  const app = createApp();
  const httpServer = http.createServer(app);
  registerSockets(httpServer);

  httpServer.listen(env.PORT, () => {
    logger.info(`Vani backend listening on http://localhost:${env.PORT}`);
  });
}

startServer();
