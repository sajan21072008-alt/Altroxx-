import {
  clerkMiddleware,
  createClerkClient,
  getAuth,
  type ClerkClient,
} from '@clerk/express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

function extractClerkKeyFromBlob(blob: string, prefix: 'pk_' | 'sk_'): string | null {
  const regex =
    prefix === 'pk_'
      ? /\bpk_(?:test|live)_[A-Za-z0-9_-]+?(?=CLERK_SECRET_KEY=|\s|$)/
      : /\bsk_(?:test|live)_[A-Za-z0-9_-]+/;
  const match = blob.match(regex);
  return match ? match[0].trim() : null;
}

function readPublishableKey(): string | null {
  const raw =
    process.env.CLERK_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||
    process.env.VITE_CLERK_PUBLISHABLE_KEY ||
    '';
  const trimmed = raw.trim();
  if (/^pk_(test|live)_/.test(trimmed)) return trimmed;

  const authBlob = (process.env.AUTH || process.env.CLERK_AUTH || '').trim();
  if (authBlob) {
    return extractClerkKeyFromBlob(authBlob, 'pk_');
  }
  return null;
}

function readSecretKey(): string | null {
  const trimmed = (process.env.CLERK_SECRET_KEY || '').trim();
  if (/^sk_(test|live)_/.test(trimmed)) return trimmed;

  const authBlob = (process.env.AUTH || process.env.CLERK_AUTH || '').trim();
  if (authBlob) {
    return extractClerkKeyFromBlob(authBlob, 'sk_');
  }
  return null;
}

export function isClerkConfigured(): boolean {
  return Boolean(readPublishableKey() && readSecretKey());
}

export function getClerkPublicConfig(): {
  configured: boolean;
  publishableKey: string | null;
} {
  const publishableKey = readPublishableKey();
  const secretKey = readSecretKey();
  const configured = Boolean(publishableKey && secretKey);
  return {
    configured,
    publishableKey: configured ? publishableKey : null,
  };
}

let cachedKeys: { publishableKey: string; secretKey: string } | null = null;
let cachedClient: ClerkClient | null = null;
let cachedMiddleware: RequestHandler | null = null;

function getClerkClientInstance(): {
  client: ClerkClient;
  publishableKey: string;
  secretKey: string;
} | null {
  const publishableKey = readPublishableKey();
  const secretKey = readSecretKey();
  if (!publishableKey || !secretKey) {
    return null;
  }

  if (
    cachedClient &&
    cachedKeys &&
    cachedKeys.publishableKey === publishableKey &&
    cachedKeys.secretKey === secretKey
  ) {
    return {
      client: cachedClient,
      publishableKey,
      secretKey,
    };
  }

  cachedKeys = { publishableKey, secretKey };
  cachedClient = createClerkClient({ publishableKey, secretKey });
  cachedMiddleware = clerkMiddleware({
    clerkClient: cachedClient,
    publishableKey,
    secretKey,
  });

  return {
    client: cachedClient,
    publishableKey,
    secretKey,
  };
}

export function createOptionalClerkMiddleware(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const instance = getClerkClientInstance();
    if (!instance || !cachedMiddleware) {
      next();
      return;
    }
    cachedMiddleware(req, res, next);
  };
}

export interface VerifiedClerkUser {
  id: string;
  email: string | null;
  fullName: string | null;
  imageUrl: string | null;
}

export async function getVerifiedClerkUser(
  req: Request
): Promise<
  | { status: 'unconfigured' }
  | { status: 'unauthenticated' }
  | { status: 'authenticated'; user: VerifiedClerkUser }
> {
  const instance = getClerkClientInstance();
  if (!instance) {
    return { status: 'unconfigured' };
  }

  const auth = getAuth(req);
  if (!auth.userId) {
    return { status: 'unauthenticated' };
  }

  const user = await instance.client.users.getUser(auth.userId);
  const primaryEmail =
    user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)?.emailAddress ??
    user.emailAddresses[0]?.emailAddress ??
    null;

  const fullName =
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
    user.username ||
    null;

  return {
    status: 'authenticated',
    user: {
      id: user.id,
      email: primaryEmail,
      fullName,
      imageUrl: user.imageUrl || null,
    },
  };
}

export async function checkClerkConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  userCount?: number;
  error?: string;
}> {
  const instance = getClerkClientInstance();
  if (!instance) {
    return {
      configured: false,
      connected: false,
      error: 'Clerk keys are not configured in Settings > Secrets.',
    };
  }

  try {
    const userCount = await instance.client.users.getCount();
    return {
      configured: true,
      connected: true,
      userCount,
    };
  } catch (err) {
    console.error('Clerk API check failed:', err instanceof Error ? err.message : 'Unknown error');
    return {
      configured: true,
      connected: false,
      error: 'Unable to authenticate with Clerk API using the configured secret.',
    };
  }
}
