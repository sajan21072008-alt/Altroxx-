import crypto from 'node:crypto';
import { getNeonSql, isNeonConfigured } from './neonDb.js';

export interface ProvisionedApp {
  appId: string;
  name: string;
  kind: 'web' | 'android';
  packageName?: string | null;
}

export interface AppUserProfile {
  id: string;
  email: string;
  displayName: string;
  role: string;
}

export interface AppRecord {
  id: string;
  collection: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

let schemaInitialized = false;
let schemaPromise: Promise<void> | null = null;

export async function ensurePerAppSchema(): Promise<void> {
  if (schemaInitialized) return;
  const sql = getNeonSql();
  if (!sql) {
    throw new Error('Neon database is not configured.');
  }
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS altroxx_apps (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('web', 'android')),
          package_name TEXT,
          owner_subject TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS altroxx_app_users (
          id TEXT PRIMARY KEY,
          app_id TEXT NOT NULL REFERENCES altroxx_apps(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          display_name TEXT NOT NULL DEFAULT '',
          role TEXT NOT NULL DEFAULT 'user',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (app_id, email)
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS altroxx_app_sessions (
          token_hash TEXT PRIMARY KEY,
          app_id TEXT NOT NULL REFERENCES altroxx_apps(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES altroxx_app_users(id) ON DELETE CASCADE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS altroxx_app_records (
          id TEXT PRIMARY KEY,
          app_id TEXT NOT NULL REFERENCES altroxx_apps(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES altroxx_app_users(id) ON DELETE CASCADE,
          collection TEXT NOT NULL,
          data JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_altroxx_app_records_lookup
        ON altroxx_app_records (app_id, user_id, collection, created_at DESC)
      `;
      schemaInitialized = true;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

export function isValidAppId(appId: string): boolean {
  return /^app_[a-f0-9]{16,32}$/.test(appId);
}

export function isValidRecordId(recordId: string): boolean {
  return /^rec_[a-f0-9]{16,32}$/.test(recordId);
}

export function isValidCollection(collection: string): boolean {
  return /^[a-z][a-z0-9_-]{0,47}$/.test(collection);
}

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 5 || email.length > 160) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function validatePassword(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.length < 6 || raw.length > 128) return null;
  return raw;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const DUMMY_PASSWORD_SALT = '0123456789abcdef0123456789abcdef';
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
const MAX_FAILURE_BUCKETS = 5000;
const MAX_USERS_PER_APP = 500;
const MAX_RECORDS_PER_APP = 1000;
const MAX_JSON_DEPTH = 6;

const failedLoginBuckets = new Map<string, { count: number; lockedUntil: number; updatedAt: number }>();

function getLoginLockoutRemainingMs(key: string): number {
  const entry = failedLoginBuckets.get(key);
  if (!entry) return 0;
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return entry.lockedUntil - now;
  }
  if (now - entry.updatedAt > LOGIN_LOCKOUT_MS) {
    failedLoginBuckets.delete(key);
  }
  return 0;
}

function recordFailedLogin(key: string): void {
  const now = Date.now();
  if (failedLoginBuckets.size >= MAX_FAILURE_BUCKETS) {
    for (const [k, v] of failedLoginBuckets.entries()) {
      if (now - v.updatedAt > LOGIN_LOCKOUT_MS) failedLoginBuckets.delete(k);
      if (failedLoginBuckets.size < MAX_FAILURE_BUCKETS) break;
    }
    if (failedLoginBuckets.size >= MAX_FAILURE_BUCKETS) {
      const oldest = failedLoginBuckets.keys().next().value;
      if (oldest) failedLoginBuckets.delete(oldest);
    }
  }
  const existing = failedLoginBuckets.get(key);
  const nextCount = existing && now - existing.updatedAt <= LOGIN_LOCKOUT_MS ? existing.count + 1 : 1;
  failedLoginBuckets.set(key, {
    count: nextCount,
    lockedUntil: nextCount >= MAX_LOGIN_FAILURES ? now + LOGIN_LOCKOUT_MS : 0,
    updatedAt: now,
  });
}

function clearFailedLogin(key: string): void {
  failedLoginBuckets.delete(key);
}

function stripControlChars(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

export async function provisionAppBackend(params: {
  name: string;
  kind: 'web' | 'android';
  packageName?: string | null;
  ownerSubject?: string | null;
}): Promise<ProvisionedApp | null> {
  if (!isNeonConfigured()) return null;
  try {
    await ensurePerAppSchema();
    const sql = getNeonSql();
    if (!sql) return null;

    const appId = `app_${crypto.randomBytes(10).toString('hex')}`;
    const cleanName = params.name.trim().slice(0, 80) || 'Altroxx App';
    const cleanPkg = params.packageName ? params.packageName.trim().slice(0, 120) : null;
    const cleanOwner = params.ownerSubject ? params.ownerSubject.trim().slice(0, 120) : null;

    await sql`
      INSERT INTO altroxx_apps (id, name, kind, package_name, owner_subject)
      VALUES (${appId}, ${cleanName}, ${params.kind}, ${cleanPkg}, ${cleanOwner})
    `;

    return {
      appId,
      name: cleanName,
      kind: params.kind,
      packageName: cleanPkg,
    };
  } catch (err) {
    console.error('Failed to provision per-app backend:', err instanceof Error ? err.message : 'Unknown error');
    return null;
  }
}

export async function getAppMetadata(appId: string): Promise<ProvisionedApp | null> {
  if (!isValidAppId(appId) || !isNeonConfigured()) return null;
  try {
    await ensurePerAppSchema();
    const sql = getNeonSql();
    if (!sql) return null;
    const rows = await sql`
      SELECT id, name, kind, package_name
      FROM altroxx_apps
      WHERE id = ${appId}
      LIMIT 1
    `;
    const row = rows[0] as
      | { id: string; name: string; kind: 'web' | 'android'; package_name: string | null }
      | undefined;
    if (!row) return null;
    return {
      appId: row.id,
      name: row.name,
      kind: row.kind,
      packageName: row.package_name,
    };
  } catch {
    return null;
  }
}

export async function signupAppUser(params: {
  appId: string;
  email: unknown;
  password: unknown;
  displayName?: unknown;
}): Promise<
  | { ok: true; status: 201; token: string; user: AppUserProfile }
  | { ok: false; status: 400 | 404 | 409 | 503; error: string }
> {
  if (!isValidAppId(params.appId)) {
    return { ok: false, status: 400, error: 'Invalid app ID.' };
  }
  const email = normalizeEmail(params.email);
  if (!email) {
    return { ok: false, status: 400, error: 'Provide a valid email address.' };
  }
  const password = validatePassword(params.password);
  if (!password) {
    return { ok: false, status: 400, error: 'Password must be 6–128 characters.' };
  }
  const displayName =
    typeof params.displayName === 'string' && stripControlChars(params.displayName)
      ? stripControlChars(params.displayName).slice(0, 80)
      : email.split('@')[0];

  if (!isNeonConfigured()) {
    return { ok: false, status: 503, error: 'Database is not configured.' };
  }

  try {
    await ensurePerAppSchema();
    const sql = getNeonSql();
    if (!sql) {
      return { ok: false, status: 503, error: 'Database unavailable.' };
    }

    const appRows = await sql`SELECT id FROM altroxx_apps WHERE id = ${params.appId} LIMIT 1`;
    if (appRows.length === 0) {
      return { ok: false, status: 404, error: 'App workspace not found.' };
    }

    const userCountRows = await sql`
      SELECT COUNT(*)::int AS cnt FROM altroxx_app_users WHERE app_id = ${params.appId}
    `;
    const userCount = (userCountRows[0] as { cnt?: number } | undefined)?.cnt ?? 0;
    if (userCount >= MAX_USERS_PER_APP) {
      return { ok: false, status: 400, error: 'User limit reached for this app workspace.' };
    }

    const existing = await sql`
      SELECT id FROM altroxx_app_users
      WHERE app_id = ${params.appId} AND email = ${email}
      LIMIT 1
    `;
    if (existing.length > 0) {
      return { ok: false, status: 409, error: 'An account with this email already exists in this app.' };
    }

    const userId = `usr_${crypto.randomBytes(10).toString('hex')}`;
    const passwordHash = hashPassword(password);

    await sql`
      INSERT INTO altroxx_app_users (id, app_id, email, password_hash, display_name, role)
      VALUES (${userId}, ${params.appId}, ${email}, ${passwordHash}, ${displayName}, 'user')
    `;

    const token = `tok_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    await sql`
      DELETE FROM altroxx_app_sessions
      WHERE app_id = ${params.appId} AND expires_at <= NOW()
    `;
    await sql`
      INSERT INTO altroxx_app_sessions (token_hash, app_id, user_id, expires_at)
      VALUES (${tokenHash}, ${params.appId}, ${userId}, ${expiresAt})
    `;

    return {
      ok: true,
      status: 201,
      token,
      user: {
        id: userId,
        email,
        displayName,
        role: 'user',
      },
    };
  } catch (err) {
    console.error('Per-app signup error:', err instanceof Error ? err.message : 'Unknown error');
    return { ok: false, status: 503, error: 'Unable to create account right now.' };
  }
}

export async function loginAppUser(params: {
  appId: string;
  email: unknown;
  password: unknown;
}): Promise<
  | { ok: true; status: 200; token: string; user: AppUserProfile }
  | { ok: false; status: 400 | 401 | 404 | 429 | 503; error: string }
> {
  if (!isValidAppId(params.appId)) {
    return { ok: false, status: 400, error: 'Invalid app ID.' };
  }
  const email = normalizeEmail(params.email);
  const password = validatePassword(params.password);
  if (!email || !password) {
    return { ok: false, status: 400, error: 'Valid email and password are required.' };
  }

  const lockKey = `${params.appId}:${email}`;
  const remainingLockMs = getLoginLockoutRemainingMs(lockKey);
  if (remainingLockMs > 0) {
    const mins = Math.max(1, Math.ceil(remainingLockMs / 60_000));
    return {
      ok: false,
      status: 429,
      error: `Too many failed login attempts. Try again in ${mins} minute(s).`,
    };
  }

  if (!isNeonConfigured()) {
    return { ok: false, status: 503, error: 'Database is not configured.' };
  }

  try {
    await ensurePerAppSchema();
    const sql = getNeonSql();
    if (!sql) {
      return { ok: false, status: 503, error: 'Database unavailable.' };
    }

    const appRows = await sql`SELECT id FROM altroxx_apps WHERE id = ${params.appId} LIMIT 1`;
    if (appRows.length === 0) {
      return { ok: false, status: 404, error: 'App workspace not found.' };
    }

    const rows = await sql`
      SELECT id, email, password_hash, display_name, role
      FROM altroxx_app_users
      WHERE app_id = ${params.appId} AND email = ${email}
      LIMIT 1
    `;
    const row = rows[0] as
      | {
          id: string;
          email: string;
          password_hash: string;
          display_name: string;
          role: string;
        }
      | undefined;

    if (!row) {
      crypto.scryptSync(password, DUMMY_PASSWORD_SALT, 64);
      recordFailedLogin(lockKey);
      return { ok: false, status: 401, error: 'Invalid email or password.' };
    }

    if (!verifyPassword(password, row.password_hash)) {
      recordFailedLogin(lockKey);
      return { ok: false, status: 401, error: 'Invalid email or password.' };
    }

    clearFailedLogin(lockKey);

    const token = `tok_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    await sql`
      DELETE FROM altroxx_app_sessions
      WHERE app_id = ${params.appId} AND expires_at <= NOW()
    `;
    await sql`
      DELETE FROM altroxx_app_sessions
      WHERE token_hash IN (
        SELECT token_hash FROM altroxx_app_sessions
        WHERE app_id = ${params.appId} AND user_id = ${row.id}
        ORDER BY created_at DESC
        OFFSET 9
      )
    `;
    await sql`
      INSERT INTO altroxx_app_sessions (token_hash, app_id, user_id, expires_at)
      VALUES (${tokenHash}, ${params.appId}, ${row.id}, ${expiresAt})
    `;

    return {
      ok: true,
      status: 200,
      token,
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        role: row.role,
      },
    };
  } catch (err) {
    console.error('Per-app login error:', err instanceof Error ? err.message : 'Unknown error');
    return { ok: false, status: 503, error: 'Unable to log in right now.' };
  }
}

function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(tok_[a-f0-9]{24,64})$/i);
  return match ? match[1] : null;
}

export async function authenticateAppRequest(
  appId: string,
  authHeader?: string
): Promise<AppUserProfile | null> {
  if (!isValidAppId(appId) || !isNeonConfigured()) return null;
  const token = extractBearerToken(authHeader);
  if (!token) return null;

  try {
    await ensurePerAppSchema();
    const sql = getNeonSql();
    if (!sql) return null;
    const tokenHash = hashToken(token);

    const rows = await sql`
      SELECT u.id, u.email, u.display_name, u.role
      FROM altroxx_app_sessions s
      JOIN altroxx_app_users u ON u.id = s.user_id AND u.app_id = s.app_id
      WHERE s.token_hash = ${tokenHash}
        AND s.app_id = ${appId}
        AND s.expires_at > NOW()
      LIMIT 1
    `;
    const row = rows[0] as
      | { id: string; email: string; display_name: string; role: string }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
    };
  } catch {
    return null;
  }
}

export async function logoutAppSession(appId: string, authHeader?: string): Promise<void> {
  if (!isValidAppId(appId) || !isNeonConfigured()) return;
  const token = extractBearerToken(authHeader);
  if (!token) return;
  try {
    await ensurePerAppSchema();
    const sql = getNeonSql();
    if (!sql) return;
    await sql`
      DELETE FROM altroxx_app_sessions
      WHERE token_hash = ${hashToken(token)} AND app_id = ${appId}
    `;
  } catch {
    // ignore cleanup failures
  }
}

function checkJsonDepth(value: unknown, depth = 0): boolean {
  if (depth > MAX_JSON_DEPTH) return false;
  if (Array.isArray(value)) {
    if (value.length > 200) return false;
    return value.every((item) => checkJsonDepth(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 100) return false;
    return entries.every(([k, v]) => {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') return false;
      return checkJsonDepth(v, depth + 1);
    });
  }
  return true;
}

function validateRecordData(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!checkJsonDepth(raw, 0)) return null;
  try {
    const serialized = JSON.stringify(raw);
    if (serialized.length > 32_000) return null;
    return JSON.parse(serialized) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function listAppRecords(params: {
  appId: string;
  userId: string;
  collection: string;
}): Promise<{ ok: true; records: AppRecord[] } | { ok: false; status: 400 | 503; error: string }> {
  if (!isValidAppId(params.appId) || !isValidCollection(params.collection)) {
    return { ok: false, status: 400, error: 'Invalid app ID or collection name.' };
  }
  const sql = getNeonSql();
  if (!sql) return { ok: false, status: 503, error: 'Database unavailable.' };

  try {
    await ensurePerAppSchema();
    const rows = await sql`
      SELECT id, collection, data, created_at, updated_at
      FROM altroxx_app_records
      WHERE app_id = ${params.appId}
        AND user_id = ${params.userId}
        AND collection = ${params.collection}
      ORDER BY created_at DESC
      LIMIT 100
    `;
    const records: AppRecord[] = rows.map((r) => {
      const row = r as {
        id: string;
        collection: string;
        data: Record<string, unknown>;
        created_at: string;
        updated_at: string;
      };
      return {
        id: row.id,
        collection: row.collection,
        data: row.data,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      };
    });
    return { ok: true, records };
  } catch (err) {
    console.error('Per-app listRecords error:', err instanceof Error ? err.message : 'Unknown error');
    return { ok: false, status: 503, error: 'Unable to load records.' };
  }
}

export async function createAppRecord(params: {
  appId: string;
  userId: string;
  collection: string;
  data: unknown;
}): Promise<{ ok: true; record: AppRecord } | { ok: false; status: 400 | 503; error: string }> {
  if (!isValidAppId(params.appId) || !isValidCollection(params.collection)) {
    return { ok: false, status: 400, error: 'Invalid app ID or collection name.' };
  }
  const cleanData = validateRecordData(params.data);
  if (!cleanData) {
    return { ok: false, status: 400, error: 'Provide a valid JSON object under 32KB.' };
  }
  const sql = getNeonSql();
  if (!sql) return { ok: false, status: 503, error: 'Database unavailable.' };

  try {
    await ensurePerAppSchema();
    const countRows = await sql`
      SELECT COUNT(*)::int AS cnt FROM altroxx_app_records WHERE app_id = ${params.appId}
    `;
    const recordCount = (countRows[0] as { cnt?: number } | undefined)?.cnt ?? 0;
    if (recordCount >= MAX_RECORDS_PER_APP) {
      return { ok: false, status: 400, error: 'Record limit reached for this app workspace.' };
    }

    const recordId = `rec_${crypto.randomBytes(10).toString('hex')}`;
    const payloadJson = JSON.stringify(cleanData);

    const rows = await sql`
      INSERT INTO altroxx_app_records (id, app_id, user_id, collection, data)
      VALUES (${recordId}, ${params.appId}, ${params.userId}, ${params.collection}, ${payloadJson}::jsonb)
      RETURNING id, collection, data, created_at, updated_at
    `;
    const row = rows[0] as {
      id: string;
      collection: string;
      data: Record<string, unknown>;
      created_at: string;
      updated_at: string;
    };
    return {
      ok: true,
      record: {
        id: row.id,
        collection: row.collection,
        data: row.data,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      },
    };
  } catch (err) {
    console.error('Per-app createRecord error:', err instanceof Error ? err.message : 'Unknown error');
    return { ok: false, status: 503, error: 'Unable to save record.' };
  }
}

export async function updateAppRecord(params: {
  appId: string;
  userId: string;
  collection: string;
  recordId: string;
  data: unknown;
}): Promise<{ ok: true; record: AppRecord } | { ok: false; status: 400 | 404 | 503; error: string }> {
  if (
    !isValidAppId(params.appId) ||
    !isValidCollection(params.collection) ||
    !isValidRecordId(params.recordId)
  ) {
    return { ok: false, status: 400, error: 'Invalid record identifier.' };
  }
  const cleanData = validateRecordData(params.data);
  if (!cleanData) {
    return { ok: false, status: 400, error: 'Provide a valid JSON object under 32KB.' };
  }
  const sql = getNeonSql();
  if (!sql) return { ok: false, status: 503, error: 'Database unavailable.' };

  try {
    await ensurePerAppSchema();
    const payloadJson = JSON.stringify(cleanData);
    const rows = await sql`
      UPDATE altroxx_app_records
      SET data = ${payloadJson}::jsonb, updated_at = NOW()
      WHERE id = ${params.recordId}
        AND app_id = ${params.appId}
        AND user_id = ${params.userId}
        AND collection = ${params.collection}
      RETURNING id, collection, data, created_at, updated_at
    `;
    const row = rows[0] as
      | {
          id: string;
          collection: string;
          data: Record<string, unknown>;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) {
      return { ok: false, status: 404, error: 'Record not found.' };
    }
    return {
      ok: true,
      record: {
        id: row.id,
        collection: row.collection,
        data: row.data,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      },
    };
  } catch (err) {
    console.error('Per-app updateRecord error:', err instanceof Error ? err.message : 'Unknown error');
    return { ok: false, status: 503, error: 'Unable to update record.' };
  }
}

export async function deleteAppRecord(params: {
  appId: string;
  userId: string;
  collection: string;
  recordId: string;
}): Promise<{ ok: true } | { ok: false; status: 400 | 404 | 503; error: string }> {
  if (
    !isValidAppId(params.appId) ||
    !isValidCollection(params.collection) ||
    !isValidRecordId(params.recordId)
  ) {
    return { ok: false, status: 400, error: 'Invalid record identifier.' };
  }
  const sql = getNeonSql();
  if (!sql) return { ok: false, status: 503, error: 'Database unavailable.' };

  try {
    await ensurePerAppSchema();
    const rows = await sql`
      DELETE FROM altroxx_app_records
      WHERE id = ${params.recordId}
        AND app_id = ${params.appId}
        AND user_id = ${params.userId}
        AND collection = ${params.collection}
      RETURNING id
    `;
    if (rows.length === 0) {
      return { ok: false, status: 404, error: 'Record not found.' };
    }
    return { ok: true };
  } catch (err) {
    console.error('Per-app deleteRecord error:', err instanceof Error ? err.message : 'Unknown error');
    return { ok: false, status: 503, error: 'Unable to delete record.' };
  }
}
