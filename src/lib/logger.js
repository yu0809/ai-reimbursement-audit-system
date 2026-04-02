const levelOrder = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

function shouldLog(configuredLevel, messageLevel) {
  return (levelOrder[messageLevel] ?? 20) >= (levelOrder[configuredLevel] ?? 20);
}

export function createLogger(level = 'info') {
  function log(messageLevel, event, data = {}) {
    if (!shouldLog(level, messageLevel)) {
      return;
    }
    const line = JSON.stringify({
      timestamp: new Date().toISOString(),
      level: messageLevel,
      event,
      ...data
    });
    const writer = messageLevel === 'error' ? console.error : console.log;
    writer(line);
  }

  return {
    debug(event, data) {
      log('debug', event, data);
    },
    info(event, data) {
      log('info', event, data);
    },
    warn(event, data) {
      log('warn', event, data);
    },
    error(event, data) {
      log('error', event, data);
    }
  };
}
