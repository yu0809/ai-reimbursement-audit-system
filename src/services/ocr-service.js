import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { config } from '../config.js';
import { HttpError, ensure } from '../lib/http.js';

const mimeExtensions = {
  'application/pdf': '.pdf',
  'image/bmp': '.bmp',
  'image/heic': '.heic',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/tiff': '.tif',
  'image/webp': '.webp'
};

function resolveExtension(originalName, mimeType) {
  return extname(originalName ?? '') || mimeExtensions[mimeType ?? ''] || '.bin';
}

function writeTemporaryDocument(payload) {
  ensure(payload.contentBase64, 400, 'OCR_FILE_REQUIRED', '请提供待识别的票据文件');
  const extension = resolveExtension(payload.originalName, payload.mimeType);
  const filePath = join(config.ocrTempDir, `${Date.now()}-${randomUUID()}${extension}`);
  writeFileSync(filePath, Buffer.from(payload.contentBase64, 'base64'));
  return filePath;
}

function buildOcrEnvironment() {
  return {
    ...process.env,
    HOME: config.ocrHomeDir,
    OCR_LANG: config.ocrLanguage,
    OCR_REVIEW_THRESHOLD: String(config.ocrReviewConfidenceThreshold),
    OCR_VERSION: config.ocrVersion,
    PADDLE_PDX_CACHE_HOME: config.ocrCacheDir,
    PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK: config.ocrDisableModelSourceCheck ? 'True' : 'False',
    PADDLE_PDX_MODEL_SOURCE: config.ocrModelSource
  };
}

function parseRunnerOutput(stdout, stderr, status, error) {
  const output = String(stdout ?? '').trim();
  if (!output) {
    const details = String(stderr ?? '').trim() || error?.message || 'OCR 进程未返回结果';
    throw new HttpError(503, 'OCR_UNAVAILABLE', 'OCR 服务暂不可用', { details, status });
  }

  let payload;
  try {
    payload = JSON.parse(output);
  } catch {
    throw new HttpError(503, 'OCR_INVALID_RESPONSE', 'OCR 服务返回了无法解析的结果', {
      output: output.slice(0, 1000),
      stderr: String(stderr ?? '').trim()
    });
  }

  if (status !== 0 || payload.error) {
    throw new HttpError(503, 'OCR_EXECUTION_FAILED', payload.error ?? 'OCR 识别失败', {
      stderr: String(stderr ?? '').trim(),
      type: payload.type ?? null
    });
  }

  return payload;
}

export function runDocumentOcr(payload, { persistedFilePath = null } = {}) {
  ensure(config.ocrEnabled, 503, 'OCR_DISABLED', 'OCR 功能未启用');
  ensure(
    !config.ocrPythonBin.includes('/') || existsSync(config.ocrPythonBin),
    503,
    'OCR_PYTHON_MISSING',
    `未找到 OCR Python 运行时：${config.ocrPythonBin}`
  );
  ensure(existsSync(config.ocrScriptPath), 503, 'OCR_SCRIPT_MISSING', `未找到 OCR 运行脚本：${config.ocrScriptPath}`);

  const temporaryFilePath = persistedFilePath ? null : writeTemporaryDocument(payload);
  const inputFilePath = persistedFilePath ?? temporaryFilePath;

  try {
    const result = spawnSync(
      config.ocrPythonBin,
      [config.ocrScriptPath],
      {
        env: buildOcrEnvironment(),
        input: JSON.stringify({
          filePath: inputFilePath,
          lang: config.ocrLanguage,
          ocrVersion: config.ocrVersion,
          reviewThreshold: config.ocrReviewConfidenceThreshold
        }),
        encoding: 'utf8',
        maxBuffer: config.ocrMaxBufferBytes,
        timeout: config.ocrTimeoutMs
      }
    );

    return parseRunnerOutput(result.stdout, result.stderr, result.status, result.error);
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }
    if (error?.code === 'ETIMEDOUT') {
      throw new HttpError(504, 'OCR_TIMEOUT', 'OCR 识别超时', { timeoutMs: config.ocrTimeoutMs });
    }
    throw new HttpError(503, 'OCR_UNAVAILABLE', 'OCR 服务启动失败', { details: error?.message ?? 'unknown error' });
  } finally {
    if (temporaryFilePath && existsSync(temporaryFilePath)) {
      rmSync(temporaryFilePath, { force: true });
    }
  }
}

export function hasOcrDocument(payload) {
  return Boolean(payload?.contentBase64);
}
