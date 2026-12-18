import {
  Annotation,
  END,
  START,
  StateGraph,
  type LangGraphRunnableConfig,
} from '@langchain/langgraph';
import { type Content, type GoogleGenAI, type Part, Type } from '@google/genai';
import { buildAndroidApk, getAndroidSdkStatus } from './androidSdkClient.js';
import { isNeonConfigured } from './neonDb.js';
import {
  contentsToOpenRouterMessages,
  generateOpenRouterCompletion,
  getOpenRouterDefaultModel,
  isOpenRouterConfigured,
  streamOpenRouterCompletion,
} from './openrouterClient.js';
import { provisionAppBackend as createProvisionedApp } from './perAppBackend.js';
import { getAppUrl } from './securityHelpers.js';

export interface ClientAttachment {
  name: string;
  mimeType: string;
  data: string;
}

export interface ClientMessage {
  role: 'user' | 'model';
  content: string;
  attachments?: ClientAttachment[];
}

export type ReasoningMode = 'instant' | 'balanced' | 'deep';
export type PromptIntent =
  | 'live_website'
  | 'apk_build'
  | 'app_build'
  | 'architecture'
  | 'debugging'
  | 'comparison'
  | 'coding'
  | 'general';

export type ManagerStep =
  | 'provisionAppBackend'
  | 'liveWebsitePreview'
  | 'androidBuild';

export interface WebsitePreview {
  kind: 'html' | 'url';
  title: string;
  html?: string;
  url?: string;
}

export type GraphStreamEvent =
  | { type: 'status'; status: string; progress?: number }
  | { type: 'thought'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'preview'; preview: WebsitePreview }
  | { type: 'done'; model: string; intent: PromptIntent; progress?: number }
  | { type: 'error'; error: string; status: number };

function extractJsonObject<T>(raw: string): T | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();
  for (const candidate of [trimmed, unfenced]) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // try substring slicing next
    }
  }
  const firstBrace = unfenced.indexOf('{');
  const lastBrace = unfenced.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(unfenced.slice(firstBrace, lastBrace + 1)) as T;
    } catch {
      return null;
    }
  }
  return null;
}

function extractJsonStringField(raw: string, key: string): string | undefined {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const closedRegex = new RegExp(`"${escapedKey}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, 's');
  const match = raw.match(closedRegex);
  if (match?.[1]) {
    try {
      return JSON.parse(`"${match[1]}"`) as string;
    } catch {
      return match[1].replace(/\\([\\nt"r])/g, (_, ch: string) =>
        ch === 'n' ? '\n' : ch === 'r' ? '\r' : ch === 't' ? '\t' : ch
      );
    }
  }
  return undefined;
}

interface GeneratedAndroidSpec {
  appName?: string;
  packageName?: string;
  javaSource?: string;
  layoutXml?: string;
  previewHtml?: string;
}

function extractAndroidSpec(raw: string): GeneratedAndroidSpec | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const parsed = extractJsonObject<GeneratedAndroidSpec>(trimmed);
  if (parsed?.javaSource && parsed.javaSource.trim().length > 20) {
    return parsed;
  }

  // Fallback 1: partial/truncated JSON field recovery (e.g. truncated previewHtml at token limit)
  const recoveredJava = extractJsonStringField(trimmed, 'javaSource');
  if (recoveredJava && recoveredJava.trim().length > 20) {
    return {
      appName: extractJsonStringField(trimmed, 'appName'),
      packageName: extractJsonStringField(trimmed, 'packageName'),
      layoutXml: extractJsonStringField(trimmed, 'layoutXml'),
      javaSource: recoveredJava,
      previewHtml: extractJsonStringField(trimmed, 'previewHtml'),
    };
  }

  // Fallback 2: fenced ```java / ```xml / ```html blocks (including untagged fences)
  const javaFence =
    trimmed.match(/```java\s*\n([\s\S]*?)```/i)?.[1]?.trim() ||
    trimmed.match(/```\s*\n([\s\S]*?\bclass\s+[A-Za-z_][A-Za-z0-9_]*[\s\S]*?)```/i)?.[1]?.trim();
  if (javaFence && javaFence.length > 20) {
    const xmlFence =
      trimmed.match(/```xml\s*\n([\s\S]*?)```/i)?.[1]?.trim() ||
      trimmed.match(/```\s*\n(<\?xml[\s\S]*?|<[A-Za-z0-9_.]+Layout[\s\S]*?)```/i)?.[1]?.trim();
    const htmlFence = trimmed.match(/```html\s*\n([\s\S]*?)```/i)?.[1]?.trim();
    const pkgMatch = javaFence.match(/^\s*package\s+([a-z0-9_.]+);/m)?.[1];
    return {
      appName: extractJsonStringField(trimmed, 'appName') || 'Altroxx Android App',
      packageName: pkgMatch || 'com.altroxx.app',
      layoutXml: xmlFence,
      javaSource: javaFence,
      previewHtml: htmlFence,
    };
  }

  return null;
}

function extractHtmlDocument(raw: string): { title: string; html: string } {
  const trimmed = raw.trim();
  const parsed = extractJsonObject<{ title?: string; html?: string }>(trimmed);
  let html = '';
  let title = '';

  if (parsed && typeof parsed.html === 'string' && parsed.html.trim().length > 40) {
    html = parsed.html.trim();
    if (typeof parsed.title === 'string' && parsed.title.trim()) {
      title = parsed.title.trim().slice(0, 80);
    }
  } else {
    const fenceMatch = trimmed.match(/```html\s*\n([\s\S]*?)```/i);
    if (fenceMatch?.[1]) {
      html = fenceMatch[1].trim();
    } else {
      const docIdx = trimmed.search(/<!doctype\s+html|<html[\s>]/i);
      if (docIdx >= 0) {
        html = trimmed.slice(docIdx).replace(/```\s*$/i, '').trim();
      } else if (/<(?:div|main|section|style|h1|form|button)\b/i.test(trimmed)) {
        html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>App Preview</title></head><body>${trimmed}</body></html>`;
      }
    }
  }

  if (!title && html) {
    const titleMatch = html.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
    if (titleMatch?.[1]) title = titleMatch[1].trim();
  }

  return { title: title || 'Live Website', html };
}

const DEFAULT_SYSTEM_INSTRUCTION =
  'You are altroxx, managed by LangGraph orchestration. Give clear, structured, actionable answers with zero fluff. Format technical snippets in clean fenced code blocks and present comparisons in concise Markdown tables when helpful.';

const INTENT_GUIDANCE: Record<PromptIntent, string> = {
  live_website:
    'The live website is already rendered interactively below your reply. Summarize what is live in 1–2 short, plain-language sentences. NEVER include HTML, CSS, JavaScript, or any code blocks in your message.',
  apk_build:
    'Summarize the Android SDK Build Output provided in context cleanly. ONLY include the exact Markdown download link with NO spaces inside parentheses (e.g. [Download APK](/api/android/apk/<id>)) if Android SDK Build SUCCEEDED and provided an exact Download URL. If the build failed or SDK is unavailable, NEVER invent a /api/android/apk/ link. Keep it concise.',
  app_build:
    'Focus on practical product structure, user flow, clean architecture, and concrete next steps to ship the app.',
  architecture:
    'Lay out clear system boundaries, failure recovery, data flow, and trade-offs concisely.',
  debugging:
    'Identify the exact root cause, explain why it happens, and provide the minimal fix.',
  comparison:
    'Present a crisp Markdown comparison table across key criteria followed by a direct recommendation.',
  coding:
    'Provide clean, copy-ready TypeScript/code in fenced blocks with brief, high-signal explanations.',
  general:
    'Answer directly and concisely with clear structure.',
};

const MAX_MESSAGES = 60;
const MAX_MESSAGE_CHARS = 32000;
const MAX_ATTACHMENTS_PER_MSG = 4;
const MAX_ATTACHMENT_BASE64_CHARS = 8_000_000;
const MAX_CUSTOM_INSTRUCTION_CHARS = 4000;
const ALLOWED_MIME_PREFIXES = ['image/', 'text/', 'application/pdf', 'application/json'];

function isPrivateOrReservedIp(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();

  // Check IPv4 dotted quad (Node URL normalizes octal/hex/integer IPs to dotted quad)
  const ipv4Match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  // IPv6 loopback, unspecified, ULA (fc00::/7), link-local (fe80::/10), IPv4-mapped
  if (
    clean === '::' ||
    clean === '::1' ||
    clean.startsWith('fe80:') ||
    clean.startsWith('fc') ||
    clean.startsWith('fd') ||
    clean.startsWith('::ffff:')
  ) {
    return true;
  }

  return false;
}

function isSafePublicUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.arpa')
    ) {
      return false;
    }
    if (isPrivateOrReservedIp(host)) return false;
    return true;
  } catch {
    return false;
  }
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
  return [...new Set(matches)].slice(0, 3);
}

