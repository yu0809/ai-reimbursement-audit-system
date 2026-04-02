function maskByRule(value, visiblePrefix, visibleSuffix) {
  const source = String(value ?? '');
  if (!source) {
    return source;
  }
  if (source.length <= visiblePrefix + visibleSuffix) {
    return '*'.repeat(source.length);
  }
  const middle = '*'.repeat(Math.max(4, source.length - visiblePrefix - visibleSuffix));
  return `${source.slice(0, visiblePrefix)}${middle}${source.slice(-visibleSuffix)}`;
}

export function maskPhone(value) {
  return value ? `${String(value).slice(0, 3)}****${String(value).slice(-4)}` : value;
}

export function maskEmail(value) {
  if (!value || !String(value).includes('@')) {
    return value;
  }
  const [name, domain] = String(value).split('@');
  return `${name.slice(0, 1)}***@${domain}`;
}

export function maskTaxNo(value) {
  return maskByRule(value, 4, 4);
}

export function maskBankNo(value) {
  return maskByRule(value, 0, 4);
}

export function maskName(value) {
  const source = String(value ?? '');
  if (source.length <= 1) {
    return source;
  }
  return `${source.slice(0, 1)}*`;
}

export function sanitizeSensitiveData(value) {
  if (value == null) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeSensitiveData(item));
  }
  if (typeof value !== 'object') {
    return value;
  }
  const masked = {};
  for (const [key, current] of Object.entries(value)) {
    const normalized = key.toLowerCase();
    if (normalized.includes('password')) {
      masked[key] = '***';
      continue;
    }
    if (normalized.includes('token') || normalized.includes('authorization')) {
      masked[key] = '***';
      continue;
    }
    if (normalized.includes('phone')) {
      masked[key] = maskPhone(current);
      continue;
    }
    if (normalized.includes('email')) {
      masked[key] = maskEmail(current);
      continue;
    }
    if (normalized.includes('taxno') || normalized.includes('tax_no')) {
      masked[key] = maskTaxNo(current);
      continue;
    }
    if (normalized.includes('bank')) {
      masked[key] = maskBankNo(current);
      continue;
    }
    masked[key] = sanitizeSensitiveData(current);
  }
  return masked;
}
