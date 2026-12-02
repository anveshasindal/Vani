import { execFile } from 'node:child_process';
import dns from 'node:dns';
import http from 'node:http';
import { promisify } from 'node:util';
import { createApp } from './src/app.js';
import { connectDB } from './src/config/db.js';
import { env } from './src/config/env.js';
import { registerSockets } from './src/sockets/index.js';
import { logger } from './src/utils/logger.js';

const execFileAsync = promisify(execFile);

async function ensureValidDnsServersOnWindows() {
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

async function startServer() {
  await ensureValidDnsServersOnWindows();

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
