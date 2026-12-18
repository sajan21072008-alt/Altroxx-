import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

function readDatabaseUrl(): string | null {
  const raw =
    process.env.DATABASE_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.DATABASE ||
    '';
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export function isNeonConfigured(): boolean {
  return Boolean(readDatabaseUrl());
}

let cachedUrl: string | null = null;
let cachedSql: NeonQueryFunction<false, false> | null = null;

export function getNeonSql(): NeonQueryFunction<false, false> | null {
  const url = readDatabaseUrl();
  if (!url) return null;

  if (cachedSql && cachedUrl === url) {
    return cachedSql;
  }

  cachedUrl = url;
  cachedSql = neon(url);
  return cachedSql;
}

export async function runParameterizedHealthQuery(): Promise<{
  connected: boolean;
  configured: boolean;
  serverTime?: string;
  error?: string;
}> {
  const sql = getNeonSql();
  if (!sql) {
    return {
      configured: false,
      connected: false,
      error: 'DATABASE_URL is not configured in Settings > Secrets.',
    };
  }

  try {
    const rows = await sql`SELECT NOW()::text AS server_time`;
    const first = rows[0] as { server_time?: string } | undefined;
    return {
      configured: true,
      connected: true,
      serverTime: first?.server_time,
    };
  } catch (err) {
    console.error('Neon database query failed:', err instanceof Error ? err.message : 'Unknown error');
    return {
      configured: true,
      connected: false,
      error: 'Unable to reach Neon database right now.',
    };
  }
}
