import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8'
};

export class HttpError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > config.requestBodyLimitBytes) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `请求体超过限制 ${config.requestBodyLimitBytes} 字节`);
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', '请求体不是合法的 JSON。');
  }
}

function corsHeaders(origin) {
  if (!origin) {
    return {};
  }
  if (!config.allowedOrigins.length || config.allowedOrigins.includes(origin)) {
    return {
      'access-control-allow-origin': origin,
      vary: 'origin',
      'access-control-allow-headers': 'authorization,content-type,x-request-id,x-timestamp,x-signature',
      'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS'
    };
  }
  return {};
}

function standardHeaders(res, context) {
  const origin = res.req?.headers?.origin?.toString();
  return {
    'x-request-id': context?.requestId ?? randomUUID(),
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'geolocation=(), microphone=(), camera=()',
    ...corsHeaders(origin)
  };
}

export function sendJson(res, status, payload, context = null) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...standardHeaders(res, context),
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store'
  });
  res.end(body);
}

export function sendText(res, status, body, contentType = 'text/plain; charset=utf-8', context = null) {
  res.writeHead(status, {
    ...standardHeaders(res, context),
    'content-type': contentType,
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store'
  });
  res.end(body);
}

export function ok(res, data, message = 'ok', context = null) {
  sendJson(res, 200, { code: 0, message, data }, context);
}

export function created(res, data, message = 'created', context = null) {
  sendJson(res, 201, { code: 0, message, data }, context);
}

export function noContent(res) {
  res.writeHead(204);
  res.end();
}

export function fail(res, error) {
  const status = error?.status ?? 500;
  const code = error?.code ?? 'INTERNAL_ERROR';
  const message = error?.message ?? '服务器内部错误';
  sendJson(res, status, { code, message, details: error?.details ?? null }, error?.context ?? null);
}

export function parseUrl(req) {
  return new URL(req.url, 'http://127.0.0.1');
}

export function getRouteParam(pattern, path) {
  const match = path.match(pattern);
  return match?.groups ?? null;
}

export function getRequestContext(req) {
  return {
    requestId: randomUUID(),
    ip: req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() ?? req.socket.remoteAddress ?? '127.0.0.1',
    userAgent: req.headers['user-agent']?.toString() ?? 'unknown'
  };
}

export function serveStaticFile(res, rootDir, pathname) {
  const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const filePath = join(rootDir, safePath === '/' ? 'index.html' : safePath);
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    return false;
  }
  res.writeHead(200, {
    ...standardHeaders(res, null),
    'content-type': mimeTypes[extname(filePath)] ?? 'application/octet-stream'
  });
  createReadStream(filePath).pipe(res);
  return true;
}

export function ensure(condition, status, code, message, details = null) {
  if (!condition) {
    throw new HttpError(status, code, message, details);
  }
}

export function toNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}
