import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { ChatWorkspace } from './components/ChatWorkspace';
import { OverviewView } from './components/OverviewView';
import { SubscriptionView } from './components/SubscriptionView';
import { ConfigDrawer, type ThemeMode } from './components/ConfigDrawer';
import { LaunchSplash } from './components/LaunchSplash';
import {
  saveSubscriptionPlan,
  signInWithGoogle,
  signOutUser,
  subscribeToAuth,
  subscribeToUserSubscription,
  type SubscriptionPlan,
  type SubscriptionPlanId,
} from './lib/firebase';
import type {
  ActiveSection,
  ChatMessage,
  ChatThread,
  ReasoningMode,
  WebsitePreview,
} from './types/chat';

interface ErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-dvh items-center justify-center bg-[#F9FAFB] px-6 text-center text-[#171717] dark:bg-[#060708] dark:text-[#F4F6F8]">
          <div className="max-w-md rounded-2xl border border-[#DFE1E5] bg-[#FFFFFF] p-6 shadow-md dark:rounded-xl dark:border-[#1E2329] dark:bg-[#0B0D0F] dark:shadow-none">
            <h1 className="font-display text-lg font-semibold text-[#171717] dark:text-white">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-[#6B6E75] dark:text-[#9CA5B0]">
              Please reload the page to restore your workspace session.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-[#0076F2] px-5 text-xs font-semibold text-white dark:rounded-lg dark:bg-[#CEFF00] dark:text-[#090B0C]"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const STORAGE_THREADS_KEY = 'altroxx_threads_v1';
const STORAGE_ACTIVE_KEY = 'altroxx_active_thread_v1';
const STORAGE_INSTRUCTION_KEY = 'altroxx_custom_instruction_v1';
const STORAGE_THEME_KEY = 'altroxx_theme_v1';

function loadSavedTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

function createThread(mode: ReasoningMode = 'balanced'): ChatThread {
  return {
    id: `thread-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: 'New session',
    updatedAt: Date.now(),
    mode,
    messages: [],
  };
}

function deriveThreadTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Image analysis';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48).trim()}...` : cleaned;
}

function loadSavedThreads(): ChatThread[] {
  try {
    const raw = localStorage.getItem(STORAGE_THREADS_KEY);
    if (!raw) return [createThread()];
    const parsed = JSON.parse(raw) as ChatThread[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback to clean initial thread
  }
  return [createThread()];
}

export default function App() {
  const [threads, setThreads] = useState<ChatThread[]>(loadSavedThreads);
  const [activeThreadId, setActiveThreadId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_ACTIVE_KEY);
      if (saved) return saved;
    } catch {
      // ignore
    }
    return '';
  });
  const [activeSection, setActiveSection] = useState<ActiveSection>('chat');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(loadSavedTheme);
  const [isStreaming, setIsStreaming] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [customInstruction, setCustomInstruction] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_INSTRUCTION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activePlanId, setActivePlanId] = useState<SubscriptionPlanId | null>(null);
  const [savingPlanId, setSavingPlanId] = useState<SubscriptionPlanId | null>(null);
  const [showSplash, setShowSplash] = useState(true);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowSplash(false);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setActivePlanId(null);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const unsubscribe = subscribeToUserSubscription(
      user.uid,
      (planId) => setActivePlanId(planId),
      () => setAuthError('Unable to load subscription state.')
    );
    return unsubscribe;
  }, [authReady, user?.uid]);

  const activeThread = useMemo(() => {
    return threads.find((t) => t.id === activeThreadId) || threads[0];
  }, [threads, activeThreadId]);

  useEffect(() => {
    if (activeThread && activeThread.id !== activeThreadId) {
      setActiveThreadId(activeThread.id);
    }
  }, [activeThread, activeThreadId]);

  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  const saveTimerRef = useRef<number | null>(null);

  // Persist threads locally without blocking 60fps streaming renders
  useEffect(() => {
    const persistNow = () => {
      try {
        localStorage.setItem(STORAGE_THREADS_KEY, JSON.stringify(threadsRef.current));
      } catch {
        try {
          const compact = threadsRef.current.map((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.preview?.screenshotDataUrl
                ? {
                    ...m,
                    preview: { ...m.preview, screenshotDataUrl: undefined },
                  }
                : m
            ),
          }));
          localStorage.setItem(STORAGE_THREADS_KEY, JSON.stringify(compact));
        } catch {
          // Ignore storage quota errors cleanly
        }
      }
    };

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (!isStreaming) {
      persistNow();
      return;
    }

    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      persistNow();
    }, 650);
  }, [threads, isStreaming]);

  useEffect(() => {
    const flushOnExit = () => {
      try {
        localStorage.setItem(STORAGE_THREADS_KEY, JSON.stringify(threadsRef.current));
      } catch {
        // Ignore storage quota errors cleanly
      }
    };
    window.addEventListener('pagehide', flushOnExit);
    window.addEventListener('beforeunload', flushOnExit);
    return () => {
      window.removeEventListener('pagehide', flushOnExit);
      window.removeEventListener('beforeunload', flushOnExit);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    try {
      if (activeThread?.id) {
        localStorage.setItem(STORAGE_ACTIVE_KEY, activeThread.id);
      }
    } catch {
      // ignore
    }
  }, [activeThread?.id]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_INSTRUCTION_KEY, customInstruction);
    } catch {
      // ignore
    }
  }, [customInstruction]);

  const handleStopStreaming = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== activeThread?.id) return t;
        const lastIdx = t.messages.length - 1;
        if (lastIdx < 0 || t.messages[lastIdx].role !== 'model') return t;
        return {
          ...t,
          messages: t.messages.map((m, idx) =>
            idx === lastIdx && !m.error ? { ...m, stopped: true } : m
          ),
        };
      })
    );
  }, [activeThread?.id]);

  const streamAssistantReply = useCallback(
    async (
      threadId: string,
      conversationMessages: ChatMessage[],
      assistantMsgId: string,
      mode: ReasoningMode
    ) => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsStreaming(true);

      let pendingDelta = '';
      let pendingThought = '';
      let latestStatus: string | null = null;
      let latestProgress: number | null = null;
      let pendingPreview: WebsitePreview | null = null;
      let streamFinished = false;
      let rafId: number | null = null;
      let lastFrameTime = performance.now();
      let resolveDrain: (() => void) | null = null;

      const cancelPainter = () => {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        pendingDelta = '';
        pendingThought = '';
        latestStatus = null;
        latestProgress = null;
        pendingPreview = null;
        resolveDrain?.();
        resolveDrain = null;
      };

      const onAbort = () => {
        cancelPainter();
      };
      controller.signal.addEventListener('abort', onAbort, { once: true });

      const paintStep = (now: number) => {
        rafId = null;
        if (controller.signal.aborted) {
          resolveDrain?.();
          resolveDrain = null;
          return;
        }

        const dtFactor = Math.min(Math.max((now - lastFrameTime) / 16.67, 0.6), 3);
        lastFrameTime = now;

        let deltaSlice = '';
        if (pendingDelta.length > 0) {
          const remaining = pendingDelta.length;
          let step: number;
          if (remaining <= 16) {
            step = streamFinished ? Math.min(remaining, 4) : 2;
          } else if (remaining <= 80) {
            step = Math.ceil((remaining / 10) * dtFactor);
          } else if (remaining <= 320) {
            step = Math.ceil((remaining / 6) * dtFactor);
          } else {
            step = Math.ceil((remaining / 4) * dtFactor);
          }
          if (streamFinished && step < 4) {
            step = Math.min(remaining, 4);
          }
          const take = Math.min(remaining, Math.max(1, step));
          deltaSlice = pendingDelta.slice(0, take);
          pendingDelta = pendingDelta.slice(take);
        }

        const thoughtChunk = pendingThought;
        pendingThought = '';
        const statusUpdate = latestStatus;
        latestStatus = null;
        const progressUpdate = latestProgress;
        latestProgress = null;
        const previewUpdate = pendingPreview;
        pendingPreview = null;

        if (
          deltaSlice ||
          thoughtChunk ||
          statusUpdate ||
          progressUpdate !== null ||
          previewUpdate
        ) {
          const updateTime = Date.now();
          setThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? {
                    ...t,
                    updatedAt:
                      deltaSlice || thoughtChunk || previewUpdate
                        ? updateTime
                        : t.updatedAt,
                    messages: t.messages.map((m) =>
                      m.id === assistantMsgId && !m.stopped
                        ? {
                            ...m,
                            ...(statusUpdate ? { status: statusUpdate } : {}),
                            ...(progressUpdate !== null
                              ? {
                                  progress: Math.min(
                                    100,
                                    Math.max(m.progress ?? 0, Math.round(progressUpdate))
                                  ),
                                }
                              : {}),
                            ...(thoughtChunk
                              ? { thoughts: (m.thoughts || '') + thoughtChunk }
                              : {}),
                            ...(deltaSlice ? { content: m.content + deltaSlice } : {}),
                            ...(previewUpdate ? { preview: previewUpdate } : {}),
                          }
                        : m
                    ),
                  }
                : t
            )
          );
        }

        if (
          pendingDelta.length > 0 ||
          pendingThought.length > 0 ||
          latestStatus ||
          latestProgress !== null ||
          pendingPreview
        ) {
          rafId = window.requestAnimationFrame(paintStep);
        } else if (streamFinished) {
          resolveDrain?.();
          resolveDrain = null;
        }
      };

      const ensurePainter = () => {
        if (controller.signal.aborted) return;
        if (rafId === null) {
          lastFrameTime = performance.now();
          rafId = window.requestAnimationFrame(paintStep);
        }
      };

      const processSseFrame = (rawEvent: string) => {
        const dataLines = rawEvent
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trimStart());
        if (dataLines.length === 0) return;

        let payload: {
          type?: 'status' | 'thought' | 'delta' | 'preview' | 'done' | 'error';
          text?: string;
          status?: string;
          progress?: number;
          preview?: WebsitePreview;
          error?: string;
        };
        try {
          payload = JSON.parse(dataLines.join('\n')) as typeof payload;
        } catch {
          return;
        }

        if (payload.type === 'status' && payload.status) {
          latestStatus = payload.status;
          if (typeof payload.progress === 'number' && Number.isFinite(payload.progress)) {
            latestProgress = payload.progress;
          }
          ensurePainter();
        } else if (payload.type === 'thought' && payload.text) {
          pendingThought += payload.text;
          ensurePainter();
        } else if (payload.type === 'delta' && payload.text) {
          pendingDelta += payload.text;
          ensurePainter();
        } else if (payload.type === 'preview' && payload.preview) {
          pendingPreview = payload.preview;
          ensurePainter();
        } else if (payload.type === 'done') {
          latestProgress =
            typeof payload.progress === 'number' && Number.isFinite(payload.progress)
              ? payload.progress
              : 100;
          ensurePainter();
        } else if (payload.type === 'error') {
          throw new Error(payload.error || 'Failed to stream response');
        }
      };

      try {
        const response = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
          body: JSON.stringify({
            mode,
            customInstruction,
            messages: conversationMessages.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          }),
        });

        if (!response.ok || !response.body) {
          let errMsg = `Server error (${response.status})`;
          try {
            const data = (await response.json()) as { error?: string };
            if (data.error) errMsg = data.error;
          } catch {
            // fallback
          }
          throw new Error(errMsg);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          if (controller.signal.aborted) break;
          const { value, done } = await reader.read();
          if (done || controller.signal.aborted) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

          const events = buffer.split('\n\n');
          buffer = events.pop() || '';

          for (const rawEvent of events) {
            if (controller.signal.aborted) break;
            processSseFrame(rawEvent);
          }
        }

        if (!controller.signal.aborted) {
          buffer += decoder.decode().replace(/\r\n/g, '\n');
          if (buffer.trim()) {
            processSseFrame(buffer);
          }
        }

        streamFinished = true;
        if (
          !controller.signal.aborted &&
          (pendingDelta.length > 0 ||
            pendingThought.length > 0 ||
            latestStatus ||
            latestProgress !== null ||
            pendingPreview !== null ||
            rafId !== null)
        ) {
          await new Promise<void>((resolve) => {
            const safetyTimer = window.setTimeout(() => {
              resolveDrain = null;
              resolve();
            }, 1200);
            resolveDrain = () => {
              window.clearTimeout(safetyTimer);
              resolve();
            };
            ensurePainter();
          });
        }
      } catch (err) {
        cancelPainter();
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Unable to reach altroxx server.';
        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  messages: t.messages.map((m) =>
                    m.id === assistantMsgId ? { ...m, error: message } : m
                  ),
                }
              : t
          )
        );
      } finally {
        controller.signal.removeEventListener('abort', onAbort);
        cancelPainter();
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [customInstruction]
  );

  const handleSendMessage = useCallback(
    (text: string) => {
      if (!activeThread) return;

      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        content: text,
        createdAt: Date.now(),
      };

      const assistantMsg: ChatMessage = {
        id: `msg-a-${Date.now() + 1}`,
        role: 'model',
        content: '',
        thoughts: '',
        status: 'Understanding your prompt...',
        progress: 4,
        createdAt: Date.now() + 1,
        mode: activeThread.mode,
      };

      const nextMessages = [...activeThread.messages, userMsg];
      const nextTitle =
        activeThread.messages.length === 0
          ? deriveThreadTitle(text)
          : activeThread.title;

      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? {
                ...t,
                title: nextTitle,
                updatedAt: Date.now(),
                messages: [...nextMessages, assistantMsg],
              }
            : t
        )
      );

      void streamAssistantReply(
        activeThread.id,
        nextMessages,
        assistantMsg.id,
        activeThread.mode
      );
    },
    [activeThread, streamAssistantReply]
  );

  const handleRegenerateLast = useCallback(() => {
    if (!activeThread || isStreaming) return;
    const msgs = [...activeThread.messages];
    while (msgs.length > 0 && msgs[msgs.length - 1].role === 'model') {
      msgs.pop();
    }
    if (msgs.length === 0) return;

    const assistantMsg: ChatMessage = {
      id: `msg-a-${Date.now()}`,
      role: 'model',
      content: '',
      thoughts: '',
      status: 'Understanding your prompt...',
      progress: 4,
      createdAt: Date.now(),
      mode: activeThread.mode,
    };

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? {
              ...t,
              updatedAt: Date.now(),
              messages: [...msgs, assistantMsg],
            }
          : t
      )
    );

    void streamAssistantReply(
      activeThread.id,
      msgs,
      assistantMsg.id,
      activeThread.mode
    );
  }, [activeThread, isStreaming, streamAssistantReply]);

  const handleNewChat = useCallback(() => {
    if (isStreaming) {
      handleStopStreaming();
    }
    if (activeThread && activeThread.messages.length === 0) {
      setActiveSection('chat');
      return;
    }
    const fresh = createThread(activeThread?.mode || 'balanced');
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setDraftText('');
    setActiveSection('chat');
  }, [activeThread, handleStopStreaming, isStreaming]);

  const handleDeleteThread = useCallback(
    (id: string) => {
      if (id === activeThread?.id && isStreaming) {
        handleStopStreaming();
      }
      setThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== id);
        if (remaining.length === 0) {
          const fresh = createThread();
          setActiveThreadId(fresh.id);
          return [fresh];
        }
        if (id === activeThread?.id) {
          setActiveThreadId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeThread?.id, handleStopStreaming, isStreaming]
  );

  const handleTogglePinThread = useCallback((id: string) => {
    setThreads((prev) =>
      prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t))
    );
  }, []);

  const handleChangeMode = useCallback(
    (mode: ReasoningMode) => {
      if (!activeThread) return;
      setThreads((prev) =>
        prev.map((t) => (t.id === activeThread.id ? { ...t, mode } : t))
      );
    },
    [activeThread]
  );

  const handleLogin = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to complete sign-in.';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError('Sign-in did not complete. Please allow popups and try again.');
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleLogout = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signOutUser();
    } catch {
      setAuthError('Unable to sign out right now.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSelectPlan = useCallback(
    async (plan: SubscriptionPlan) => {
      setAuthError(null);
      setSavingPlanId(plan.id);
      try {
        let currentUser = user;
        if (!currentUser) {
          currentUser = await signInWithGoogle();
        }
        await saveSubscriptionPlan(currentUser.uid, plan);
        setActivePlanId(plan.id);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to save subscription.';
        if (!message.includes('popup-closed-by-user')) {
          setAuthError('Could not save your subscription selection. Please try again.');
        }
      } finally {
        setSavingPlanId(null);
      }
    },
    [user]
  );

  return (
    <AppErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AnimatePresence>{showSplash && <LaunchSplash />}</AnimatePresence>

        <div className="flex h-dvh flex-col overflow-hidden bg-[#F9FAFB] text-[#171717] dark:bg-[#060708] dark:text-[#F4F6F8]">
          <TopBar
            activeSection={activeSection}
            isSidebarOpen={isSidebarOpen}
            user={user}
            authBusy={authBusy}
            onSelectSection={setActiveSection}
            onNewChat={handleNewChat}
            onToggleSidebar={() => setIsSidebarOpen((v) => !v)}
            onOpenConfig={() => setIsConfigOpen(true)}
            onLogin={handleLogin}
          />

          <main className="relative flex min-h-0 flex-1 overflow-hidden">
            <AnimatePresence initial={false}>
              {activeSection === 'chat' && activeThread && (
                <motion.div
                  key="page-chat"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 flex min-h-0 overflow-hidden"
                >
                  <Sidebar
                    threads={threads}
                    activeThreadId={activeThread.id}
                    isOpen={isSidebarOpen}
                    onClose={() => setIsSidebarOpen(false)}
                    onSelectThread={(id) => {
                      if (isStreaming) handleStopStreaming();
                      setActiveThreadId(id);
                    }}
                    onDeleteThread={handleDeleteThread}
                    onTogglePinThread={handleTogglePinThread}
                    onSelectSection={setActiveSection}
                  />

                  <ChatWorkspace
                    thread={activeThread}
                    isStreaming={isStreaming}
                    draftText={draftText}
                    onDraftChange={setDraftText}
                    onSendMessage={handleSendMessage}
                    onStopStreaming={handleStopStreaming}
                    onRegenerateLast={handleRegenerateLast}
                    onChangeMode={handleChangeMode}
                  />
                </motion.div>
              )}

              {activeSection === 'overview' && (
                <motion.div
                  key="page-overview"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 flex min-h-0 overflow-hidden"
                >
                  <OverviewView
                    onOpenChat={() => setActiveSection('chat')}
                    onOpenSubscription={() => setActiveSection('subscription')}
                  />
                </motion.div>
              )}

              {activeSection === 'subscription' && (
                <motion.div
                  key="page-subscription"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 flex min-h-0 overflow-hidden"
                >
                  <SubscriptionView
                    user={user}
                    authError={authError}
                    activePlanId={activePlanId}
                    savingPlanId={savingPlanId}
                    onBack={() => setActiveSection('overview')}
                    onSelectPlan={handleSelectPlan}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </main>

          <ConfigDrawer
            isOpen={isConfigOpen}
            theme={theme}
            customInstruction={customInstruction}
            user={user}
            authBusy={authBusy}
            onClose={() => setIsConfigOpen(false)}
            onChangeTheme={setTheme}
            onChangeCustomInstruction={setCustomInstruction}
            onLogin={handleLogin}
            onLogout={handleLogout}
          />
        </div>
      </MotionConfig>
    </AppErrorBoundary>
  );
}