function inferIntent(text: string): PromptIntent {
  const lower = text.toLowerCase();
  const urls = extractUrls(text).filter(isSafePublicUrl);

  if (
    urls.length > 0 &&
    /\b(live|show|open|view|preview|website|site|visit|browse|display)\b/.test(lower)
  ) {
    return 'live_website';
  }
  if (
    /\b(build|create|make|compile|generate|design|ship)\b.*\b(apk|android\s+app|android\s+apk|android)\b/.test(
      lower
    ) ||
    /\b(apk|android\s+sdk)\b/.test(lower)
  ) {
    return 'apk_build';
  }
  if (
    /\b(show|open|render|preview|display)\b.*\b(live|website|web\s*page|web\s*app|site|preview)\b/.test(
      lower
    ) ||
    /\blive\s*(website|web\s*page|web\s*app|site|preview)\b/.test(lower) ||
    /\b(build|create|make|design)\b.*\b(website|web\s*page|web\s*app|landing\s*page|portfolio)\b/.test(
      lower
    )
  ) {
    return 'live_website';
  }
  if (/\b(debug|bug|error|fix|stale|race condition|crash|exception|traceback|stack\s*trace)\b/.test(lower)) {
    return 'debugging';
  }
  if (/\b(compare|vs\.?|versus|difference between|trade-?off)\b/.test(lower)) {
    return 'comparison';
  }
  if (/\b(architect|architecture|sse|streaming|pipeline|scale|database|schema)\b/.test(lower)) {
    return 'architecture';
  }
  if (/\b(build|create|app|screen|page|website|dashboard|feature)\b/.test(lower)) {
    return 'app_build';
  }
  if (/\b(code|function|react|typescript|sql|api|hook|endpoint|script)\b/.test(lower)) {
    return 'coding';
  }
  return 'general';
}

function isAllowedMimeType(mimeType: string): boolean {
  const clean = mimeType.trim().toLowerCase();
  return ALLOWED_MIME_PREFIXES.some((prefix) => clean.startsWith(prefix));
}

function needsBackendFeatures(text: string): boolean {
  return /\b(auth|authentication|login|log\s*in|sign\s*in|sign\s*up|signup|register|account|user|users|database|db|postgres|neon|save|persist|storage|crud|notes?|todo|tasks?|tracker|inventory|dashboard|booking|store|cart|profile|session)\b/i.test(
    text
  );
}

