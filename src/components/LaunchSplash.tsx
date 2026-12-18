import React from 'react';
import { motion } from 'motion/react';
import { AltroxxMark } from './AltroxxBrand';

const MINIMAL_EASE = [0.22, 1, 0.36, 1] as const;

export const LaunchSplash: React.FC = () => {
  return (
    <motion.div
      key="altroxx-launch-splash"
      role="status"
      aria-label="Loading altroxx"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.28, ease: MINIMAL_EASE }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#F9FAFB] px-6 select-none dark:bg-[#060708]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[260px] w-[260px] rounded-full bg-[radial-gradient(circle,rgba(0,118,242,0.12)_0%,transparent_70%)] blur-3xl dark:bg-[radial-gradient(circle,rgba(206,255,0,0.14)_0%,transparent_70%)]"
      />

      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: MINIMAL_EASE }}
        className="relative z-10 flex flex-col items-center text-center"
      >
        <div className="relative flex items-center justify-center py-2">
          <AltroxxMark size={52} spinning />
        </div>

        <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-[#171717] dark:text-white">
          altroxx
        </h1>
        <p className="mt-1 text-xs font-medium text-[#6B6E75] dark:text-[#8E97A2]">
          Prompt-to-apps builder agent
        </p>

        <div className="mt-7 h-0.5 w-36 overflow-hidden rounded-full bg-[#DFE1E5] dark:bg-[#161B21]">
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 3.0, ease: [0.3, 0.7, 0.3, 1] }}
            style={{ transformOrigin: 'left center' }}
            className="h-full w-full rounded-full bg-[#0076F2] dark:bg-[#CEFF00]"
          />
        </div>
      </motion.div>
    </motion.div>
  );
};
