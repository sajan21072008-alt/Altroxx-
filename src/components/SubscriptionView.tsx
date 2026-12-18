import React from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  SUBSCRIPTION_PLANS,
  type SubscriptionPlan,
  type SubscriptionPlanId,
} from '../lib/firebase';

interface SubscriptionViewProps {
  user: User | null;
  authError: string | null;
  activePlanId: SubscriptionPlanId | null;
  savingPlanId: SubscriptionPlanId | null;
  onBack: () => void;
  onSelectPlan: (plan: SubscriptionPlan) => void;
}

export const SubscriptionView: React.FC<SubscriptionViewProps> = ({
  user,
  authError,
  activePlanId,
  savingPlanId,
  onBack,
  onSelectPlan,
}) => {
  return (
    <div className="relative flex-1 overflow-y-auto bg-[#F9FAFB] px-5 py-10 sm:px-8 sm:py-14 dark:bg-[#060708]">
      <div className="mx-auto max-w-6xl">
        <button
          type="button"
          onClick={onBack}
          className="mb-8 inline-flex h-9 items-center gap-2 rounded-full border border-[#DFE1E5] bg-[#FFFFFF] px-4 text-xs font-medium text-[#171717] shadow-xs transition-colors duration-150 hover:bg-[#F3F5F9] dark:rounded-lg dark:border-[#1E2329] dark:bg-[#0B0D0F] dark:text-[#C4CCD4] dark:shadow-none dark:hover:border-[#CEFF00]/60 dark:hover:bg-[#0B0D0F] dark:hover:text-white whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Overview</span>
        </button>

        <div className="mb-10 border-b border-[#DFE1E5] pb-8 dark:border-[#161A1F]">
          <p className="mb-2 text-xs font-medium text-[#0076F2] dark:text-[#CEFF00]">
            Altroxx Universe Plans
          </p>
          <h1
            className="font-display text-3xl font-bold tracking-tight text-[#171717] sm:text-4xl dark:text-white"
            style={{ textWrap: 'balance' }}
          >
            Subscription
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#6B6E75] dark:text-[#9CA5B0]">
            {user
              ? `Signed in as ${user.email || user.displayName || 'your account'}. Choose a plan below to save it to your account — big subscriptions include 20% savings.`
              : 'Select the app capacity that fits your workflow and sign in to activate it. Big subscriptions include a 20% discount.'}
          </p>
        </div>

        {authError && (
          <div className="mb-6 rounded-xl border border-[#E7000B]/35 bg-[#FEF2F2] px-4 py-3 text-xs text-[#E7000B] dark:border-[#DC2626]/40 dark:bg-[#181012] dark:text-[#FCA5A5]">
            {authError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const isSelected = activePlanId === plan.id;
            const isSaving = savingPlanId === plan.id;
            const appLabel =
              plan.appLimit === -1
                ? 'Unlimited apps'
                : plan.appLimit === 1
                  ? '1 app'
                  : `${plan.appLimit} apps`;

            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-3xl border p-6 transition-all duration-150 dark:rounded-xl ${
                  isSelected
                    ? 'border-[#0076F2]/30 bg-[#FFFFFF] ring-1 ring-[#0076F2]/20 shadow-[0_20px_50px_-20px_rgba(0,113,227,0.25)] dark:border-[#CEFF00] dark:bg-[#0D1009] dark:ring-0 dark:shadow-none'
                    : 'border-[#DFE1E5]/80 bg-[#FFFFFF] shadow-xs hover:border-[#0076F2]/30 dark:border-[#1E2329] dark:bg-[#0B0D0F] dark:shadow-none dark:hover:border-[#2C343D]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-semibold text-[#171717] dark:text-white">
                      {plan.name}
                    </h2>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0076F2] dark:text-[#CEFF00]">
                        <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                        <span>Active</span>
                      </span>
                    )}
                  </div>

                  <div className="mt-4 flex items-baseline gap-2.5">
                    <span className="font-display text-3xl font-bold text-[#171717] font-tabular dark:text-[#CEFF00]">
                      ${plan.priceUsd}
                    </span>
                    <span className="text-sm font-medium text-[#6B6E75] font-tabular dark:text-[#C4CCD4]">
                      · {appLabel}
                    </span>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-[#6B6E75] dark:text-[#9CA5B0]">
                    {plan.summary}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectPlan(plan)}
                  disabled={Boolean(savingPlanId)}
                  className={`mt-6 inline-flex h-11 w-full items-center justify-center rounded-full text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 disabled:opacity-60 dark:rounded-lg ${
                    isSelected
                      ? 'border border-[#0076F2]/30 bg-[#0076F2]/10 text-[#0076F2] dark:border-[#CEFF00]/60 dark:bg-[#171E0E] dark:text-[#CEFF00]'
                      : 'bg-[#0076F2] text-white shadow hover:bg-[#0066D6] dark:bg-[#CEFF00] dark:text-[#090B0C] dark:shadow-none dark:hover:bg-[#DCFF4D]'
                  }`}
                >
                  {isSaving
                    ? 'Saving...'
                    : isSelected
                      ? 'Active Plan'
                      : user
                        ? `Choose ${plan.name}`
                        : `Sign in & Choose ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
