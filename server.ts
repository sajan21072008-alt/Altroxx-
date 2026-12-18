import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  createAltroxxGraph,
  type ClientMessage,
  type GraphStreamEvent,
  type ReasoningMode,
} from './server/altroxxGraph.js';
import {
  buildAndroidApk,
  getAndroidSdkStatus,
  getApkArtifact,
} from './server/androidSdkClient.js';
import {
  generateOpenRouterCompletion,
  isOpenRouterConfigured,
  type OpenRouterMessage,
} from './server/openrouterClient.js';
import {
  checkClerkConnection,
  createOptionalClerkMiddleware,
  getClerkPublicConfig,
  getVerifiedClerkUser,
  isClerkConfigured,
} from './server/clerkAuth.js';
import { isNeonConfigured, runParameterizedHealthQuery } from './server/neonDb.js';
import {
  authenticateAppRequest,
  createAppRecord,
  deleteAppRecord,
  getAppMetadata,
  listAppRecords,
  loginAppUser,
  logoutAppSession,
  signupAppUser,
  updateAppRecord,
} from './server/perAppBackend.js';
import { isAllowedRequestOrigin, resolveRequestOrigin } from './server/securityHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const altroxxGraph = createAltroxxGraph(ai);

interface ChatRequestBody {
  messages?: ClientMessage[];
  mode?: ReasoningMode;
  customInstruction?: string;
}

function resolveMode(mode: unknown): ReasoningMode {
  if (mode === 'instant' || mode === 'balanced' || mode === 'deep') {
    return mode;
  }
  return 'balanced';
}

function formatLlmError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (!process.env.GEMINI_API_KEY && !isOpenRouterConfigured()) {
    return {
      status: 500,
      message:
        'Neither GEMINI_API_KEY nor OPENROUTER_API_KEY is configured on the server. Please add one in Settings > Secrets.',
    };
  }
  if (
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('403') ||
    lower.includes('400')
  ) {
    return {
      status: 400,
      message:
        'API key validation failed. Please verify your LLM key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message:
        'Rate limit or quota reached for the current key. Please retry shortly.',
    };
  }
  return {
    status: 500,
    message: 'Unable to generate a response from altroxx right now. Please try again.',
  };
}

interface RateLimitBucket {
  timestamps: number[];
}

