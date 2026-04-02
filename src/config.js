import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, '..');
const dataDir = process.env.REIMBURSE_DATA_DIR ?? resolve(projectRoot, 'data');
const uploadsDir = resolve(dataDir, 'uploads');
const cacheDir = resolve(projectRoot, '.cache');
const ocrCacheDir = process.env.OCR_CACHE_DIR ?? resolve(cacheDir, 'paddlex');
const ocrHomeDir = process.env.OCR_HOME_DIR ?? resolve(cacheDir, 'paddle-home');
const ocrTempDir = process.env.OCR_TEMP_DIR ?? resolve(dataDir, 'ocr-temp');
const appEnv = process.env.APP_ENV ?? process.env.NODE_ENV ?? 'development';
const isProduction = appEnv === 'production';
const defaultJwtSecret = 'change-this-before-production';

function toInt(value, fallback) {
  const parsed = Number.parseInt(value ?? String(fallback), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toFloat(value, fallback) {
  const parsed = Number.parseFloat(value ?? String(fallback));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseList(value) {
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeKey(rawValue, fallbackSeed) {
  if (!rawValue) {
    return createHash('sha256').update(fallbackSeed).digest();
  }
  const value = String(rawValue).trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    return Buffer.from(value, 'hex');
  }
  return createHash('sha256').update(value).digest();
}

mkdirSync(dataDir, { recursive: true });
mkdirSync(uploadsDir, { recursive: true });
mkdirSync(cacheDir, { recursive: true });
mkdirSync(ocrCacheDir, { recursive: true });
mkdirSync(ocrHomeDir, { recursive: true });
mkdirSync(ocrTempDir, { recursive: true });

export const config = {
  appEnv,
  isProduction,
  projectRoot,
  port: toInt(process.env.PORT, 3000),
  host: process.env.HOST ?? '127.0.0.1',
  dataDir,
  uploadsDir,
  cacheDir,
  dbPath: process.env.REIMBURSE_DB_PATH ?? resolve(dataDir, 'runtime.db'),
  jwtSecret: process.env.JWT_SECRET ?? defaultJwtSecret,
  organizationName: process.env.ORG_NAME ?? '市政设计院',
  organizationTaxNo: process.env.ORG_TAX_NO ?? '91310101MA1FAKE998',
  tokenExpiresInSeconds: toInt(process.env.TOKEN_EXPIRES, 28800),
  refreshTokenExpiresInSeconds: toInt(process.env.REFRESH_TOKEN_EXPIRES, 604800),
  requestBodyLimitBytes: toInt(process.env.REQUEST_BODY_LIMIT_BYTES, 2 * 1024 * 1024),
  loginRateLimitWindowMs: toInt(process.env.LOGIN_RATE_LIMIT_WINDOW_MS, 60_000),
  loginRateLimitMax: toInt(process.env.LOGIN_RATE_LIMIT_MAX, 5),
  generalRateLimitWindowMs: toInt(process.env.GENERAL_RATE_LIMIT_WINDOW_MS, 60_000),
  generalRateLimitMax: toInt(process.env.GENERAL_RATE_LIMIT_MAX, 300),
  autoSeed: process.env.AUTO_SEED ? process.env.AUTO_SEED === 'true' : !isProduction,
  enableDemoAccounts: process.env.ENABLE_DEMO_ACCOUNTS ? process.env.ENABLE_DEMO_ACCOUNTS === 'true' : !isProduction,
  allowedOrigins: parseList(process.env.ALLOWED_ORIGINS),
  allowedIps: parseList(process.env.ALLOWED_IPS),
  metricsToken: process.env.METRICS_TOKEN ?? '',
  requireSignedRequests: process.env.REQUIRE_SIGNED_REQUESTS === 'true',
  requestSignatureSecret: process.env.REQUEST_SIGNATURE_SECRET ?? '',
  logLevel: process.env.LOG_LEVEL ?? 'info',
  encryptionKey: normalizeKey(process.env.FIELD_ENCRYPTION_KEY, process.env.JWT_SECRET ?? defaultJwtSecret),
  buildVersion: process.env.BUILD_VERSION ?? '1.0.0',
  serviceName: process.env.SERVICE_NAME ?? 'ai-reimbursement-system',
  ocrEnabled: process.env.OCR_ENABLED ? process.env.OCR_ENABLED === 'true' : true,
  ocrPythonBin: process.env.OCR_PYTHON_BIN ?? resolve(projectRoot, '.venv/bin/python'),
  ocrScriptPath: process.env.OCR_SCRIPT_PATH ?? resolve(projectRoot, 'ocr/ocr_runner.py'),
  ocrCacheDir,
  ocrHomeDir,
  ocrTempDir,
  ocrModelSource: process.env.OCR_MODEL_SOURCE ?? 'bos',
  ocrDisableModelSourceCheck: process.env.OCR_DISABLE_MODEL_SOURCE_CHECK
    ? process.env.OCR_DISABLE_MODEL_SOURCE_CHECK === 'true'
    : true,
  ocrTimeoutMs: toInt(process.env.OCR_TIMEOUT_MS, 120000),
  ocrMaxBufferBytes: toInt(process.env.OCR_MAX_BUFFER_BYTES, 8 * 1024 * 1024),
  ocrLanguage: process.env.OCR_LANG ?? 'ch',
  ocrVersion: process.env.OCR_VERSION ?? 'PP-OCRv4',
  ocrReviewConfidenceThreshold: toFloat(process.env.OCR_REVIEW_CONFIDENCE_THRESHOLD, 0.8),
  llmEnabled: process.env.LLM_ENABLED ? process.env.LLM_ENABLED === 'true' : Boolean(process.env.KIMI_API_KEY ?? process.env.MOONSHOT_API_KEY),
  llmProvider: process.env.LLM_PROVIDER ?? 'kimi',
  kimiApiKey: process.env.KIMI_API_KEY ?? process.env.MOONSHOT_API_KEY ?? '',
  kimiBaseUrl: process.env.KIMI_BASE_URL ?? 'https://api.moonshot.ai/v1',
  kimiModel: process.env.KIMI_MODEL ?? 'kimi-k2.5',
  kimiTimeoutMs: toInt(process.env.KIMI_TIMEOUT_MS, 30000),
  kimiMaxCompletionTokens: toInt(process.env.KIMI_MAX_COMPLETION_TOKENS, 1200)
};

if (isProduction && config.jwtSecret === defaultJwtSecret) {
  throw new Error('生产环境必须设置 JWT_SECRET');
}

if (isProduction && !process.env.FIELD_ENCRYPTION_KEY) {
  throw new Error('生产环境必须设置 FIELD_ENCRYPTION_KEY');
}

if (config.requireSignedRequests && !config.requestSignatureSecret) {
  throw new Error('启用请求签名时必须设置 REQUEST_SIGNATURE_SECRET');
}
