import { HttpError } from './http.js';

const buckets = new Map();

function pruneBucket(bucket, windowMs, now) {
  bucket.timestamps = bucket.timestamps.filter((timestamp) => now - timestamp <= windowMs);
}

export function checkRateLimit({ key, maxRequests, windowMs, errorCode, message }) {
  const now = Date.now();
  const bucket = buckets.get(key) ?? { timestamps: [] };
  pruneBucket(bucket, windowMs, now);
  if (bucket.timestamps.length >= maxRequests) {
    throw new HttpError(429, errorCode, message, {
      retryAfterSeconds: Math.ceil(windowMs / 1000)
    });
  }
  bucket.timestamps.push(now);
  buckets.set(key, bucket);
}

export function resetRateLimitStore() {
  buckets.clear();
}