function createRateLimiter(options: { windowMs: number; maxRequests: number; name: string }) {
  const buckets = new Map<string, RateLimitBucket>();
  const MAX_BUCKETS = 2500;

  return (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const key = req.ip || req.socket.remoteAddress || 'unknown';

    if (buckets.size >= MAX_BUCKETS) {
      for (const [bucketKey, bucket] of buckets.entries()) {
        if (
          bucket.timestamps.length === 0 ||
          bucket.timestamps[bucket.timestamps.length - 1] <= cutoff
        ) {
          buckets.delete(bucketKey);
        }
        if (buckets.size < MAX_BUCKETS) break;
      }
      if (buckets.size >= MAX_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey) buckets.delete(oldestKey);
      }
    }

    const existing = buckets.get(key) ?? { timestamps: [] };
    existing.timestamps = existing.timestamps.filter((ts) => ts > cutoff);

    if (existing.timestamps.length >= options.maxRequests) {
      const oldestInWindow = existing.timestamps[0] ?? now;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldestInWindow + options.windowMs - now) / 1000)
      );
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests (${options.name}). Please retry in ${retryAfterSec}s.`,
      });
      return;
    }

    existing.timestamps.push(now);
    buckets.set(key, existing);
    next();
  };
}

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.path.startsWith('/apps/')) {
      const origin = req.headers.origin;
      if (origin === 'null') {
        res.setHeader('Access-Control-Allow-Origin', 'null');
      } else if (origin && isAllowedRequestOrigin(origin, req)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
      } else if (origin) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }
    if (req.headers.origin && !isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    next();
  });

  const optionalClerkMiddleware = createOptionalClerkMiddleware();
  app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/apps/')) {
      next();
      return;
    }
    optionalClerkMiddleware(req, res, next);
  });

  const smallJsonParser = express.json({ limit: '64kb' });
  const buildJsonParser = express.json({ limit: '256kb' });
  const chatJsonParser = express.json({ limit: '15mb' });

  app.use((req, res, next) => {
    if (req.path === '/api/chat/stream') {
      chatJsonParser(req, res, next);
      return;
    }
    if (req.path === '/api/android/build') {
      buildJsonParser(req, res, next);
      return;
    }
    smallJsonParser(req, res, next);
  });
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof SyntaxError && 'status' in err) {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      if (
        err &&
        typeof err === 'object' &&
        'type' in err &&
        (err as { type?: string }).type === 'entity.too.large'
      ) {
        res.status(413).json({ error: 'Request payload too large.' });
        return;
      }
      next(err);
    }
  );

  const authRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 10,
    name: 'auth',
  });
  const computeRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    name: 'compute',
  });
  const readRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 90,
    name: 'read',
  });

  app.get('/api/health', async (_req, res) => {
    const sdk = await getAndroidSdkStatus();
    res.json({
      ok: true,
      agent: 'altroxx',
      orchestration: 'langgraph',
      openrouter: isOpenRouterConfigured(),
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      clerk: isClerkConfigured(),
      neonDb: isNeonConfigured(),
      androidSdk: sdk.available,
      androidPlatform: sdk.platform,
      androidBuildTools: sdk.buildToolsVersion,
    });
  });

  app.get('/api/neon/status', readRateLimit, async (_req, res) => {
    const status = await runParameterizedHealthQuery();
    if (!status.configured) {
      res.status(503).json(status);
      return;
    }
    res.status(status.connected ? 200 : 502).json(status);
  });

  app.get('/api/clerk/config', readRateLimit, (_req, res) => {
    res.json(getClerkPublicConfig());
  });

  app.get('/api/clerk/status', readRateLimit, async (_req, res) => {
    const status = await checkClerkConnection();
    if (!status.configured) {
      res.status(503).json(status);
      return;
    }
    res.status(status.connected ? 200 : 502).json(status);
  });

  app.get('/api/clerk/me', readRateLimit, async (req, res) => {
    try {
      const result = await getVerifiedClerkUser(req);
      if (result.status === 'unconfigured') {
        res.status(503).json({
          authenticated: false,
          error:
            'Clerk is not configured yet. Add CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY in Settings > Secrets.',
        });
        return;
      }
      if (result.status === 'unauthenticated') {
        res.status(401).json({ authenticated: false, error: 'Unauthorized' });
        return;
      }
      res.json({ authenticated: true, user: result.user });
    } catch {
      res.status(500).json({ authenticated: false, error: 'Unable to verify Clerk session.' });
    }
  });

  app.get('/api/android/status', readRateLimit, async (_req, res) => {
    const status = await getAndroidSdkStatus();
    res.json({ ok: status.available, ...status });
  });

  app.get('/api/apps/:appId', readRateLimit, async (req, res) => {
    const appMeta = await getAppMetadata(req.params.appId);
    if (!appMeta) {
      res.status(404).json({ error: 'App workspace not found.' });
      return;
    }
    res.json({ ...appMeta, authEnabled: true, dbEnabled: true });
  });

  app.post('/api/apps/:appId/auth/signup', authRateLimit, async (req, res) => {
    const body = (req.body || {}) as {
      email?: unknown;
      password?: unknown;
      displayName?: unknown;
    };
    const result = await signupAppUser({
      appId: req.params.appId,
      email: body.email,
      password: body.password,
      displayName: body.displayName,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ token: result.token, user: result.user });
  });

  app.post('/api/apps/:appId/auth/login', authRateLimit, async (req, res) => {
    const body = (req.body || {}) as {
      email?: unknown;
      password?: unknown;
    };
    const result = await loginAppUser({
      appId: req.params.appId,
      email: body.email,
      password: body.password,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(200).json({ token: result.token, user: result.user });
  });

  app.post('/api/apps/:appId/auth/logout', computeRateLimit, async (req, res) => {
    await logoutAppSession(req.params.appId, req.get('authorization'));
    res.json({ ok: true });
  });

  app.get('/api/apps/:appId/auth/me', readRateLimit, async (req, res) => {
    const user = await authenticateAppRequest(req.params.appId, req.get('authorization'));
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.json({ user });
  });

  app.get('/api/apps/:appId/db/:collection', readRateLimit, async (req, res) => {
    const user = await authenticateAppRequest(req.params.appId, req.get('authorization'));
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const result = await listAppRecords({
      appId: req.params.appId,
      userId: user.id,
      collection: req.params.collection,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ records: result.records });
  });

  app.post('/api/apps/:appId/db/:collection', computeRateLimit, async (req, res) => {
    const user = await authenticateAppRequest(req.params.appId, req.get('authorization'));
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body || {}) as { data?: unknown };
    const payload =
      body && typeof body === 'object' && 'data' in body && body.data !== undefined
        ? body.data
        : req.body;
    const result = await createAppRecord({
      appId: req.params.appId,
      userId: user.id,
      collection: req.params.collection,
      data: payload,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ record: result.record });
  });

  app.patch('/api/apps/:appId/db/:collection/:recordId', computeRateLimit, async (req, res) => {
    const user = await authenticateAppRequest(req.params.appId, req.get('authorization'));
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body || {}) as { data?: unknown };
    const payload =
      body && typeof body === 'object' && 'data' in body && body.data !== undefined
        ? body.data
        : req.body;
    const result = await updateAppRecord({
      appId: req.params.appId,
      userId: user.id,
      collection: req.params.collection,
      recordId: req.params.recordId,
      data: payload,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ record: result.record });
  });

  app.delete('/api/apps/:appId/db/:collection/:recordId', computeRateLimit, async (req, res) => {
    const user = await authenticateAppRequest(req.params.appId, req.get('authorization'));
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const result = await deleteAppRecord({
      appId: req.params.appId,
      userId: user.id,
      collection: req.params.collection,
      recordId: req.params.recordId,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/android/build', computeRateLimit, async (req, res) => {
    const body = (req.body || {}) as {
      appName?: unknown;
      packageName?: unknown;
      javaSource?: unknown;
      layoutXml?: unknown;
      stringsXml?: unknown;
      manifestXml?: unknown;
      minSdk?: unknown;
      targetSdk?: unknown;
    };

    const appName = typeof body.appName === 'string' ? body.appName.trim() : 'Altroxx App';
    const packageName =
      typeof body.packageName === 'string' ? body.packageName.trim() : 'com.altroxx.app';
    const javaSource = typeof body.javaSource === 'string' ? body.javaSource : '';

    if (!javaSource.trim() || javaSource.length > 100_000) {
      res.status(400).json({
        error: 'Provide valid "javaSource" for MainActivity.java (max 100,000 chars).',
      });
      return;
    }

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    const result = await buildAndroidApk({
      appName,
      packageName,
      javaSource,
      layoutXml: typeof body.layoutXml === 'string' ? body.layoutXml : undefined,
      stringsXml: typeof body.stringsXml === 'string' ? body.stringsXml : undefined,
      manifestXml: typeof body.manifestXml === 'string' ? body.manifestXml : undefined,
      minSdk: typeof body.minSdk === 'number' ? body.minSdk : undefined,
      targetSdk: typeof body.targetSdk === 'number' ? body.targetSdk : undefined,
      signal: controller.signal,
    });

    if (!result.ok) {
      res.status(422).json(result);
      return;
    }

    res.status(201).json(result);
  });

  app.get('/api/android/apk/:id', readRateLimit, (req, res) => {
    const artifact = getApkArtifact(req.params.id);
    if (!artifact) {
      res.status(404).json({ error: 'APK artifact not found or expired.' });
      return;
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('X-Download-Options', 'noopen');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${artifact.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`
    );
    res.setHeader('Content-Length', String(artifact.buffer.length));
    res.send(artifact.buffer);
  });

  app.post('/api/openrouter/chat', computeRateLimit, async (req, res) => {
    const fetchSite = req.get('sec-fetch-site');
    if (
      req.headers.origin
        ? !isAllowedRequestOrigin(req.headers.origin, req)
        : fetchSite && fetchSite !== 'same-origin'
    ) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    if (!isOpenRouterConfigured()) {
      res.status(500).json({
        error:
          'OPENROUTER_API_KEY is not configured on the server. Please add it in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      messages?: unknown;
      model?: unknown;
    };
    const rawMsgs = Array.isArray(body.messages) ? body.messages : [];
    const messages: OpenRouterMessage[] = [];
    for (const m of rawMsgs.slice(-30)) {
      if (!m || typeof m !== 'object') continue;
      const role = (m as { role?: unknown }).role;
      const content = (m as { content?: unknown }).content;
      if (
        (role === 'system' || role === 'user' || role === 'assistant') &&
        typeof content === 'string' &&
        content.trim().length > 0
      ) {
        messages.push({ role, content: content.slice(0, 32_000) });
      }
    }
    if (messages.length === 0) {
      res.status(400).json({ error: 'Provide at least one valid chat message.' });
      return;
    }

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const result = await generateOpenRouterCompletion({
        messages,
        model: typeof body.model === 'string' ? body.model : undefined,
        signal: controller.signal,
      });
      if (!result.ok) {
        res.status(502).json({ error: result.error || 'OpenRouter request failed.' });
        return;
      }
      res.json(result);
    } catch {
      res.status(500).json({ error: 'Unable to reach OpenRouter right now.' });
    }
  });

  app.post('/api/chat/stream', computeRateLimit, async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }
    const body = req.body as ChatRequestBody;
    const messages = Array.isArray(body.messages) ? body.messages : [];

    const hasValidUserMsg = messages.some(
      (m) =>
        Boolean(m) &&
        typeof m === 'object' &&
        m.role === 'user' &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0
    );

    if (messages.length === 0 || messages.length > 60 || !hasValidUserMsg) {
      res.status(400).json({ error: 'Provide 1–60 messages including a valid user message.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY && !isOpenRouterConfigured()) {
      res.status(500).json({
        error:
          'Neither GEMINI_API_KEY nor OPENROUTER_API_KEY is configured on the server. Please add one in Settings > Secrets.',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        abortController.abort();
      }
    });

    const keepaliveTimer = setInterval(() => {
      if (!clientClosed && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 10_000);

    const writeEvent = (payload: GraphStreamEvent) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const mode = resolveMode(body.mode);
      const customInstruction =
        typeof body.customInstruction === 'string' ? body.customInstruction : '';

      const eventStream = await altroxxGraph.stream(
        {
          messages,
          mode,
          customInstruction,
          appBaseUrl: resolveRequestOrigin(req),
          intent: 'general',
          latestQuery: '',
          targetUrls: [],
          workflowQueue: [],
          provisionedAppId: '',
          provisionedApiBase: '',
          backendProvisionNotes: '',
          generatedHtml: '',
          generatedTitle: '',
          androidBuildNotes: '',
          contents: [],
          systemInstruction: '',
          model: 'gemini-3.5-flash-lite',
          validationError: null,
        },
        {
          streamMode: 'custom',
          recursionLimit: 25,
          signal: abortController.signal,
        }
      );

      let emittedDone = false;
      for await (const chunk of eventStream) {
        if (clientClosed) break;
        const event = chunk as GraphStreamEvent;
        if (event && typeof event === 'object' && 'type' in event) {
          if (event.type === 'done') {
            emittedDone = true;
          }
          writeEvent(event);
        }
      }

      if (!clientClosed && !abortController.signal.aborted && !emittedDone) {
        writeEvent({
          type: 'error',
          error: 'At least one valid message is required.',
          status: 400,
        });
      }

      if (!clientClosed) {
        res.end();
      }
    } catch (err) {
      if (!clientClosed && !abortController.signal.aborted) {
        const formatted = formatLlmError(err);
        writeEvent({ type: 'error', error: formatted.message, status: formatted.status });
        res.end();
      }
    } finally {
      clearInterval(keepaliveTimer);
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.use(
    (
      _err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      res.status(500).json({ error: 'Internal Server Error' });
    }
  );

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`altroxx server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start altroxx server:', err);
  process.exit(1);
});
