import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  RotateCcw,
  Scale,
  Square,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AltroxxMark } from './AltroxxBrand';
import { LiveWebsitePreview } from './LiveWebsitePreview';
import { MarkdownMessage } from './MarkdownMessage';
import type {
  ChatMessage,
  ChatThread,
  ReasoningMode,
  WebsitePreview,
} from '../types/chat';

const MINIMAL_EASE = [0.22, 1, 0.36, 1] as const;

interface ChatWorkspaceProps {
  thread: ChatThread;
  isStreaming: boolean;
  draftText: string;
  onDraftChange: (value: string) => void;
  onSendMessage: (text: string) => void;
  onStopStreaming: () => void;
  onRegenerateLast: () => void;
  onChangeMode: (mode: ReasoningMode) => void;
}

const QUICK_PROMPTS: Array<{
  label: string;
  prompt: string;
  mode: ReasoningMode;
  icon: 'zap' | 'scale' | 'bug';
}> = [
  {
    label: 'Design a streaming API',
    prompt:
      'Design a resilient Node.js + TypeScript Server-Sent Events streaming architecture for an AI agent chat service, covering client abort handling and clean error recovery.',
    mode: 'deep',
    icon: 'zap',
  },
  {
    label: 'Compare SQL vs NoSQL',
    prompt:
      'Create a concise comparison table of PostgreSQL vs DynamoDB for a multi-tenant conversation store, evaluating query flexibility, tail latency, and schema evolution.',
    mode: 'balanced',
    icon: 'scale',
  },
  {
    label: 'Debug a React effect',
    prompt:
      'Explain the most common causes of stale closures and out-of-order fetch race conditions in React useEffect hooks, and show the clean AbortController fix.',
    mode: 'balanced',
    icon: 'bug',
  },
];

