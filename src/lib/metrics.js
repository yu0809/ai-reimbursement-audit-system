const httpCounters = new Map();
const httpDurations = new Map();
const startedAt = Date.now();

function keyOf(method, routeKey, statusCode) {
  return `${method}|${routeKey}|${statusCode}`;
}

export function recordHttpMetric({ method, routeKey, statusCode, durationMs }) {
  const counterKey = keyOf(method, routeKey, statusCode);
  httpCounters.set(counterKey, (httpCounters.get(counterKey) ?? 0) + 1);
  httpDurations.set(counterKey, (httpDurations.get(counterKey) ?? 0) + durationMs);
}

export function getMetricsSnapshot() {
  return {
    startedAt: new Date(startedAt).toISOString(),
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    routes: [...httpCounters.entries()].map(([key, count]) => {
      const [method, routeKey, statusCode] = key.split('|');
      const totalDurationMs = httpDurations.get(key) ?? 0;
      return {
        method,
        routeKey,
        statusCode: Number(statusCode),
        count,
        totalDurationMs,
        averageDurationMs: count ? Number((totalDurationMs / count).toFixed(2)) : 0
      };
    })
  };
}

export function renderPrometheusMetrics(serviceName) {
  const lines = [
    '# HELP app_uptime_seconds Application uptime in seconds',
    '# TYPE app_uptime_seconds gauge',
    `app_uptime_seconds{service="${serviceName}"} ${Math.floor((Date.now() - startedAt) / 1000)}`,
    '# HELP http_requests_total Total HTTP requests',
    '# TYPE http_requests_total counter'
  ];

  for (const [key, count] of httpCounters.entries()) {
    const [method, routeKey, statusCode] = key.split('|');
    lines.push(
      `http_requests_total{method="${method}",route="${routeKey}",status="${statusCode}"} ${count}`
    );
  }

  lines.push('# HELP http_request_duration_ms_total Total duration of HTTP requests in milliseconds');
  lines.push('# TYPE http_request_duration_ms_total counter');

  for (const [key, totalDuration] of httpDurations.entries()) {
    const [method, routeKey, statusCode] = key.split('|');
    lines.push(
      `http_request_duration_ms_total{method="${method}",route="${routeKey}",status="${statusCode}"} ${Math.round(totalDuration)}`
    );
  }

  return `${lines.join('\n')}\n`;
}
