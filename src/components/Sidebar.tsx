import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pin, PinOff, Search, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ActiveSection, ChatThread } from '../types/chat';

interface SidebarProps {
  threads: ChatThread[];
  activeThreadId: string;
  isOpen: boolean;
  onClose: () => void;
  onSelectThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  onTogglePinThread: (id: string) => void;
  onSelectSection: (section: ActiveSection) => void;
}

const MINIMAL_EASE = [0.22, 1, 0.36, 1] as const;

export const Sidebar: React.FC<SidebarProps> = ({
  threads,
  activeThreadId,
  isOpen,
  onClose,
  onSelectThread,
  onDeleteThread,
  onTogglePinThread,
  onSelectSection,
}) => {
  const [query, setQuery] = useState('');
  const [menuThreadId, setMenuThreadId] = useState<string | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  };

  useEffect(() => {
    if (!isOpen) {
      clearLongPress();
      setMenuThreadId(null);
    }
  }, [isOpen]);

  const filteredThreads = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = q
      ? threads.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.messages.some((m) => m.content.toLowerCase().includes(q))
        )
      : threads;

    return [...matched].sort(
      (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    );
  }, [threads, query]);

  const startLongPress = (
    threadId: string,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.button === 2) return;
    clearLongPress();
    pressOriginRef.current = { x: e.clientX, y: e.clientY };
    suppressNextClickRef.current = false;

    longPressTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = true;
      setMenuThreadId(threadId);
      longPressTimerRef.current = null;
    }, 420);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pressOriginRef.current) return;
    const dx = Math.abs(e.clientX - pressOriginRef.current.x);
    const dy = Math.abs(e.clientY - pressOriginRef.current.y);
    if (dx > 8 || dy > 8) {
      clearLongPress();
    }
  };

  const content = (
    <div
      className="flex h-full flex-col bg-[#FFFFFF] text-[#171717] dark:bg-[#060708] dark:text-[#E6EAEE]"
      onClick={() => {
        if (menuThreadId) setMenuThreadId(null);
      }}
    >
      {/* Search bar */}
      <div className="border-b border-[#DFE1E5] p-3 dark:border-[#14171B]">
        <div className="mb-2.5 flex items-center justify-between lg:hidden">
          <span className="font-display text-xs font-semibold text-[#6B6E75] dark:text-[#9CA5B0]">
            Threads
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#6B6E75] transition-colors duration-150 hover:bg-[#F3F5F9] hover:text-[#171717] dark:text-[#9CA5B0] dark:hover:bg-[#101316] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#83868C] dark:text-[#6F7883]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search..."
            className="h-9 w-full rounded-xl border border-[#DFE1E5] bg-[#F9FAFB] pl-8 pr-3 text-xs text-[#171717] placeholder-[#83868C] transition-colors duration-150 focus:border-[#0076F2] focus:bg-[#FFFFFF] focus:outline-none dark:rounded-lg dark:border-[#191D23] dark:bg-[#0B0D0F] dark:text-white dark:placeholder-[#6F7883] dark:focus:border-[#CEFF00] dark:focus:bg-[#0B0D0F]"
          />
        </label>
      </div>

      {/* Mobile navigation shortcuts */}
      <div className="grid grid-cols-2 gap-1.5 border-b border-[#DFE1E5] p-2.5 md:hidden dark:border-[#161A1F]">
        <button
          type="button"
          onClick={() => {
            onSelectSection('chat');
            onClose();
          }}
          className="rounded-full border border-[#0076F2]/30 bg-[#0076F2]/10 px-3 py-1.5 text-xs font-medium text-[#0076F2] transition-colors duration-150 dark:border-[#CEFF00]/70 dark:bg-[#12170C] dark:text-[#CEFF00] whitespace-nowrap"
        >
          Chat
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectSection('overview');
            onClose();
          }}
          className="rounded-full border border-[#DFE1E5] bg-[#F9FAFB] px-3 py-1.5 text-xs font-medium text-[#6B6E75] transition-colors duration-150 hover:bg-[#F3F5F9] hover:text-[#171717] dark:border-[#1E242B] dark:bg-[#0B0D0F] dark:text-[#8E97A2] dark:hover:border-[#CEFF00]/45 dark:hover:bg-[#0B0D0F] dark:hover:text-white whitespace-nowrap"
        >
          Overview
        </button>
      </div>

      {/* Thread list */}
      <div className="flex-1 overflow-y-auto px-2 py-2.5">
        {filteredThreads.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-[#6B6E75] dark:text-[#6F7883]">
            {query.trim() ? 'No matching threads.' : 'No saved threads yet.'}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {filteredThreads.map((thread) => {
              const isActive = thread.id === activeThreadId;
              const isMenuOpen = menuThreadId === thread.id;

              return (
                <li
                  key={thread.id}
                  className="group relative"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onPointerDown={(e) => startLongPress(thread.id, e)}
                    onPointerUp={clearLongPress}
                    onPointerCancel={clearLongPress}
                    onPointerLeave={clearLongPress}
                    onPointerMove={handlePointerMove}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      clearLongPress();
                      setMenuThreadId(thread.id);
                    }}
                    onClick={() => {
                      if (suppressNextClickRef.current) {
                        suppressNextClickRef.current = false;
                        return;
                      }
                      if (isMenuOpen) {
                        setMenuThreadId(null);
                        return;
                      }
                      onSelectThread(thread.id);
                      if (window.innerWidth < 1024) onClose();
                    }}
                    className={`flex w-full select-none items-center gap-2 rounded-lg px-3 py-2 pr-8 text-left text-xs font-medium transition-colors duration-150 ${
                      isActive
                        ? 'bg-[#0076F2]/10 text-[#0076F2] dark:bg-[#161A1E] dark:text-[#CEFF00]'
                        : 'text-[#4A4D54] hover:bg-[#F3F5F9] hover:text-[#171717] dark:text-[#A5AEB8] dark:hover:bg-[#12161A] dark:hover:text-white'
                    }`}
                  >
                    {thread.pinned && (
                      <Pin className="h-3 w-3 shrink-0 text-[#0076F2] dark:text-[#CEFF00]" />
                    )}
                    <span className="truncate">
                      {thread.title || 'New session'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteThread(thread.id);
                    }}
                    aria-label={`Delete thread ${thread.title}`}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-md text-[#83868C] opacity-0 transition-opacity duration-150 hover:text-[#E7000B] dark:text-[#6F7883] dark:hover:text-[#F87171] group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>

                  <AnimatePresence>
                    {isMenuOpen && (
                      <motion.div
                        role="menu"
                        aria-label="Chat options"
                        initial={{ opacity: 0, y: -2 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -2 }}
                        transition={{ duration: 0.14, ease: MINIMAL_EASE }}
                        className="mt-1 mb-1.5 flex items-center gap-1.5 rounded-lg border border-[#DFE1E5] bg-[#FFFFFF] p-1.5 shadow-lg dark:border-[#232931] dark:bg-[#0B0D0F] dark:shadow-xl"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onTogglePinThread(thread.id);
                            setMenuThreadId(null);
                          }}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#F3F5F9] px-2.5 py-2 text-xs font-medium text-[#171717] transition-colors duration-150 hover:bg-[#EAECEF] dark:bg-[#12161B] dark:text-white dark:hover:bg-[#191F26] whitespace-nowrap"
                        >
                          {thread.pinned ? (
                            <>
                              <PinOff className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                              <span>Unpin chat</span>
                            </>
                          ) : (
                            <>
                              <Pin className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                              <span>Pin chat</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuThreadId(null);
                            onDeleteThread(thread.id);
                          }}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#FEF2F2] px-2.5 py-2 text-xs font-medium text-[#E7000B] transition-colors duration-150 hover:bg-[#FEE2E2] dark:bg-[#1B1113] dark:text-[#FCA5A5] dark:hover:bg-[#281619] whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#E7000B] dark:text-[#F87171]" />
                          <span>Delete chat</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Desktop collapsible sidebar */}
          <motion.aside
            key="desktop-sidebar"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.18, ease: MINIMAL_EASE }}
            className="hidden w-[240px] shrink-0 border-r border-[#DFE1E5] dark:border-[#161A1F] lg:block"
          >
            {content}
          </motion.aside>

          {/* Mobile slide-over drawer */}
          <div key="mobile-sidebar" className="fixed inset-0 z-40 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: MINIMAL_EASE }}
              className="fixed inset-0 bg-black/30 dark:bg-black/70"
              onClick={onClose}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2, ease: MINIMAL_EASE }}
              className="relative z-10 w-[260px] max-w-[82vw] border-r border-[#DFE1E5] shadow-2xl dark:border-[#161A1F]"
            >
              {content}
            </motion.aside>
          </div>
        </>
      )}
    </AnimatePresence>
  );
};
