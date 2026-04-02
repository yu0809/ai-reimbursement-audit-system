import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { config } from '../config.js';

const prefix = 'enc:v1:';

function makeIv(value) {
  return createHash('sha256').update(value).digest().subarray(0, 12);
}

export function encryptField(value) {
  if (value == null || value === '') {
    return value;
  }
  const plain = String(value);
  if (plain.startsWith(prefix)) {
    return plain;
  }
  const iv = makeIv(`${plain}:${config.serviceName}`);
  const cipher = createCipheriv('aes-256-gcm', config.encryptionKey, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${prefix}${Buffer.concat([iv, tag, encrypted]).toString('base64url')}`;
}

export function decryptField(value) {
  if (value == null || value === '') {
    return value;
  }
  const raw = String(value);
  if (!raw.startsWith(prefix)) {
    return raw;
  }
  const payload = Buffer.from(raw.slice(prefix.length), 'base64url');
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const encrypted = payload.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', config.encryptionKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export function hashOpaqueToken(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}
