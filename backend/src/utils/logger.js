function formatLog(level, message, meta) {
  const timestamp = new Date().toISOString();
  const prefix = `[${timestamp}] [${level}] ${message}`;
  if (meta === undefined) {
    return prefix;
  }
  return `${prefix} ${JSON.stringify(meta)}`;
}

export const logger = Object.freeze({
  info(message, meta) {
    console.log(formatLog('INFO', message, meta));
  },
  warn(message, meta) {
    console.warn(formatLog('WARN', message, meta));
  },
  error(message, meta) {
    console.error(formatLog('ERROR', message, meta));
  },
});