const AltroxxState = Annotation.Root({
  messages: Annotation<ClientMessage[]>(),
  mode: Annotation<ReasoningMode>(),
  customInstruction: Annotation<string>(),
  appBaseUrl: Annotation<string>(),
  intent: Annotation<PromptIntent>(),
  latestQuery: Annotation<string>(),
  targetUrls: Annotation<string[]>(),
  workflowQueue: Annotation<ManagerStep[]>(),
  provisionedAppId: Annotation<string>(),
  provisionedApiBase: Annotation<string>(),
  backendProvisionNotes: Annotation<string>(),
  generatedHtml: Annotation<string>(),
  generatedTitle: Annotation<string>(),
  androidBuildNotes: Annotation<string>(),
  contents: Annotation<Content[]>(),
  systemInstruction: Annotation<string>(),
  model: Annotation<string>(),
  validationError: Annotation<string | null>(),
});

export function createAltroxxGraph(ai: GoogleGenAI) {
  const emit = (config: LangGraphRunnableConfig, event: GraphStreamEvent) => {
    config.writer?.(event);
  };

  const analyzePrompt = async (
    state: typeof AltroxxState.State,
    config: LangGraphRunnableConfig
  ) => {
    if (config.signal?.aborted) {
      return { validationError: 'Request aborted.' };
    }

    emit(config, {
      type: 'status',
      status: 'LangGraph planning...',
      progress: 8,
    });

    const rawMessages = Array.isArray(state.messages) ? state.messages : [];
    const sanitizedMessages: ClientMessage[] = [];
    for (const m of rawMessages.slice(-MAX_MESSAGES)) {
      if (
        !m ||
        typeof m !== 'object' ||
        (m.role !== 'user' && m.role !== 'model') ||
        typeof m.content !== 'string'
      ) {
        continue;
      }
      const trimmedContent = m.content.slice(0, MAX_MESSAGE_CHARS);
      const validAttachments: ClientAttachment[] = [];
      if (Array.isArray(m.attachments)) {
        for (const att of m.attachments.slice(0, MAX_ATTACHMENTS_PER_MSG)) {
          if (
            att &&
            typeof att.data === 'string' &&
            typeof att.mimeType === 'string' &&
            att.data.length > 0 &&
            att.data.length <= MAX_ATTACHMENT_BASE64_CHARS &&
            /^[A-Za-z0-9+/=]+$/.test(att.data) &&
            isAllowedMimeType(att.mimeType)
          ) {
            validAttachments.push({
              name: typeof att.name === 'string' ? att.name.slice(0, 120) : 'attachment',
              mimeType: att.mimeType.trim().slice(0, 80),
              data: att.data,
            });
          }
        }
      }
      if (!trimmedContent.trim() && validAttachments.length === 0) {
        continue;
      }
      sanitizedMessages.push({
        role: m.role,
        content: trimmedContent,
        ...(validAttachments.length > 0 ? { attachments: validAttachments } : {}),
      });
    }

    const latestUserMsg =
      [...sanitizedMessages].reverse().find((m) => m.role === 'user')?.content ?? '';
    if (sanitizedMessages.length === 0 || !latestUserMsg.trim()) {
      return {
        validationError: 'At least one valid user message is required.',
      };
    }

    const intent = inferIntent(latestUserMsg);
    const targetUrls = extractUrls(latestUserMsg).filter(isSafePublicUrl);
    const isStatusOnlyQuery =
      /\b(status|check|version|installed|verify)\b/i.test(latestUserMsg) &&
      !/\b(build|create|make|compile|generate)\b/i.test(latestUserMsg);
    const shouldProvision =
      isNeonConfigured() &&
      needsBackendFeatures(latestUserMsg) &&
      ((intent === 'live_website' && targetUrls.length === 0) ||
        (intent === 'apk_build' && !isStatusOnlyQuery));

    const workflowQueue: ManagerStep[] =
      intent === 'live_website'
        ? shouldProvision
          ? ['provisionAppBackend', 'liveWebsitePreview']
          : ['liveWebsitePreview']
        : intent === 'apk_build'
          ? shouldProvision
            ? ['provisionAppBackend', 'androidBuild']
            : ['androidBuild']
          : [];

    if (workflowQueue.length > 0) {
      emit(config, {
        type: 'thought',
        text: `- **LangGraph** — Orchestrating ${intent} (${workflowQueue.join(' -> ')})\n`,
      });
    }

    return {
      messages: sanitizedMessages,
      intent,
      latestQuery: latestUserMsg,
      targetUrls,
      workflowQueue,
      provisionedAppId: '',
      provisionedApiBase: '',
      backendProvisionNotes: '',
      generatedHtml: '',
      generatedTitle: '',
      androidBuildNotes: '',
      validationError: null,
    };
  };

  const dispatchNextStep = (state: typeof AltroxxState.State) => {
    if (state.validationError) return END;
    const next = state.workflowQueue?.[0];
    return next ?? 'prepareContext';
  };

  const provisionAppBackendNode = async (
    state: typeof AltroxxState.State,
    config: LangGraphRunnableConfig
  ) => {
    const queue = (state.workflowQueue ?? []).slice(1);
    if (config.signal?.aborted || !isNeonConfigured()) {
      return { workflowQueue: queue };
    }

    emit(config, {
      type: 'status',
      status: 'Provisioning app auth & database...',
      progress: 16,
    });

    const kind: 'web' | 'android' = state.intent === 'apk_build' ? 'android' : 'web';
    const rawName = state.latestQuery
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'Altroxx App';

    const provisioned = await createProvisionedApp({
      name: rawName,
      kind,
    });

    if (!provisioned) {
      return { workflowQueue: queue };
    }

    const rawBase = (state.appBaseUrl || getAppUrl()).replace(/\/+$/, '');
    const base =
      kind === 'android' && /^https:\/\/ais-dev-/i.test(rawBase)
        ? rawBase.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-')
        : rawBase;
    const apiBase = `${base}/api/apps/${provisioned.appId}`;

    emit(config, {
      type: 'thought',
      text: `- **Per-App Backend** — Provisioned isolated Auth & Neon DB (\`${provisioned.appId}\`)\n`,
    });

    return {
      workflowQueue: queue,
      provisionedAppId: provisioned.appId,
      provisionedApiBase: apiBase,
      backendProvisionNotes: [
        `Provisioned Per-App Auth & Neon PostgreSQL Backend:`,
        `- App ID: ${provisioned.appId}`,
        `- API Base URL: ${apiBase}`,
        `- Auth Endpoints: POST ${apiBase}/auth/signup, POST ${apiBase}/auth/login, POST ${apiBase}/auth/logout, GET ${apiBase}/auth/me`,
        `- Database Endpoints: GET/POST ${apiBase}/db/<collection>, PATCH/DELETE ${apiBase}/db/<collection>/:id`,
        kind === 'android' && /^https:\/\/ais-dev-/i.test(rawBase)
          ? '- Cloud Note: External phones connect to the public Shared URL once published; the APK also falls back automatically to encrypted/salted on-device SQLite when offline or unpublished.'
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  };

  const androidBuild = async (
    state: typeof AltroxxState.State,
    config: LangGraphRunnableConfig
  ) => {
    const queue = (state.workflowQueue ?? []).slice(1);
    if (config.signal?.aborted) {
      return { workflowQueue: queue };
    }

    const sdkStatus = await getAndroidSdkStatus();
    if (!sdkStatus.available) {
      emit(config, {
        type: 'thought',
        text: '- **Android SDK** — SDK tools unavailable on server\n',
      });
      return {
        workflowQueue: queue,
        androidBuildNotes: 'Android SDK is not currently installed or configured on the server.',
      };
    }

    if (
      /\b(status|check|version|installed|verify)\b/i.test(state.latestQuery) &&
      !/\b(build|create|make|compile|generate)\b/i.test(state.latestQuery)
    ) {
      emit(config, {
        type: 'thought',
        text: `- **Android SDK** — Verified ${sdkStatus.platform} & Build Tools ${sdkStatus.buildToolsVersion}\n`,
      });
      return {
        workflowQueue: queue,
        androidBuildNotes: `Android SDK Status:\n- SDK Root: ${sdkStatus.sdkRoot}\n- Platform: ${sdkStatus.platform}\n- Build Tools: ${sdkStatus.buildToolsVersion}\n- Java: ${sdkStatus.javaVersion}\n- Keystore Ready: ${sdkStatus.keystoreReady}`,
      };
    }

    emit(config, {
      type: 'status',
      status: 'Generating Android app code...',
      progress: 25,
    });

    const generateSpec = async (
      compilerError?: string,
      previousSpec?: GeneratedAndroidSpec
    ): Promise<GeneratedAndroidSpec | null> => {
      const fixSection = compilerError
        ? `\n\nPREVIOUS COMPILATION FAILED WITH ERROR:\n${compilerError.slice(0, 1800)}${
            previousSpec?.javaSource
              ? `\n\nPREVIOUS MainActivity.java:\n${previousSpec.javaSource.slice(0, 6000)}`
              : ''
          }${
            previousSpec?.layoutXml
              ? `\n\nPREVIOUS activity_main.xml:\n${previousSpec.layoutXml.slice(0, 3000)}`
              : ''
          }\nFix the exact Java or XML compiler error cleanly and return complete fixed JSON.`
        : '';

      const backendWiringSection =
        state.provisionedApiBase && needsBackendFeatures(state.latestQuery)
          ? `\n\nLIVE PER-APP BACKEND API (Neon PostgreSQL + Auth — ALREADY PROVISIONED):
Base URL: ${state.provisionedApiBase}
- Manifest ALREADY grants android.permission.INTERNET.
- Implement real HTTP calls using java.net.HttpURLConnection on Executors.newSingleThreadExecutor() + Handler(Looper.getMainLooper()) + org.json.JSONObject / JSONArray:
  * Sign up: POST ${state.provisionedApiBase}/auth/signup with JSON {"email","password","displayName"} -> returns {"token","user"}
  * Log in: POST ${state.provisionedApiBase}/auth/login with JSON {"email","password"} -> returns {"token","user"}
  * Save record: POST ${state.provisionedApiBase}/db/items with header "Authorization: Bearer <token>" and JSON {"data":{...}}
  * Load records: GET ${state.provisionedApiBase}/db/items with header "Authorization: Bearer <token>"
  * Delete record: DELETE ${state.provisionedApiBase}/db/items/<id> with header "Authorization: Bearer <token>"
- CRITICAL NON-JSON / PROXY / OFFLINE SAFETY + LOCAL SQLITE FALLBACK:
  * NEVER pass raw HTTP response strings directly to new JSONObject(resp) without first checking resp != null && resp.trim().startsWith("{")! If the remote server returns HTML (like "<!doctype" from a 404/auth proxy before publishing) or throws an IOException, DO NOT show an HTML/JSON parse error!
  * Instead, automatically fall back to a compact inner android.database.sqlite.SQLiteOpenHelper class storing local users (email + salted SHA-256 hash using java.security.MessageDigest & SecureRandom) and local items/records so Sign Up, Login, and app data saving work 100% reliably on the phone even offline or before publishing!
  * Check password length >= 6 before signup/login, switch from Auth container to Main App container immediately upon auth success, and provide a working Sign Out button.`
          : '';

      const specPrompt = `Create a real, compilable Android native application using ONLY the standard Android framework SDK (API 35, android.app.Activity, android.os.*, android.view.*, android.widget.*, android.graphics.*, android.database.sqlite.*, java.security.*, java.net.HttpURLConnection, org.json.* — NO androidx, NO AppCompat, NO Jetpack Compose, NO external dependencies).

User Request:
${state.latestQuery.slice(0, 2000)}${backendWiringSection}${fixSection}

Return ONLY valid JSON (no markdown fences) with these keys:
- "appName": short title (e.g. "Smart Counter")
- "packageName": valid lowercase Java package (e.g. "com.altroxx.counter")
- "layoutXml": valid Android XML layout for res/layout/activity_main.xml using standard Views (LinearLayout, ScrollView, TextView, Button, EditText). Include xmlns:android="http://schemas.android.com/apk/res/android" and android:fitsSystemWindows="true" and android:padding="20dp" on the root layout so content never collides with the status bar or camera notch. Give EditText fields explicit high-contrast styling (android:textColor="#111827", android:textColorHint="#6B7280", android:background="#F3F4F6", android:padding="12dp"). Do NOT use ConstraintLayout or androidx tags.
- "javaSource": complete valid public class MainActivity extending android.app.Activity calling setContentView(R.layout.activity_main) implementing ALL requested app features (never just a stub) with interactive event listeners. Import R via "<packageName>.R;" and include ALL required imports. Wrap all network/JSON/SQLite work in try { ... } catch (Exception e) { ... }, and assign final variables BEFORE passing into handler.post(() -> ...) lambdas (never call throwing methods inside lambdas). Keep MainActivity clean and concise (under 280 lines).
- "previewHtml": compact HTML5 mobile screen preview (max 1800 chars, designed for 360x640 mobile viewport) showing the Android app UI interactively.`;

      if (isOpenRouterConfigured() && !config.signal?.aborted) {
        let streamedChars = 0;
        let lastCodePct = 26;
        const orRes = await streamOpenRouterCompletion({
          messages: [{ role: 'user', content: specPrompt }],
          maxTokens: 8192,
          firstTokenTimeoutMs: 18_000,
          timeoutMs: 75_000,
          signal: config.signal,
          onDelta: (chunk) => {
            streamedChars += chunk.length;
            const nextPct = Math.min(50, 26 + Math.floor(streamedChars / 350));
            if (nextPct > lastCodePct) {
              lastCodePct = nextPct;
              emit(config, {
                type: 'status',
                status: 'Generating Android app code...',
                progress: nextPct,
              });
            }
          },
        });
        if (orRes.ok && orRes.text) {
          const parsed = extractAndroidSpec(orRes.text);
          if (parsed?.javaSource) return parsed;
          console.warn(
            `Android codegen OpenRouter output unparseable (model=${orRes.model || 'unknown'}, len=${orRes.text.length})`
          );
        } else if (orRes.error) {
          console.warn('Android codegen OpenRouter failed:', orRes.error);
        }
      }

      if (process.env.GEMINI_API_KEY?.trim()) {
        const geminiModels = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
        for (const candidateModel of geminiModels) {
          if (config.signal?.aborted) break;
          emit(config, {
            type: 'status',
            status: 'Generating Android sources...',
            progress: 40,
          });
          for (const useSchema of [true, false]) {
            if (config.signal?.aborted) break;
            try {
              const genRes = await ai.models.generateContent({
                model: candidateModel,
                contents: specPrompt,
                config: useSchema
                  ? {
                      maxOutputTokens: 8192,
                      responseMimeType: 'application/json',
                      responseSchema: {
                        type: Type.OBJECT,
                        properties: {
                          appName: { type: Type.STRING },
                          packageName: { type: Type.STRING },
                          layoutXml: { type: Type.STRING },
                          javaSource: { type: Type.STRING },
                          previewHtml: { type: Type.STRING },
                        },
                        required: ['appName', 'packageName', 'layoutXml', 'javaSource'],
                      },
                    }
                  : {
                      maxOutputTokens: 8192,
                    },
              });
              const parsed = extractAndroidSpec(genRes.text?.trim() || '');
              if (parsed?.javaSource) return parsed;
            } catch (err) {
              console.warn(
                `Android codegen Gemini (${candidateModel}, schema=${useSchema}) failed:`,
                err instanceof Error ? err.message : 'Unknown error'
              );
              // Break inner loop on 503/rate-limit so we advance directly to the next model
              const msg = err instanceof Error ? err.message : '';
              if (/503|429|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(msg)) break;
            }
          }
        }
      }
      return null;
    };

    let spec = await generateSpec();
    if (!spec || !spec.javaSource) {
      emit(config, {
        type: 'thought',
        text: '- **Android SDK** — Code generator failed to produce compilable Java/XML sources\n',
      });
      return {
        workflowQueue: queue,
        androidBuildNotes:
          'Failed to generate valid Android Java/XML sources from the AI model. Please retry or simplify the prompt.',
      };
    }

    emit(config, {
      type: 'status',
      status: 'Compiling APK with Android SDK...',
      progress: 55,
    });

    let buildResult = await buildAndroidApk({
      appName: spec.appName || 'Altroxx Android App',
      packageName: spec.packageName || 'com.altroxx.app',
      javaSource: spec.javaSource,
      layoutXml: spec.layoutXml,
      signal: config.signal,
    });

    for (let fixAttempt = 0; fixAttempt < 2 && !buildResult.ok && buildResult.error && !config.signal?.aborted; fixAttempt++) {
      emit(config, {
        type: 'thought',
        text: `- **Android SDK** — Fixing compile issue & rebuilding APK (attempt ${fixAttempt + 1})...\n`,
      });
      const fixedSpec = await generateSpec(buildResult.error, spec);
      if (!fixedSpec?.javaSource) break;
      spec = fixedSpec;
      buildResult = await buildAndroidApk({
        appName: fixedSpec.appName || 'Altroxx Android App',
        packageName: fixedSpec.packageName || 'com.altroxx.app',
        javaSource: fixedSpec.javaSource,
        layoutXml: fixedSpec.layoutXml,
        signal: config.signal,
      });
    }

    if (spec.previewHtml && spec.previewHtml.trim().length > 40) {
      const extracted = extractHtmlDocument(spec.previewHtml);
      if (extracted.html) {
        emit(config, {
          type: 'preview',
          preview: {
            kind: 'html',
            title: buildResult.appName,
            html: extracted.html.slice(0, 120_000),
          },
        });
      }
    }

    if (buildResult.ok) {
      emit(config, {
        type: 'thought',
        text: `- **Android SDK** — Compiled & signed ${buildResult.fileName} (${buildResult.sizeBytes} bytes, ${buildResult.buildTimeMs}ms)\n`,
      });
      return {
        workflowQueue: queue,
        generatedTitle: buildResult.appName,
        androidBuildNotes: [
          'Android SDK Build SUCCEEDED:',
          `- App Name: ${buildResult.appName}`,
          `- Package Name: ${buildResult.packageName}`,
          `- File Name: ${buildResult.fileName}`,
          `- Download URL: ${buildResult.downloadPath}`,
          `- APK Size: ${buildResult.sizeBytes} bytes`,
          `- Signed & Verified: ${buildResult.verified ? 'YES (debug keystore)' : 'NO'}`,
          `- Build Time: ${buildResult.buildTimeMs} ms`,
          buildResult.badgingSummary ? `- Badging: ${buildResult.badgingSummary}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    emit(config, {
      type: 'thought',
      text: `- **Android SDK** — Compilation error occurred\n`,
    });
    return {
      workflowQueue: queue,
      androidBuildNotes: `Android SDK Build FAILED:\n${buildResult.error || 'Unknown error'}`,
    };
  };

  const liveWebsitePreview = async (
    state: typeof AltroxxState.State,
    config: LangGraphRunnableConfig
  ) => {
    const queue = (state.workflowQueue ?? []).slice(1);
    if (config.signal?.aborted) {
      return { workflowQueue: queue };
    }

    const targetUrl = state.targetUrls[0];
    if (targetUrl && isSafePublicUrl(targetUrl)) {
      const hostname = (() => {
        try {
          return new URL(targetUrl).hostname;
        } catch {
          return targetUrl;
        }
      })();

      emit(config, {
        type: 'preview',
        preview: {
          kind: 'url',
          title: hostname,
          url: targetUrl,
        },
      });
      emit(config, {
        type: 'thought',
        text: `- **Live Website** — Loaded ${targetUrl}\n`,
      });
      return {
        workflowQueue: queue,
        generatedTitle: hostname,
      };
    }

    emit(config, {
      type: 'status',
      status: 'Building live website...',
      progress: 35,
    });

    const recentContext = state.messages
      .slice(-4)
      .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 3500)}`)
      .join('\n\n');

    const backendSection = state.provisionedApiBase
      ? needsBackendFeatures(state.latestQuery)
        ? `\nLIVE PER-APP AUTH & NEON DATABASE API (MUST WIRE REAL FETCH CALLS):
Use this exact API_BASE constant in <script>:
const API_BASE = ${JSON.stringify(state.provisionedApiBase)};
Endpoints (keep token in a JS variable let authToken = null; NEVER use localStorage/sessionStorage or window.alert):
- Signup: fetch(API_BASE + '/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, displayName }) }) -> { token, user }
- Login: fetch(API_BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }) -> { token, user }
- Logout: fetch(API_BASE + '/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + authToken } })
- List records: fetch(API_BASE + '/db/items', { headers: { Authorization: 'Bearer ' + authToken } }) -> { records: [{ id, data, createdAt }] }
- Create record: fetch(API_BASE + '/db/items', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken }, body: JSON.stringify({ data: {...} }) }) -> { record }
- Update record: fetch(API_BASE + '/db/items/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken }, body: JSON.stringify({ data: {...} }) })
- Delete record: fetch(API_BASE + '/db/items/' + id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + authToken } })
Build a crisp Sign In / Sign Up view when signed out, and once authenticated show the user's real saved records loaded from Neon PostgreSQL with add/delete controls and Sign Out.`
        : `\nOptional Per-App Backend API available if the app includes accounts or data saving: const API_BASE = ${JSON.stringify(state.provisionedApiBase)}; (POST /auth/signup, POST /auth/login, GET/POST/DELETE /db/items with Bearer token in memory).`
      : '';

    const promptText = `Generate a complete, modern, responsive, interactive standalone HTML5 website for the user's request.
Use conversation context if they refer to an earlier app or topic.

Conversation:
${recentContext}${backendSection}

Design rules:
- Mobile-first compact layout: design primarily for a 320px–390px phone screen and ~260px preview height with ZERO horizontal overflow and minimal vertical scrolling.
- Never use min-height: 100vh or giant hero spacing. Use compact padding (8px–12px), concise headings, and crisp touch-friendly controls that fit comfortably above the fold on mobile.
- Include <!doctype html>, <html lang="en">, <meta name="viewport" content="width=device-width, initial-scale=1.0">, <title>, and semantic <main>/<h1> landmarks.
- Use cohesive styling with embedded <style> and vanilla <script> (no external CDN scripts required). Never call alert() or confirm().`;

    let title = 'Live Website';
    let html = '';

    if (isOpenRouterConfigured() && !config.signal?.aborted) {
      const orRes = await generateOpenRouterCompletion({
        messages: [
          {
            role: 'user',
            content: `${promptText}\n\nReturn ONLY the complete raw HTML5 document starting with <!doctype html> and ending with </html>. Include a concise <title> inside <head>. Do NOT add markdown explanations.`,
          },
        ],
        jsonMode: false,
        maxTokens: 6144,
        timeoutMs: 40_000,
        signal: config.signal,
      });
      if (orRes.ok && orRes.text) {
        const extracted = extractHtmlDocument(orRes.text);
        title = extracted.title;
        html = extracted.html;
        if (html.length > 40) {
          const finalHtml = html.slice(0, 120_000);
          emit(config, {
            type: 'preview',
            preview: { kind: 'html', title, html: finalHtml },
          });
          emit(config, {
            type: 'thought',
            text: `- **Live Website** — Built interactive preview via OpenRouter (${orRes.model || 'auto'}) for ${title}\n`,
          });
          return {
            workflowQueue: queue,
            generatedHtml: finalHtml,
            generatedTitle: title,
          };
        }
      }
    }

    const candidateModels = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
    for (const candidateModel of candidateModels) {
      if (config.signal?.aborted) {
        return { workflowQueue: queue };
      }
      try {
        const genRes = await ai.models.generateContent({
          model: candidateModel,
          contents: promptText,
          config: {
            maxOutputTokens: 8192,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                html: { type: Type.STRING },
              },
              required: ['title', 'html'],
            },
          },
        });

        if (config.signal?.aborted) {
          return { workflowQueue: queue };
        }

        const rawText = genRes.text?.trim() || '';
        const extracted = extractHtmlDocument(rawText);
        title = extracted.title;
        html = extracted.html;

        if (html.length > 40) {
          const finalHtml = html.slice(0, 120_000);
          emit(config, {
            type: 'preview',
            preview: { kind: 'html', title, html: finalHtml },
          });
          emit(config, {
            type: 'thought',
            text: `- **Live Website** — Built interactive preview for ${title}\n`,
          });
          return {
            workflowQueue: queue,
            generatedHtml: finalHtml,
            generatedTitle: title,
          };
        }
      } catch (err) {
        console.warn(
          `Live website Gemini (${candidateModel}) failed:`,
          err instanceof Error ? err.message : 'Unknown error'
        );
      }
    }

    return { workflowQueue: queue };
  };

  const prepareContext = async (
    state: typeof AltroxxState.State,
    config: LangGraphRunnableConfig
  ) => {
    if (config.signal?.aborted) {
      return {};
    }

    emit(config, {
      type: 'status',
      status: 'Preparing reply...',
      progress: 76,
    });

    const contents: Content[] = state.messages.map((msg) => {
      const parts: Part[] = [];
      if (Array.isArray(msg.attachments)) {
        for (const att of msg.attachments.slice(0, MAX_ATTACHMENTS_PER_MSG)) {
          if (
            att &&
            typeof att.data === 'string' &&
            typeof att.mimeType === 'string' &&
            att.data.length > 0 &&
            att.data.length <= MAX_ATTACHMENT_BASE64_CHARS &&
            isAllowedMimeType(att.mimeType)
          ) {
            parts.push({
              inlineData: {
                mimeType: att.mimeType.trim(),
                data: att.data,
              },
            });
          }
        }
      }
      const safeContent = msg.content.slice(0, MAX_MESSAGE_CHARS);
      if (safeContent.trim().length > 0) {
        parts.push({ text: safeContent });
      } else if (parts.length === 0) {
        parts.push({ text: ' ' });
      }
      return {
        role: msg.role === 'model' ? 'model' : 'user',
        parts,
      };
    });

    if (state.androidBuildNotes || state.backendProvisionNotes) {
      const injectedNotes = [
        state.backendProvisionNotes
          ? `--- PER-APP AUTH & NEON DATABASE ---\n${state.backendProvisionNotes}\n--- END PER-APP BACKEND ---`
          : '',
        state.androidBuildNotes
          ? `--- ANDROID SDK BUILD RESULT ---\n${state.androidBuildNotes}\n--- END ANDROID SDK BUILD RESULT ---`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      for (let i = contents.length - 1; i >= 0; i--) {
        if (contents[i].role === 'user') {
          contents[i] = {
            ...contents[i],
            parts: [
              ...(contents[i].parts ?? []),
              {
                text: `\n\n${injectedNotes}`,
              },
            ],
          };
          break;
        }
      }
    }

    const modeGuidance =
      state.mode === 'instant'
        ? 'Keep the response ultra-concise and straight to the answer.'
        : state.mode === 'deep'
          ? 'Cover edge cases, architecture rationale, and implementation details thoroughly.'
          : 'Balance conciseness with practical completeness.';

    const trimmedCustom =
      typeof state.customInstruction === 'string'
        ? state.customInstruction.trim().slice(0, MAX_CUSTOM_INSTRUCTION_CHARS)
        : '';

    const customNote = trimmedCustom
      ? `\n\nAdditional user workspace instructions:\n${trimmedCustom}`
      : '';

    const hasLivePreview =
      state.intent === 'live_website' &&
      (Boolean(state.generatedHtml) || state.targetUrls.length > 0);

    const baseInstruction =
      state.intent === 'live_website'
        ? hasLivePreview
          ? 'You are altroxx, managed by LangGraph orchestration. The live website preview is already shown interactively below your message. Reply in 1–2 short, plain-language sentences describing what is live. Do NOT include any HTML, CSS, JavaScript, or code blocks.'
          : 'You are altroxx, managed by LangGraph orchestration. The live website preview generator is temporarily busy, so explain briefly in 1–2 sentences and invite the user to retry. Do NOT dump HTML/CSS/JavaScript code blocks unless explicitly asked for code.'
        : DEFAULT_SYSTEM_INSTRUCTION;

    const systemInstruction = `${baseInstruction}\n\nTask focus: ${INTENT_GUIDANCE[state.intent]}\nDepth preference: ${modeGuidance}${customNote}`;
    const model = isOpenRouterConfigured()
      ? `openrouter:${getOpenRouterDefaultModel()}`
      : 'gemini-3.5-flash-lite';

    return {
      contents,
      systemInstruction,
      model,
    };
  };

  const generateResponse = async (
    state: typeof AltroxxState.State,
    config: LangGraphRunnableConfig
  ) => {
    if (config.signal?.aborted) {
      return {};
    }

    emit(config, {
      type: 'status',
      status: 'Generating...',
      progress: 80,
    });

    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
    const hasOpenRouter = isOpenRouterConfigured();
    const preferOpenRouter =
      hasOpenRouter && !/\buse gemini\b/i.test(state.latestQuery);

    let usedModel = preferOpenRouter
      ? `openrouter:${getOpenRouterDefaultModel()}`
      : 'gemini-3.5-flash-lite';
    let streamError: unknown = null;
    let startedAnswer = false;
    let streamedChars = 0;
    let lastEmittedPct = 80;

    const emitDeltaProgress = (chunkText: string) => {
      streamedChars += chunkText.length;
      const pct = Math.min(98, 81 + Math.round(17 * (1 - Math.exp(-streamedChars / 900))));
      if (!startedAnswer) {
        startedAnswer = true;
        lastEmittedPct = Math.max(82, pct);
        emit(config, { type: 'status', status: 'Writing...', progress: lastEmittedPct });
      } else if (pct > lastEmittedPct) {
        lastEmittedPct = pct;
        emit(config, { type: 'status', status: 'Writing...', progress: lastEmittedPct });
      }
      emit(config, { type: 'delta', text: chunkText });
    };

    const tryOpenRouterStream = async (): Promise<boolean> => {
      if (!hasOpenRouter || config.signal?.aborted) return false;
      const orMessages = contentsToOpenRouterMessages(
        state.contents,
        state.systemInstruction
      );
      const orRes = await streamOpenRouterCompletion({
        messages: orMessages,
        signal: config.signal,
        onDelta: (delta) => {
          emitDeltaProgress(delta);
        },
      });
      if (orRes.ok) {
        usedModel = `openrouter:${orRes.model || 'auto'}`;
        emit(config, {
          type: 'thought',
          text: `- **OpenRouter** — Streamed reply via ${orRes.model || 'openrouter/auto'}\n`,
        });
        return true;
      }
      if (!startedAnswer) {
        streamError = new Error(orRes.error || 'OpenRouter stream failed.');
      }
      return false;
    };

    const tryGeminiStream = async (): Promise<boolean> => {
      if (!hasGemini || config.signal?.aborted) return false;
      const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
      for (const candidateModel of modelsToTry) {
        usedModel = candidateModel;
        try {
          const stream = await ai.models.generateContentStream({
            model: candidateModel,
            contents: state.contents,
            config: {
              systemInstruction: state.systemInstruction,
            },
          });

          for await (const chunk of stream) {
            if (config.signal?.aborted) break;

            const parts = chunk.candidates?.[0]?.content?.parts ?? [];
            if (parts.length > 0) {
              for (const part of parts) {
                if (config.signal?.aborted) break;
                if (typeof part.text !== 'string' || part.text.length === 0) continue;
                if (part.thought) {
                  emit(config, { type: 'thought', text: part.text });
                } else {
                  emitDeltaProgress(part.text);
                }
              }
            } else {
              const text = chunk.text;
              if (text) {
                emitDeltaProgress(text);
              }
            }
          }
          streamError = null;
          return true;
        } catch (err) {
          streamError = err;
          if (startedAnswer || config.signal?.aborted) {
            throw err;
          }
        }
      }
      return false;
    };

    let succeeded = false;
    if (preferOpenRouter) {
      succeeded = await tryOpenRouterStream();
      if (!succeeded && !startedAnswer && hasGemini) {
        succeeded = await tryGeminiStream();
      }
    } else {
      succeeded = await tryGeminiStream();
      if (!succeeded && !startedAnswer && hasOpenRouter) {
        succeeded = await tryOpenRouterStream();
      }
    }

    if (!succeeded && streamError) {
      throw streamError;
    }

    if (!config.signal?.aborted) {
      emit(config, {
        type: 'status',
        status: 'Completed',
        progress: 100,
      });
      emit(config, {
        type: 'done',
        model: usedModel,
        intent: state.intent,
        progress: 100,
      });
    }

    return {};
  };

  const edgeTargets = {
    provisionAppBackend: 'provisionAppBackend',
    liveWebsitePreview: 'liveWebsitePreview',
    androidBuild: 'androidBuild',
    prepareContext: 'prepareContext',
    [END]: END,
  } as const;

  return new StateGraph(AltroxxState)
    .addNode('analyzePrompt', analyzePrompt)
    .addNode('provisionAppBackend', provisionAppBackendNode)
    .addNode('liveWebsitePreview', liveWebsitePreview)
    .addNode('androidBuild', androidBuild)
    .addNode('prepareContext', prepareContext)
    .addNode('generateResponse', generateResponse)
    .addEdge(START, 'analyzePrompt')
    .addConditionalEdges('analyzePrompt', dispatchNextStep, edgeTargets)
    .addConditionalEdges('provisionAppBackend', dispatchNextStep, edgeTargets)
    .addConditionalEdges('liveWebsitePreview', dispatchNextStep, edgeTargets)
    .addConditionalEdges('androidBuild', dispatchNextStep, edgeTargets)
    .addEdge('prepareContext', 'generateResponse')
    .addEdge('generateResponse', END)
    .compile();
}
