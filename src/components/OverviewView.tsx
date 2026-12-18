import React from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { OrbitalBackdrop } from './AltroxxBrand';

interface OverviewViewProps {
  onOpenChat: () => void;
  onOpenSubscription: () => void;
}

const REASONS = [
  {
    index: '01',
    title: 'Affordable prices',
    description: 'Start building from just $5 per app with zero hidden fees.',
  },
  {
    index: '02',
    title: 'Less time consuming',
    description: 'Go from idea to working app in minutes instead of weeks.',
  },
  {
    index: '03',
    title: 'Discount on big subscription',
    description:
      'Get 20% off big plans—10 apps ($40), 100 apps ($80), or Unlimited ($799).',
  },
  {
    index: '04',
    title: 'Full APK production',
    description: 'Clean builds structured for complete Android APK release.',
  },
];

export const OverviewView: React.FC<OverviewViewProps> = ({
  onOpenChat,
  onOpenSubscription,
}) => {
  return (
    <div className="relative flex-1 overflow-y-auto bg-[#F9FAFB] dark:bg-[#060708]">
      {/* Hero section */}
      <section className="relative overflow-hidden border-b border-[#DFE1E5] px-5 pt-16 pb-16 sm:px-8 sm:pt-24 sm:pb-20 dark:border-[#1A1F25]">
        <OrbitalBackdrop />

        <div className="relative z-10 mx-auto max-w-4xl text-left sm:text-center">
          <p className="mb-4 text-sm font-medium text-[#0076F2] dark:text-[#CEFF00]">
            Altroxx Universe
          </p>

          <h1
            className="mx-auto max-w-3xl font-display font-bold tracking-tight text-[#171717] dark:text-white"
            style={{
              fontSize: 'clamp(2.25rem, 4.5vw, 3.85rem)',
              lineHeight: 1.08,
              textWrap: 'balance',
            }}
          >
            Altroxx is a prompt-to-apps builder agent.
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-[#6B6E75] sm:text-lg dark:text-[#9CA5B0]">
            It helps you build complete apps without knowing any coding or
            technical knowledge—you just need to describe your app.
          </p>

          {/* Primary Open Chat button with Subscription page button directly below */}
          <div className="mt-9 flex flex-col items-stretch gap-3.5 sm:items-center">
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-[#0076F2] px-6 text-sm font-semibold text-white shadow-[0_4px_16px_-4px_rgba(0,113,227,0.5)] transition-colors duration-150 hover:bg-[#0066D6] dark:rounded-xl dark:bg-[#CEFF00] dark:text-[#090B0C] dark:shadow-none dark:hover:bg-[#DCFF4D] sm:w-64 whitespace-nowrap shrink-0"
            >
              <span>Open altroxx Chat</span>
              <ArrowRight className="h-4 w-4 stroke-[2.25]" />
            </button>

            <button
              type="button"
              onClick={onOpenSubscription}
              className="group/sub relative w-full rounded-full p-[1px] bg-[linear-gradient(180deg,rgba(0,118,242,0.35)_0%,#DFE1E5_48%,#DFE1E5_100%)] shadow-xs transition-shadow duration-150 hover:shadow-[0_10px_28px_-10px_rgba(0,113,227,0.22)] dark:rounded-xl dark:bg-[linear-gradient(180deg,rgba(206,255,0,0.48)_0%,rgba(34,40,48,0.92)_48%,#171C22_100%)] dark:shadow-[0_0_24px_-6px_rgba(206,255,0,0.24)] dark:hover:shadow-[0_0_28px_-4px_rgba(206,255,0,0.36)] sm:w-64"
            >
              <span className="relative flex h-11 w-full items-center justify-between overflow-hidden rounded-full bg-[#FFFFFF] px-5 text-sm font-medium text-[#171717] transition-colors duration-150 group-hover/sub:bg-[#F3F5F9] dark:rounded-[11px] dark:bg-[#0B0D0F] dark:text-white dark:group-hover/sub:bg-[#101417]">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#0076F2]/55 to-transparent opacity-75 transition-opacity duration-150 group-hover/sub:opacity-100 dark:via-[#CEFF00]/80"
                />
                <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
                  <Sparkles className="h-4 w-4 text-[#0076F2] dark:text-[#CEFF00]" />
                  <span>Subscription</span>
                </span>
                <ArrowRight className="h-4 w-4 text-[#6B6E75] transition-transform duration-150 group-hover/sub:translate-x-0.5 group-hover/sub:text-[#0076F2] dark:text-[#8E97A2] dark:group-hover/sub:text-[#CEFF00]" />
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Why you should build app from altroxx */}
      <section className="mx-auto max-w-5xl px-5 py-16 sm:px-8">
        <div className="mb-10">
          <h2
            className="font-display text-2xl font-semibold tracking-tight text-[#171717] sm:text-3xl dark:text-white"
            style={{ textWrap: 'balance' }}
          >
            Why you should build app from altroxx
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {REASONS.map((item) => (
            <div
              key={item.index}
              className="rounded-3xl border border-[#DFE1E5]/80 bg-[#FFFFFF] p-6 shadow-xs transition-colors duration-150 hover:border-[#0076F2]/30 dark:rounded-xl dark:border-[#1E2329] dark:bg-[#0B0D0F] dark:shadow-none dark:hover:border-[#2C343D]"
            >
              <div className="font-mono text-xs font-medium text-[#0076F2] font-tabular dark:text-[#CEFF00]">
                {item.index}.
              </div>
              <h3 className="mt-3 font-display text-lg font-semibold text-[#171717] dark:text-white">
                {item.title}
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#6B6E75] dark:text-[#9CA5B0]">
                {item.description}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
