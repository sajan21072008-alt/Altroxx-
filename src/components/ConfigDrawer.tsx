import React from 'react';
import { LogIn, LogOut, Moon, ShieldCheck, Sun, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import { useClerkBridge } from '../lib/clerk';

export type ThemeMode = 'dark' | 'light';

interface ConfigDrawerProps {
  isOpen: boolean;
  theme: ThemeMode;
  customInstruction: string;
  user: User | null;
  authBusy: boolean;
  onClose: () => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeCustomInstruction: (value: string) => void;
  onLogin: () => void;
  onLogout: () => void;
}

const SMOOTH_EASE = [0.22, 1, 0.36, 1] as const;

export const ConfigDrawer: React.FC<ConfigDrawerProps> = ({
  isOpen,
  theme,
  customInstruction,
  user,
  authBusy,
  onClose,
  onChangeTheme,
  onChangeCustomInstruction,
  onLogin,
  onLogout,
}) => {
  const clerk = useClerkBridge();

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: SMOOTH_EASE }}
            className="fixed inset-0 bg-black/30 backdrop-blur-xs dark:bg-black/70"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.aside
            aria-label="Settings"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            className="relative z-10 flex h-full w-full max-w-[380px] flex-col border-l border-[#DFE1E5] bg-[#FFFFFF] text-[#171717] shadow-2xl dark:border-[#16191E] dark:bg-[#060708] dark:text-[#E6EAEE]"
          >
            <div className="flex items-center justify-between border-b border-[#DFE1E5] px-5 py-4 dark:border-[#1E2329]">
              <div>
                <h2 className="font-display text-base font-semibold text-[#171717] dark:text-white">
                  Settings
                </h2>
                <p className="text-xs text-[#6B6E75] dark:text-[#8E97A2]">
                  Customize appearance, instructions, and account
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DFE1E5] bg-[#F9FAFB] text-[#6B6E75] transition-colors duration-150 hover:bg-[#F3F5F9] hover:text-[#171717] dark:border-[#22272D] dark:bg-transparent dark:text-[#9CA5B0] dark:hover:border-[#CEFF00]/45 dark:hover:bg-transparent dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-5">
              {/* Theme mode selector */}
              <div>
                <p className="mb-2 text-xs font-semibold text-[#2E3035] dark:text-[#C4CCD4]">
                  Appearance
                </p>
                <div
                  role="group"
                  aria-label="Theme mode"
                  className="grid grid-cols-2 gap-1 rounded-full border border-[#DFE1E5] bg-[#F9FAFB] p-1 shadow-xs dark:border-[#22272D] dark:bg-[#0B0D0F] dark:shadow-none"
                >
                  <button
                    type="button"
                    onClick={() => onChangeTheme('light')}
                    aria-pressed={theme === 'light'}
                    className={`inline-flex h-9 items-center justify-center gap-2 rounded-full px-3 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                      theme === 'light'
                        ? 'bg-[#0076F2] text-white shadow-[0_4px_16px_-4px_rgba(0,113,227,0.5)]'
                        : 'text-[#6B6E75] hover:text-[#171717] dark:text-[#8E97A2] dark:hover:text-white'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    <span>Light</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTheme('dark')}
                    aria-pressed={theme === 'dark'}
                    className={`inline-flex h-9 items-center justify-center gap-2 rounded-full px-3 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                      theme === 'dark'
                        ? 'bg-[#CEFF00] text-[#090B0C]'
                        : 'text-[#6B6E75] hover:text-[#171717] dark:text-[#8E97A2] dark:hover:text-white'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    <span>Dark</span>
                  </button>
                </div>
              </div>

              <div className="border-t border-[#DFE1E5] pt-5 dark:border-[#1E2329]">
                <label
                  htmlFor="altroxx-custom-instruction"
                  className="mb-2 block text-xs font-semibold text-[#2E3035] dark:text-[#C4CCD4]"
                >
                  Custom System Instructions
                </label>
                <textarea
                  id="altroxx-custom-instruction"
                  rows={6}
                  value={customInstruction}
                  onChange={(e) => onChangeCustomInstruction(e.target.value)}
                  placeholder="Optional persistent guidelines for altroxx (e.g., preferred stack, formatting rules, tone)..."
                  className="w-full rounded-xl border border-[#DFE1E5] bg-[#FFFFFF] p-3 text-sm text-[#171717] placeholder-[#83868C] shadow-2xs transition-colors duration-150 focus:border-[#0076F2] focus:outline-none dark:border-[#22272D] dark:bg-[#0B0D0F] dark:text-white dark:placeholder-[#6A737E] dark:shadow-none dark:focus:border-[#CEFF00]"
                />
              </div>

              <div className="border-t border-[#DFE1E5] pt-5 dark:border-[#1E2329]">
                <p className="mb-2 text-xs font-semibold text-[#2E3035] dark:text-[#C4CCD4]">
                  Account
                </p>
                {user ? (
                  <div className="space-y-3">
                    <p className="truncate text-xs text-[#6B6E75] dark:text-[#8E97A2]">
                      Signed in as{' '}
                      <span className="font-medium text-[#171717] dark:text-white">
                        {user.email || user.displayName || 'Account'}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={onLogout}
                      disabled={authBusy}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#DFE1E5] bg-[#F9FAFB] px-4 text-xs font-semibold text-[#171717] shadow-2xs transition-colors duration-150 hover:bg-[#F3F5F9] disabled:opacity-60 dark:rounded-lg dark:border-[#2A313A] dark:bg-[#0B0D0F] dark:text-[#E6EAEE] dark:shadow-none dark:hover:border-[#CEFF00]/55 dark:hover:bg-[#0B0D0F] dark:hover:text-white"
                    >
                      <LogOut className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                      <span>{authBusy ? 'Signing out...' : 'Log out'}</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onLogin}
                    disabled={authBusy}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#DFE1E5] bg-[#F9FAFB] px-4 text-xs font-semibold text-[#171717] shadow-2xs transition-colors duration-150 hover:bg-[#F3F5F9] disabled:opacity-60 dark:rounded-lg dark:border-[#2A313A] dark:bg-[#0B0D0F] dark:text-[#E6EAEE] dark:shadow-none dark:hover:border-[#CEFF00]/55 dark:hover:bg-[#0B0D0F] dark:hover:text-white"
                  >
                    <LogIn className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                    <span>{authBusy ? 'Signing in...' : 'Log in'}</span>
                  </button>
                )}

                {clerk.configured && (
                  <div className="mt-4 space-y-2 border-t border-[#DFE1E5]/70 pt-4 dark:border-[#1E2329]">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#6B6E75] dark:text-[#8E97A2]">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                      <span>Clerk Session</span>
                    </p>
                    {clerk.isSignedIn && clerk.user ? (
                      <div className="space-y-2.5">
                        <p className="truncate text-xs text-[#6B6E75] dark:text-[#8E97A2]">
                          Clerk user:{' '}
                          <span className="font-medium text-[#171717] dark:text-white">
                            {clerk.user.email || clerk.user.fullName || clerk.user.id}
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() => void clerk.signOut()}
                          className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-full border border-[#DFE1E5] bg-[#F9FAFB] px-4 text-xs font-semibold text-[#171717] shadow-2xs transition-colors duration-150 hover:bg-[#F3F5F9] dark:rounded-lg dark:border-[#2A313A] dark:bg-[#0B0D0F] dark:text-[#E6EAEE] dark:shadow-none dark:hover:border-[#CEFF00]/55 dark:hover:text-white"
                        >
                          <LogOut className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                          <span>Sign out of Clerk</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={clerk.signIn}
                        disabled={!clerk.ready}
                        className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-full border border-[#DFE1E5] bg-[#F9FAFB] px-4 text-xs font-semibold text-[#171717] shadow-2xs transition-colors duration-150 hover:bg-[#F3F5F9] disabled:opacity-60 dark:rounded-lg dark:border-[#2A313A] dark:bg-[#0B0D0F] dark:text-[#E6EAEE] dark:shadow-none dark:hover:border-[#CEFF00]/55 dark:hover:text-white"
                      >
                        <LogIn className="h-3.5 w-3.5 text-[#0076F2] dark:text-[#CEFF00]" />
                        <span>Sign in with Clerk</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="border-t border-[#DFE1E5] p-4 dark:border-[#1E2329]">
              <button
                type="button"
                onClick={onClose}
                className="h-10 w-full rounded-full bg-[#0076F2] text-sm font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-[#0066D6] dark:rounded-lg dark:bg-[#CEFF00] dark:text-[#090B0C] dark:shadow-none dark:hover:bg-[#DCFF4D]"
              >
                Done
              </button>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