function extractCurrentActivity(
  thoughts?: string,
  fallbackStatus?: string
): string {
  if (thoughts && thoughts.trim().length > 0) {
    const boldMatches = [...thoughts.matchAll(/\*\*([^*\n]{2,80})\*\*/g)];
    if (boldMatches.length > 0) {
      const latest = boldMatches[boldMatches.length - 1][1]
        .replace(/[:.]+$/, '')
        .trim();
      if (latest) return latest;
    }

    const lines = thoughts
      .split('\n')
      .map((l) => l.replace(/^[-*#\s]+/, '').trim())
      .filter(Boolean);
    if (lines.length > 0) {
      const lastLine = lines[lines.length - 1];
      return lastLine.length > 72
        ? `${lastLine.slice(0, 72).trim()}...`
        : lastLine;
    }
  }
  return fallbackStatus || 'Analyzing your prompt...';
}

function extractInlineHtmlPreview(content?: string): WebsitePreview | null {
  if (!content) return null;
  const match = content.match(/```html\s*\n([\s\S]*?)```/i);
  if (!match?.[1]) return null;
  const html = match[1].trim();
  if (!/(<!doctype|<html|<body|<div|<style|<script)/i.test(html)) {
    return null;
  }
  const titleMatch = html.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
  return {
    kind: 'html',
    title: titleMatch?.[1]?.trim() || 'Live HTML Preview',
    html,
  };
}

function stripCodeBlocksForPreview(content: string): string {
  // Remove completed fenced code blocks and any unclosed trailing fence while streaming
  return content
    .replace(/```[\s\S]*?```/g, '')
    .replace(/```[\s\S]*$/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface MessageRowProps {
  msg: ChatMessage;
  isLastAssistant: boolean;
  isCurrentlyStreamingMsg: boolean;
  isThoughtsOpen: boolean;
  isCopied: boolean;
  onToggleThoughts: (msgId: string) => void;
  onCopyMessage: (msgId: string, text: string) => void;
  onRegenerateLast: () => void;
}

const MessageRow: React.FC<MessageRowProps> = memo(
  ({
    msg,
    isLastAssistant,
    isCurrentlyStreamingMsg,
    isThoughtsOpen,
    isCopied,
    onToggleThoughts,
    onCopyMessage,
    onRegenerateLast,
  }) => {
    if (msg.role === 'user') {
      return (
        <div className="flex w-full min-w-0 justify-end">
          <div className="min-w-0 max-w-[85%] rounded-2xl border border-[#DFE1E5] bg-[#FFFFFF] px-4 py-2.5 text-sm text-[#171717] shadow-2xs sm:max-w-[76%] dark:border-[#1B1F25] dark:bg-[#0C0E11] dark:text-[#F4F6F8] dark:shadow-none">
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
              {msg.content}
            </p>
          </div>
        </div>
      );
    }

    const hasThoughts = Boolean(msg.thoughts && msg.thoughts.trim().length > 0);
    const currentActivity = extractCurrentActivity(msg.thoughts, msg.status);
    const isCodeBuildStatus =
      /\b(building live website|generating android app code|compiling apk)\b/i.test(
        msg.status || ''
      );
    const isGeneratingCodeContent = /```/.test(msg.content);
    const showPreContentProgress =
      isCurrentlyStreamingMsg && !msg.content && isCodeBuildStatus;
    const showStreamingCodeProgress =
      isCurrentlyStreamingMsg && isGeneratingCodeContent;
    const completionPct = Math.max(
      0,
      Math.min(100, Math.round(msg.progress ?? (msg.content ? 84 : 15)))
    );
    const resolvedPreview =
      msg.preview ||
      (!isCurrentlyStreamingMsg ? extractInlineHtmlPreview(msg.content) : null);
    const displayContent = resolvedPreview
      ? stripCodeBlocksForPreview(msg.content) ||
        (isCurrentlyStreamingMsg ? '' : `${resolvedPreview.title || 'Live website'} is ready below.`)
      : msg.content;

    return (
      <div className="group flex w-full min-w-0 items-start gap-2.5 sm:gap-3">
        <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#DFE1E5] bg-[#FFFFFF] shadow-2xs dark:border-[#1E2329] dark:bg-[#101316] dark:shadow-none">
          <AltroxxMark size={15} spinning={isCurrentlyStreamingMsg} />
        </div>

        <div className="min-w-0 max-w-full flex-1">
          {msg.error ? (
            <div className="rounded-xl border border-[#E7000B]/35 bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B] dark:border-[#DC2626]/40 dark:bg-[#1B1113] dark:text-[#FCA5A5]">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E7000B] dark:text-[#F87171]" />
                <div className="flex-1">
                  <p className="text-xs leading-relaxed text-[#991B1B] dark:text-[#FCA5A5]">
                    {msg.error}
                  </p>
                  {isLastAssistant && (
                    <button
                      type="button"
                      onClick={onRegenerateLast}
                      className="mt-2.5 inline-flex h-7 items-center gap-1.5 rounded-md border border-[#FECACA] bg-[#FFFFFF] px-2.5 text-xs font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2] dark:border-[#3F2327] dark:bg-[#281619] dark:text-white dark:hover:bg-[#361D21]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : isCurrentlyStreamingMsg && !msg.content ? (
            showPreContentProgress ? (
              <div className="space-y-2 rounded-xl border border-[#DFE1E5] bg-[#FFFFFF] p-3 shadow-2xs dark:border-[#1B1F25] dark:bg-[#0B0D0F]/90 dark:shadow-none">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <div className="flex min-w-0 items-center gap-x-2">
                    <span
                      aria-hidden="true"
                      className="altroxx-dot-breathe h-1.5 w-1.5 shrink-0 rounded-full bg-[#0076F2] dark:bg-[#CEFF00]"
                    />
                    <span className="font-medium text-[#171717] dark:text-[#C4CCD4]">altroxx</span>
                    <span aria-hidden="true" className="text-[#83868C] dark:text-[#4B5560]">
                      ·
                    </span>
                    <span className="truncate text-[#6B6E75] dark:text-[#8E97A2]">{currentActivity}</span>
                  </div>
                  <span className="font-tabular shrink-0 text-[11px] font-semibold text-[#0076F2] dark:text-[#CEFF00]">
                    {completionPct}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={completionPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Code generation progress"
                  className="h-1 w-full overflow-hidden rounded-full bg-[#F3F5F9] dark:bg-[#161A20]"
                >
                  <div
                    className="h-full rounded-full bg-[#0076F2] transition-[width] duration-200 ease-out dark:bg-[#CEFF00]"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
                {hasThoughts && (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-[#DFE1E5] bg-[#F9FAFB] px-3 py-2 dark:border-[#1B1F25] dark:bg-[#080A0C]">
                    <MarkdownMessage content={msg.thoughts!} compact />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 py-1.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span
                    aria-hidden="true"
                    className="altroxx-dot-breathe h-1.5 w-1.5 rounded-full bg-[#0076F2] dark:bg-[#CEFF00]"
                  />
                  <span className="font-medium text-[#171717] dark:text-[#C4CCD4]">altroxx</span>
                  <span aria-hidden="true" className="text-[#83868C] dark:text-[#4B5560]">
                    ·
                  </span>
                  <span className="text-[#6B6E75] dark:text-[#8E97A2]">{currentActivity}</span>
                </div>
                {hasThoughts && (
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-[#DFE1E5] bg-[#FFFFFF] px-3.5 py-2.5 shadow-2xs dark:border-[#1B1F25] dark:bg-[#0B0D0F] dark:shadow-none">
                    <MarkdownMessage content={msg.thoughts!} compact />
                  </div>
                )}
              </div>
            )
          ) : (
            <>
              {showStreamingCodeProgress && (
                <div className="mb-2.5 space-y-1.5 rounded-xl border border-[#DFE1E5] bg-[#FFFFFF] px-3 py-2 shadow-2xs dark:border-[#1B1F25] dark:bg-[#0B0D0F]/90 dark:shadow-none">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="altroxx-dot-breathe h-1.5 w-1.5 shrink-0 rounded-full bg-[#0076F2] dark:bg-[#CEFF00]"
                      />
                      <span className="truncate text-[#171717] dark:text-[#C4CCD4]">
                        Generating code...
                      </span>
                    </div>
                    <span className="font-tabular shrink-0 text-[11px] font-semibold text-[#0076F2] dark:text-[#CEFF00]">
                      {completionPct}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuenow={completionPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Code generation progress"
                    className="h-1 w-full overflow-hidden rounded-full bg-[#F3F5F9] dark:bg-[#161A20]"
                  >
                    <div
                      className="h-full rounded-full bg-[#0076F2] transition-[width] duration-200 ease-out dark:bg-[#CEFF00]"
                      style={{ width: `${completionPct}%` }}
                    />
                  </div>
                </div>
              )}

              {hasThoughts && (
                <div className="mb-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleThoughts(msg.id)}
                    aria-expanded={isThoughtsOpen}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#DFE1E5] bg-[#FFFFFF] px-3 py-1 text-xs font-medium text-[#6B6E75] shadow-2xs transition-colors duration-150 hover:bg-[#F3F5F9] hover:text-[#171717] dark:border-[#1B1F25] dark:bg-[#0B0D0F] dark:text-[#8E97A2] dark:shadow-none dark:hover:border-[#CEFF00]/45 dark:hover:bg-[#0B0D0F] dark:hover:text-white whitespace-nowrap"
                  >
                    {isThoughtsOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-[#6B6E75] dark:text-[#8E97A2]" />
                    )}
                    <span>
                      {isThoughtsOpen
                        ? 'Hide what altroxx did'
                        : 'Show what altroxx did'}
                    </span>
                  </button>

                  <AnimatePresence initial={false}>
                    {isThoughtsOpen && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.16, ease: MINIMAL_EASE }}
                        className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-[#DFE1E5] bg-[#FFFFFF] px-3.5 py-2.5 shadow-2xs dark:border-[#1B1F25] dark:bg-[#0B0D0F] dark:shadow-none"
                      >
                        <MarkdownMessage content={msg.thoughts!} compact />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {displayContent ? (
                <div className="relative min-w-0 w-full max-w-full">
                  <MarkdownMessage
                    content={displayContent}
                    streaming={isCurrentlyStreamingMsg}
                  />
                </div>
              ) : !resolvedPreview ? (
                <div className="flex items-center gap-3 py-1 text-xs text-[#6B6E75] dark:text-[#7C8591]">
                  <span>Stopped</span>
                  {isLastAssistant && (
                    <button
                      type="button"
                      onClick={onRegenerateLast}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-[#DFE1E5] bg-[#FFFFFF] px-2.5 text-xs text-[#171717] transition-colors duration-150 hover:bg-[#F3F5F9] dark:border-[#1E2329] dark:bg-[#0B0D0F] dark:text-[#C4CCD4] dark:hover:border-[#CEFF00]/50 dark:hover:bg-[#0B0D0F] dark:hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              ) : null}

              {resolvedPreview && (
                <LiveWebsitePreview preview={resolvedPreview} />
              )}
            </>
          )}

          {!isCurrentlyStreamingMsg && displayContent && !msg.error && (
            <div className="mt-2 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
              <button
                type="button"
                onClick={() => onCopyMessage(msg.id, displayContent)}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-[#6B6E75] transition-colors duration-150 hover:bg-[#0076F2]/10 hover:text-[#0076F2] dark:text-[#7C8591] dark:hover:bg-[#14181C] dark:hover:text-white"
              >
                {isCopied ? (
                  <>
                    <Check className="h-3 w-3 text-[#0076F2] dark:text-[#CEFF00]" />
                    <span className="text-[#0076F2] dark:text-[#CEFF00]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              {isLastAssistant && (
                <button
                  type="button"
                  onClick={onRegenerateLast}
                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-[#6B6E75] transition-colors duration-150 hover:bg-[#0076F2]/10 hover:text-[#0076F2] dark:text-[#7C8591] dark:hover:bg-[#14181C] dark:hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

MessageRow.displayName = 'MessageRow';

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  thread,
  isStreaming,
  draftText,
  onDraftChange,
  onSendMessage,
  onStopStreaming,
  onRegenerateLast,
  onChangeMode,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedThoughts, setExpandedThoughts] = useState<
    Record<string, boolean>
  >({});

  const feedRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const autoScrollRef = useRef(true);
  const scrollRafRef = useRef<number | null>(null);

  const isEmpty = thread.messages.length === 0;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draftText]);

  useEffect(() => {
    const el = feedRef.current;
    if (!el || !autoScrollRef.current) return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (feedRef.current && autoScrollRef.current) {
        feedRef.current.scrollTop = feedRef.current.scrollHeight;
      }
    });
  }, [thread.messages, isStreaming]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    autoScrollRef.current = distanceFromBottom < 96;
  };

  const submitCurrent = () => {
    if (isStreaming) return;
    const trimmed = draftText.trim();
    if (!trimmed) return;

    autoScrollRef.current = true;
    onDraftChange('');
    onSendMessage(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitCurrent();
    }
  };

  const handleCopyMessage = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(null);
    }
  }, []);

  const handleToggleThoughts = useCallback((msgId: string) => {
    setExpandedThoughts((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  }, []);

  const lastAssistantIdx = (() => {
    for (let i = thread.messages.length - 1; i >= 0; i--) {
      if (thread.messages[i].role === 'model') return i;
    }
    return -1;
  })();

  const composerBox = (
    <div className="mx-auto w-full max-w-2xl">
      <div className="group/composer relative rounded-[28px] p-[1.5px] bg-[#DFE1E5] shadow-[0_20px_50px_-20px_rgba(0,113,227,0.25)] transition-[box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:shadow-[0_20px_50px_-16px_rgba(0,113,227,0.32)] focus-within:shadow-[0_20px_52px_-14px_rgba(0,113,227,0.4)] dark:bg-[#161A20] dark:shadow-[0_0_26px_-5px_rgba(206,255,0,0.24)] dark:hover:shadow-[0_0_28px_-4px_rgba(206,255,0,0.32)] dark:focus-within:shadow-[0_0_34px_-3px_rgba(206,255,0,0.44),0_-2px_16px_-2px_rgba(206,255,0,0.28)]">
        {/* Synced diffused outer aura following both travelling beams */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[1px] opacity-60 blur-[6px] transition-opacity duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/composer:opacity-80 group-focus-within/composer:opacity-100 dark:opacity-70 dark:group-hover/composer:opacity-85"
        >
          <div className="relative h-full w-full overflow-hidden rounded-[29px]">
            <div className="altroxx-border-beam dark:hidden absolute left-1/2 top-1/2 h-[860px] w-[860px] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_118deg,rgba(0,118,242,0.18)_142deg,rgba(0,118,242,0.65)_164deg,rgba(96,165,250,0.9)_175deg,rgba(0,118,242,0.35)_179deg,transparent_182deg,transparent_298deg,rgba(0,118,242,0.18)_322deg,rgba(0,118,242,0.65)_344deg,rgba(96,165,250,0.9)_355deg,rgba(0,118,242,0.35)_359deg,transparent_360deg)]" />
            <div className="altroxx-border-beam hidden dark:block absolute left-1/2 top-1/2 h-[860px] w-[860px] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_118deg,rgba(206,255,0,0.24)_142deg,rgba(220,255,77,0.85)_164deg,rgba(248,255,190,1)_175deg,rgba(220,255,77,0.45)_179deg,transparent_182deg,transparent_298deg,rgba(206,255,0,0.24)_322deg,rgba(220,255,77,0.85)_344deg,rgba(248,255,190,1)_355deg,rgba(220,255,77,0.45)_359deg,transparent_360deg)]" />
          </div>
        </div>

        {/* Continuous 360-degree travelling edge beams */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[28px]"
        >
          <div className="altroxx-border-beam dark:hidden absolute left-1/2 top-1/2 h-[860px] w-[860px] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_112deg,rgba(0,118,242,0.22)_138deg,rgba(0,118,242,0.85)_162deg,rgba(96,165,250,0.95)_175deg,rgba(0,118,242,0.45)_179deg,transparent_182deg,transparent_292deg,rgba(0,118,242,0.22)_318deg,rgba(0,118,242,0.85)_342deg,rgba(96,165,250,0.95)_355deg,rgba(0,118,242,0.45)_359deg,transparent_360deg)] opacity-100" />
          <div className="altroxx-border-beam hidden dark:block absolute left-1/2 top-1/2 h-[860px] w-[860px] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_112deg,rgba(206,255,0,0.24)_138deg,rgba(220,255,77,0.88)_162deg,rgba(250,255,205,1)_175deg,rgba(220,255,77,0.5)_179deg,transparent_182deg,transparent_292deg,rgba(206,255,0,0.24)_318deg,rgba(220,255,77,0.88)_342deg,rgba(250,255,205,1)_355deg,rgba(220,255,77,0.5)_359deg,transparent_360deg)] opacity-100" />
          {/* Brighter full-rim tint on focus */}
          <div className="absolute inset-0 rounded-[28px] bg-[#0076F2]/30 opacity-0 transition-opacity duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-focus-within/composer:opacity-100 dark:bg-[#CEFF00]/40" />
        </div>

        <div className="relative z-10 overflow-hidden rounded-[26.5px] bg-[#FFFFFF] dark:bg-[#0B0D0F]">
          {/* Subtle centered top-edge specular rim highlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#0076F2]/45 to-transparent opacity-55 transition-opacity duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/composer:opacity-80 group-focus-within/composer:opacity-100 dark:via-[#CEFF00]/65"
          />

          <div className="flex items-end gap-2.5 py-1.5 pl-5 pr-2">
            <textarea
              ref={textareaRef}
              rows={1}
              value={draftText}
              onChange={(e) => onDraftChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Message altroxx..."
              className="max-h-[160px] min-h-[38px] flex-1 resize-none bg-transparent py-2 text-sm text-[#171717] placeholder-[#83868C] focus:outline-none dark:text-white dark:placeholder-[#68717D]"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop response"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#0076F2]/30 bg-[#0076F2]/10 px-3.5 text-xs font-semibold text-[#0076F2] transition-colors duration-150 hover:bg-[#0076F2]/15 dark:border-[#CEFF00]/50 dark:bg-[#1B2212] dark:text-[#CEFF00] dark:hover:bg-[#232D16] whitespace-nowrap shrink-0"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={submitCurrent}
                disabled={!draftText.trim()}
                aria-label="Send message"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0076F2] text-white shadow-xs transition-colors duration-150 hover:bg-[#0066D6] disabled:cursor-not-allowed disabled:bg-[#F3F5F9] disabled:text-[#83868C] disabled:shadow-none dark:bg-[#CEFF00] dark:text-[#090B0C] dark:shadow-none dark:hover:bg-[#DCFF4D] dark:disabled:bg-[#222A12] dark:disabled:text-[#8E97A2]"
              >
                <ArrowUp className="h-4 w-4 stroke-[2.5]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (isEmpty) {
    return (
      <motion.div
        key={`empty-${thread.id}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.16, ease: MINIMAL_EASE }}
        className="relative flex min-w-0 flex-1 flex-col items-center justify-center overflow-hidden bg-[#F9FAFB] px-4 py-8 dark:bg-[#060708]"
      >
        <div className="relative z-10 w-full max-w-xl pb-16">
          <div className="mb-7 flex flex-col items-center text-center">
            <AltroxxMark size={34} className="mb-4" />
            <h1
              className="font-display text-2xl font-semibold tracking-tight text-[#171717] sm:text-3xl dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              How can altroxx help?
            </h1>
          </div>

          {composerBox}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {QUICK_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  onChangeMode(item.mode);
                  onSendMessage(item.prompt);
                }}
                className="inline-flex items-center gap-2 rounded-full border border-[#DFE1E5] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#171717] shadow-xs transition-colors duration-150 hover:bg-[#F3F5F9] dark:border-[#1E242B] dark:bg-[#0D1012]/95 dark:text-[#D6DCE2] dark:shadow-none dark:hover:border-[#CEFF00]/65 dark:hover:bg-[#0D1012] dark:hover:text-white whitespace-nowrap shrink-0"
              >
                {item.icon === 'zap' && (
                  <Zap className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                )}
                {item.icon === 'scale' && (
                  <Scale className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                )}
                {item.icon === 'bug' && (
                  <Bug className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                )}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Light mode cool azure horizon arc */}
        <div
          aria-hidden="true"
          className="dark:hidden pointer-events-none absolute inset-x-0 bottom-0 select-none"
        >
          <div className="absolute -bottom-16 left-1/2 -translate-x-1/2 h-[260px] w-[640px] sm:w-[940px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(0,118,242,0.08)_0%,rgba(0,113,227,0.035)_42%,transparent_76%)] blur-3xl" />
          <div className="absolute -bottom-[758px] sm:-bottom-[1094px] left-1/2 -translate-x-1/2 h-[820px] w-[820px] sm:h-[1180px] sm:w-[1180px] rounded-full bg-[linear-gradient(180deg,rgba(0,118,242,0.28)_0%,rgba(0,113,227,0.14)_6%,transparent_36%)] shadow-[0_-10px_36px_4px_rgba(0,113,227,0.08)]">
            <div className="absolute inset-[1.5px] rounded-full bg-[radial-gradient(circle_at_50%_0%,#F2F6FC_0%,#F9FAFB_16%,#F9FAFB_36%)]" />
          </div>
        </div>

        {/* Dark mode true circular luminous eclipse horizon */}
        <div
          aria-hidden="true"
          className="hidden dark:block pointer-events-none absolute inset-x-0 bottom-0 select-none"
        >
          {/* Broad outer atmospheric green-yellow light */}
          <div className="absolute -bottom-16 left-1/2 -translate-x-1/2 h-[260px] w-[640px] sm:w-[940px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(206,255,0,0.107)_0%,rgba(180,235,0,0.046)_42%,rgba(148,200,0,0.014)_64%,transparent_76%)] blur-3xl" />

          {/* Secondary concentrated corona directly outside the glowing arc */}
          <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 h-[120px] w-[420px] sm:w-[620px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(220,255,77,0.098)_0%,rgba(206,255,0,0.034)_50%,transparent_75%)] blur-2xl" />

          {/* Luminous glowing circular border line with subtle outer eclipse aura */}
          <div className="absolute -bottom-[758px] sm:-bottom-[1094px] left-1/2 -translate-x-1/2 h-[820px] w-[820px] sm:h-[1180px] sm:w-[1180px] rounded-full bg-[linear-gradient(180deg,rgba(235,255,120,0.45)_0%,rgba(206,255,0,0.38)_4%,rgba(180,235,0,0.078)_14%,transparent_36%)] shadow-[0_-12px_44px_6px_rgba(206,255,0,0.135),0_-3px_16px_1px_rgba(220,255,77,0.265),0_-1px_5px_0px_rgba(245,255,180,0.36)]">
            <div className="absolute inset-[2px] rounded-full bg-[radial-gradient(circle_at_50%_0%,#101608_0%,#070A06_11%,#060708_32%)]" />
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <div className="relative flex min-w-0 flex-1 flex-col bg-[#F9FAFB] dark:bg-[#060708]">
      {/* Message Feed */}
      <div
        ref={feedRef}
        onScroll={handleFeedScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden px-3.5 pt-6 pb-8 sm:px-6"
      >
        <motion.div
          key={thread.id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.16, ease: MINIMAL_EASE }}
          className="mx-auto w-full min-w-0 max-w-2xl space-y-6"
        >
          {thread.messages.map((msg, idx) => {
            const isLastAssistant = idx === lastAssistantIdx;
            const isCurrentlyStreamingMsg =
              isStreaming && isLastAssistant && !msg.error && !msg.stopped;

            return (
              <MessageRow
                key={msg.id}
                msg={msg}
                isLastAssistant={isLastAssistant}
                isCurrentlyStreamingMsg={isCurrentlyStreamingMsg}
                isThoughtsOpen={Boolean(expandedThoughts[msg.id])}
                isCopied={copiedId === msg.id}
                onToggleThoughts={handleToggleThoughts}
                onCopyMessage={handleCopyMessage}
                onRegenerateLast={onRegenerateLast}
              />
            );
          })}
        </motion.div>
      </div>

      {/* Floating Bottom Composer */}
      <div className="bg-gradient-to-t from-[#F9FAFB] via-[#F9FAFB]/95 to-transparent px-4 pt-2 pb-4 sm:px-6 sm:pb-5 dark:from-[#060708] dark:via-[#060708]/95">
        {composerBox}
      </div>
    </div>
  );
};
