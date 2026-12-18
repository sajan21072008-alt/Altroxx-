import React from 'react';
import { LogIn, PanelLeft, Plus, SlidersHorizontal } from 'lucide-react';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import { AltroxxMark } from './AltroxxBrand';
import type { ActiveSection } from '../types/chat';

interface TopBarProps {
  activeSection: ActiveSection;
  isSidebarOpen: boolean;
  user: User | null;
  authBusy: boolean;
  onSelectSection: (section: ActiveSection) => void;
  onNewChat: () => void;
  onToggleSidebar: () => void;
  onOpenConfig: () => void;
  onLogin: () => void;
}

const MINIMAL_EASE = [0.22, 1, 0.36, 1] as const;

export const TopBar: React.FC<TopBarProps> = ({
  activeSection,
  isSidebarOpen,
  user,
  authBusy,
  onSelectSection,
  onNewChat,
  onToggleSidebar,
  onOpenConfig,
  onLogin,
}) => {
  const isChatActive = activeSection === 'chat';
  const isOverviewActive =
    activeSection === 'overview' || activeSection === 'subscription';

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-8 border-b border-[#DFE1E5]/70 bg-[#F9FAFB]/80 px-4 backdrop-blur-xl sm:px-6 dark:border-[#14171B] dark:bg-[#060708]/90">
      {/* Zone 1: Brand wordmark + sidebar toggle */}
      <div className="flex items-center gap-3 shrink-0">
        {isChatActive && (
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={isSidebarOpen ? 'Hide threads' : 'Show threads'}
            aria-expanded={isSidebarOpen}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0076F2] dark:focus-visible:outline-[#CEFF00] ${
              isSidebarOpen
                ? 'bg-[#0076F2]/10 text-[#0076F2] dark:bg-[#171C21] dark:text-[#CEFF00]'
                : 'text-[#6B6E75] hover:bg-[#F3F5F9] hover:text-[#171717] dark:text-[#8E97A2] dark:hover:bg-[#14181C] dark:hover:text-white'
            }`}
          >
            <PanelLeft className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onSelectSection('chat')}
          className="flex items-center gap-2 text-left transition-opacity duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0076F2] dark:focus-visible:outline-[#CEFF00] whitespace-nowrap shrink-0"
        >
          <AltroxxMark size={22} />
          <span className="font-display text-base font-bold tracking-tight text-[#171717] dark:text-white">
            altroxx
          </span>
        </button>
      </div>

      {/* Zone 2: Minimal single-line navigation links */}
      <nav
        aria-label="Primary navigation"
        className="hidden md:flex items-center gap-3 text-xs font-medium"
      >
        <button
          type="button"
          onClick={() => onSelectSection('chat')}
          className={`relative whitespace-nowrap shrink-0 rounded-full border px-3.5 py-1 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0076F2] dark:focus-visible:outline-[#CEFF00] ${
            isChatActive
              ? 'border-transparent text-[#0076F2] dark:text-[#CEFF00]'
              : 'border-[#DFE1E5] bg-[#FFFFFF] text-[#6B6E75] hover:border-[#0076F2]/40 hover:text-[#171717] dark:border-[#1E242B] dark:bg-[#0B0D0F] dark:text-[#8E97A2] dark:hover:border-[#CEFF00]/45 dark:hover:text-white'
          }`}
        >
          {isChatActive && (
            <motion.span
              layoutId="topbar-active-nav"
              transition={{ duration: 0.2, ease: MINIMAL_EASE }}
              className="pointer-events-none absolute inset-0 rounded-full border border-[#0076F2]/30 bg-[#0076F2]/10 dark:border-[#CEFF00]/70 dark:bg-[#12170C]"
            />
          )}
          <span className="relative z-10">Chat</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectSection('overview')}
          className={`relative whitespace-nowrap shrink-0 rounded-full border px-3.5 py-1 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0076F2] dark:focus-visible:outline-[#CEFF00] ${
            isOverviewActive
              ? 'border-transparent text-[#0076F2] dark:text-[#CEFF00]'
              : 'border-[#DFE1E5] bg-[#FFFFFF] text-[#6B6E75] hover:border-[#0076F2]/40 hover:text-[#171717] dark:border-[#1E242B] dark:bg-[#0B0D0F] dark:text-[#8E97A2] dark:hover:border-[#CEFF00]/45 dark:hover:text-white'
          }`}
        >
          {isOverviewActive && (
            <motion.span
              layoutId="topbar-active-nav"
              transition={{ duration: 0.2, ease: MINIMAL_EASE }}
              className="pointer-events-none absolute inset-0 rounded-full border border-[#0076F2]/30 bg-[#0076F2]/10 dark:border-[#CEFF00]/70 dark:bg-[#12170C]"
            />
          )}
          <span className="relative z-10">Overview</span>
        </button>
      </nav>

      {/* Zone 3: Overview / Subscription displays Log in only when signed out; Chat displays New Chat */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenConfig}
          aria-label="Open settings"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DFE1E5] bg-[#FFFFFF] text-[#6B6E75] shadow-2xs transition-colors duration-150 hover:bg-[#F3F5F9] hover:text-[#171717] dark:border-[#1E242B] dark:bg-[#0B0D0F] dark:text-[#9CA5B0] dark:shadow-none dark:hover:border-[#CEFF00]/45 dark:hover:bg-[#0B0D0F] dark:hover:text-white"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>
        <AnimatePresence mode="wait" initial={false}>
          {activeSection === 'overview' || activeSection === 'subscription' ? (
            !user ? (
              <motion.button
                key="action-login"
                type="button"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14, ease: MINIMAL_EASE }}
                onClick={onLogin}
                disabled={authBusy}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0076F2] px-3.5 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#0066D6] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0076F2] dark:bg-[#CEFF00] dark:text-[#090B0C] dark:shadow-none dark:hover:bg-[#DCFF4D] dark:focus-visible:outline-[#CEFF00] whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5 stroke-[2.25]" />
                <span>{authBusy ? 'Signing in...' : 'Log in'}</span>
              </motion.button>
            ) : null
          ) : (
            <motion.button
              key="action-newchat"
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: MINIMAL_EASE }}
              onClick={() => {
                onNewChat();
                onSelectSection('chat');
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0076F2] px-3.5 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#0066D6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0076F2] dark:bg-[#CEFF00] dark:text-[#090B0C] dark:shadow-none dark:hover:bg-[#DCFF4D] dark:focus-visible:outline-[#CEFF00] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
              <span>New Chat</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
};
