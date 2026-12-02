import http from 'node:http';
import { createApp } from './src/app.js';
import { env } from './src/config/env.js';
import { registerSockets } from './src/sockets/index.js';
import { logger } from './src/utils/logger.js';

const app = createApp();
const httpServer = http.createServer(app);
registerSockets(httpServer);

httpServer.listen(env.PORT, () => {
  logger.info(`Vani backend listening on http://localhost:${env.PORT}`);
});
