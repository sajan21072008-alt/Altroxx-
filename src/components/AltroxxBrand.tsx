import React, { useId } from 'react';

interface AltroxxLogoProps {
  size?: number;
  className?: string;
  spinning?: boolean;
}

const BOLT_PATH = 'M28.5 4L11.8 19.2H17.1L7.5 32L24.2 16.8H18.9L28.5 4Z';

/**
 * Split-ring diagonal lightning emblem for altroxx:
 * azure blue (#0076F2) in light mode matching webholix, acid-lime (#CEFF00) in dark mode.
 */
export const AltroxxMark: React.FC<AltroxxLogoProps> = ({
  size = 28,
  className = '',
  spinning = false,
}) => {
  const rawId = useId();
  const maskId = `altroxx-bolt-mask-${rawId.replace(/:/g, '')}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`text-[#0076F2] dark:text-[#CEFF00] ${spinning ? 'altroxx-think-spin ' : ''}${className}`.trim()}
    >
      <defs>
        <mask id={maskId}>
          <rect width="36" height="36" fill="black" />
          <circle cx="18" cy="18" r="10.2" stroke="white" strokeWidth="3.1" />
          <path
            d={BOLT_PATH}
            fill="black"
            stroke="black"
            strokeWidth="3.1"
            strokeLinejoin="miter"
          />
        </mask>
      </defs>
      <circle
        cx="18"
        cy="18"
        r="10.2"
        stroke="currentColor"
        strokeWidth="3.1"
        mask={`url(#${maskId})`}
      />
      <path d={BOLT_PATH} fill="currentColor" />
    </svg>
  );
};

/**
 * Subtle orbital neural-network SVG backdrop matching webholix light mode and obsidian dark mode.
 */
export const OrbitalBackdrop: React.FC = () => (
  <div
    className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    aria-hidden="true"
  >
    <div
      className="dark:hidden absolute -top-32 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full opacity-40 blur-[120px]"
      style={{
        background:
          'radial-gradient(circle, rgba(0, 118, 242, 0.14) 0%, rgba(0, 113, 227, 0.04) 45%, transparent 72%)',
      }}
    />
    <div
      className="hidden dark:block absolute -top-32 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full opacity-25 blur-[120px]"
      style={{
        background:
          'radial-gradient(circle, rgba(206, 255, 0, 0.22) 0%, rgba(163, 217, 0, 0.06) 45%, transparent 72%)',
      }}
    />
    <svg
      className="absolute inset-0 h-full w-full opacity-[0.65] dark:opacity-[0.42]"
      viewBox="0 0 1200 620"
      fill="none"
      preserveAspectRatio="xMidYMin slice"
      xmlns="http://www.w3.org/2000/svg"
    >
      <circle cx="600" cy="210" r="145" className="stroke-[#DFE1E5] dark:stroke-[#1E242B]" strokeWidth="1" />
      <circle cx="600" cy="210" r="245" className="stroke-[#E4E6EA] dark:stroke-[#1A1F25]" strokeWidth="1" strokeDasharray="4 6" />
      <circle cx="600" cy="210" r="360" className="stroke-[#EAECEF] dark:stroke-[#15191E]" strokeWidth="1" />
      <circle cx="600" cy="210" r="480" className="stroke-[#EFF1F4] dark:stroke-[#12161A]" strokeWidth="1" />

      {/* Node clusters */}
      <g>
        <circle cx="465" cy="145" r="34" className="fill-white stroke-[#DFE1E5] dark:fill-[#111417] dark:stroke-[#242B33]" />
        <circle cx="465" cy="145" r="46" className="stroke-[#0076F2] dark:stroke-[#CEFF00]" strokeOpacity="0.22" />
        <circle cx="465" cy="145" r="4" className="fill-[#0076F2] dark:fill-[#CEFF00]" />
      </g>

      <g>
        <circle cx="628" cy="188" r="42" className="fill-white stroke-[#DFE1E5] dark:fill-[#111417] dark:stroke-[#262D35]" />
        <circle cx="628" cy="188" r="56" className="stroke-[#0076F2] dark:stroke-[#CEFF00]" strokeOpacity="0.28" />
        <path
          d="M628 171L632.2 183.8L645 188L632.2 192.2L628 205L623.8 192.2L611 188L623.8 183.8L628 171Z"
          className="fill-[#0076F2] dark:fill-[#CEFF00]"
        />
      </g>

      <g>
        <circle cx="842" cy="132" r="38" className="fill-white stroke-[#DFE1E5] dark:fill-[#111417] dark:stroke-[#252C34]" />
        <circle cx="842" cy="132" r="52" className="stroke-[#0076F2] dark:stroke-[#CEFF00]" strokeOpacity="0.18" />
        <rect x="833" y="123" width="18" height="18" rx="4" className="stroke-[#171717] dark:stroke-[#E2E8F0]" strokeWidth="1.5" />
      </g>

      <g>
        <circle cx="342" cy="272" r="26" className="fill-white stroke-[#DFE1E5] dark:fill-[#111417] dark:stroke-[#222830]" />
        <circle cx="342" cy="272" r="5" className="fill-[#0076F2] dark:fill-[#9EC400]" />
      </g>

      <g>
        <circle cx="770" cy="296" r="24" className="fill-white stroke-[#DFE1E5] dark:fill-[#111417] dark:stroke-[#222830]" />
        <circle cx="770" cy="296" r="34" className="stroke-[#0076F2] dark:stroke-[#CEFF00]" strokeOpacity="0.15" />
        <circle cx="770" cy="296" r="4" className="fill-[#0076F2] dark:fill-[#CEFF00]" />
      </g>

      {/* Subtle orbiting dots */}
      <circle cx="520" cy="96" r="2.5" className="fill-[#A1A4AA] dark:fill-[#64748B]" />
      <circle cx="540" cy="275" r="3" className="fill-[#0076F2] dark:fill-[#CEFF00]" fillOpacity="0.55" />
      <circle cx="712" cy="112" r="2" className="fill-[#A1A4AA]" />
      <circle cx="402" cy="212" r="2.5" className="fill-[#0076F2] dark:fill-[#CEFF00]" fillOpacity="0.4" />
      <circle cx="892" cy="238" r="2.5" className="fill-[#A1A4AA] dark:fill-[#64748B]" />
    </svg>
  </div>
);
