import type express from 'express';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

function getRequestHostOrigin(req?: express.Request): string | null {
  if (!req) return null;
  const rawHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]
      : undefined) || req.get('host');
  if (!rawHost) return null;
  const cleanHost = rawHost.trim();
  if (!cleanHost || /[\s/\\@?#]/.test(cleanHost)) return null;
  const protoHeader =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0]?.trim().toLowerCase()
      : undefined;
  const protocol =
    protoHeader === 'https' || protoHeader === 'http'
      ? protoHeader
      : req.protocol === 'https'
        ? 'https'
        : 'http';
  try {
    return new URL(`${protocol}://${cleanHost}`).origin;
  } catch {
    return null;
  }
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  req?: express.Request
): boolean {
  if (!originHeader) return false;
  let normalizedOrigin: string;
  try {
    normalizedOrigin = new URL(originHeader).origin;
  } catch {
    return false;
  }
  if (normalizedOrigin === getExpectedOrigin()) return true;
  const hostOrigin = getRequestHostOrigin(req);
  return Boolean(hostOrigin && normalizedOrigin === hostOrigin);
}

export function resolveRequestOrigin(req?: express.Request): string {
  return getRequestHostOrigin(req) || getExpectedOrigin();
}
