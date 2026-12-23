'use client';

import React from 'react';

const SNOWFLAKES = [
  { left: '4%', size: 7, dur: '11s', delay: '-1s' },
  { left: '11%', size: 10, dur: '15s', delay: '-4s' },
  { left: '18%', size: 6, dur: '10s', delay: '-7s' },
  { left: '25%', size: 9, dur: '14s', delay: '-2s' },
  { left: '33%', size: 7, dur: '12s', delay: '-9s' },
  { left: '41%', size: 11, dur: '16s', delay: '-3s' },
  { left: '49%', size: 6, dur: '11s', delay: '-6s' },
  { left: '57%', size: 9, dur: '13s', delay: '-8s' },
  { left: '64%', size: 7, dur: '10.5s', delay: '-1.5s' },
  { left: '72%', size: 10, dur: '15.5s', delay: '-5s' },
  { left: '79%', size: 6, dur: '11.5s', delay: '-3.5s' },
  { left: '86%', size: 9, dur: '14.5s', delay: '-10s' },
  { left: '93%', size: 7, dur: '12.5s', delay: '-2.5s' },
];

const BULB_COLORS = ['#EF4444', '#FACC15', '#87BD40', '#38BDF8', '#F97316'];

/** Lapisan salju tipis melayang tanpa mengganggu klik maupun keterbacaan angka rak */
export function SnowfallOverlay({ subtle = false }: { subtle?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-30 overflow-hidden ${
        subtle ? 'opacity-45' : 'opacity-70'
      }`}
    >
      {SNOWFLAKES.map((sf, idx) => (
        <svg
          key={idx}
          viewBox="0 0 24 24"
          className="xmas-snowflake absolute -top-4 text-sky-200 drop-shadow-[0_0_2px_rgba(148,163,184,0.65)]"
          style={{
            left: sf.left,
            width: `${sf.size}px`,
            height: `${sf.size}px`,
            animationDuration: sf.dur,
            animationDelay: sf.delay,
          }}
        >
          <path
            fill="currentColor"
            d="M11 2h2v4.17l2.59-2.58L17 5l-4 4v2h2l4-4 1.41 1.41L17.83 11H22v2h-4.17l2.58 2.59L19 17l-4-4h-2v2l4 4-1.41 1.41L13 17.83V22h-2v-4.17l-2.59 2.58L7 19l4-4v-2H9l-4 4-1.41-1.41L6.17 13H2v-2h4.17L3.59 8.41 5 7l4 4h2V9L7 5l1.41-1.41L11 6.17V2Z"
          />
        </svg>
      ))}
    </div>
  );
}

/** Untaian lampu Natal berkedip halus di tepi bawah header */
export function ChristmasLightsStrip({ count = 18 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative flex h-2.5 w-full items-start justify-around overflow-hidden px-2"
    >
      <div className="absolute top-0 right-0 left-0 h-[1.5px] bg-[#0F2418]/70" />
      {Array.from({ length: count }, (_, idx) => {
        const color = BULB_COLORS[idx % BULB_COLORS.length];
        return (
          <span
            key={idx}
            className="xmas-bulb mt-[1px] h-2 w-1.5 rounded-b-full"
            style={{
              backgroundColor: color,
              boxShadow: `0 0 6px 1px ${color}`,
              animationDelay: `${(idx % 5) * 0.35}s`,
            }}
          />
        );
      })}
    </div>
  );
}

/** Ikon SVG Topi Santa ringkas */
export function SantaHatIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
      <path d="M4 17C5.5 10 10 5 16 5c2.2 0 4 1.5 4.6 3.5l-2.4.7C17 7.6 15.2 9.5 14.5 17H4Z" fill="#DC2626" />
      <rect x="3" y="16" width="14" height="3.5" rx="1.75" fill="#FDFDFD" />
      <circle cx="20.2" cy="9.6" r="2.2" fill="#FDFDFD" />
    </svg>
  );
}

/** Ikon SVG Pohon Natal ringkas */
export function ChristmasTreeIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
      <polygon points="12,1.8 13,4.2 15.6,4.5 13.6,6.1 14.2,8.6 12,7.2 9.8,8.6 10.4,6.1 8.4,4.5 11,4.2" fill="#FACC15" />
      <polygon points="12,6 6.5,12.5 17.5,12.5" fill="#15803D" />
      <polygon points="12,9.5 5,16.5 19,16.5" fill="#166534" />
      <polygon points="12,13 4,20 20,20" fill="#14532D" />
      <rect x="10.4" y="20" width="3.2" height="2.8" rx="0.5" fill="#78350F" />
      <circle cx="10.5" cy="11.5" r="1" fill="#EF4444" />
      <circle cx="14" cy="15" r="1" fill="#FACC15" />
      <circle cx="9.2" cy="18" r="1" fill="#38BDF8" />
      <circle cx="14.6" cy="18.2" r="1" fill="#EF4444" />
    </svg>
  );
}

/** Ikon SVG Daun Holly & Beri Merah */
export function HollyIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
      <path d="M12 13C9 9.5 5.5 8.5 3 10.5c1.5 2 1 4.5 3.5 5.5 2 .8 4-.5 5.5-3Z" fill="#15803D" />
      <path d="M12 13c3-3.5 6.5-4.5 9-2.5-1.5 2-1 4.5-3.5 5.5-2 .8-4-.5-5.5-3Z" fill="#166534" />
      <circle cx="12" cy="13.8" r="2.2" fill="#DC2626" />
      <circle cx="10" cy="15.8" r="1.8" fill="#EF4444" />
      <circle cx="14" cy="15.8" r="1.8" fill="#B91C1C" />
    </svg>
  );
}
