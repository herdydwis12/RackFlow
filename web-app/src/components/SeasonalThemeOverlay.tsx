'use client';

import React, { useState, useEffect } from 'react';
import { getThemeConfig, type AppThemeId } from '@/lib/themes';

const PARTICLE_SLOTS = [
  { left: '3%', size: 10, dur: '10.5s', delay: '-1s' },
  { left: '10%', size: 14, dur: '14.5s', delay: '-4s' },
  { left: '18%', size: 9, dur: '10s', delay: '-7s' },
  { left: '26%', size: 13, dur: '13.5s', delay: '-2s' },
  { left: '34%', size: 11, dur: '11.5s', delay: '-9s' },
  { left: '42%', size: 14, dur: '15.5s', delay: '-3s' },
  { left: '50%', size: 9, dur: '10.8s', delay: '-6s' },
  { left: '58%', size: 13, dur: '13s', delay: '-8s' },
  { left: '66%', size: 10, dur: '10.2s', delay: '-1.5s' },
  { left: '74%', size: 14, dur: '15s', delay: '-5s' },
  { left: '82%', size: 10, dur: '11.2s', delay: '-3.5s' },
  { left: '89%', size: 12, dur: '13.8s', delay: '-10s' },
  { left: '95%', size: 11, dur: '12.2s', delay: '-2.2s' },
];

const RAIN_DROPS = Array.from({ length: 30 }, (_, i) => ({
  left: `${2 + i * 3.3}%`,
  height: 18 + (i % 4) * 6,
  dur: `${0.85 + (i % 5) * 0.14}s`,
  delay: `${-(i * 0.19).toFixed(2)}s`,
}));

const XMAS_BULBS = ['#EF4444', '#FACC15', '#87BD40', '#38BDF8', '#F97316'];

const BURST_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

/** Ikon SVG ringkas untuk setiap dari 10 tema global */
export function ThemeIcon({
  theme,
  className = 'h-4 w-4',
}: {
  theme: AppThemeId;
  className?: string;
}) {
  if (theme === 'christmas') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
        <polygon points="12,1.5 13.1,4.2 15.8,4.5 13.7,6.2 14.3,8.8 12,7.3 9.7,8.8 10.3,6.2 8.2,4.5 10.9,4.2" fill="#FACC15" />
        <polygon points="12,6 6.2,12.5 17.8,12.5" fill="#15803D" />
        <polygon points="12,9.5 4.8,16.5 19.2,16.5" fill="#166534" />
        <polygon points="12,13 3.8,20 20.2,20" fill="#14532D" />
        <rect x="10.4" y="20" width="3.2" height="2.8" rx="0.5" fill="#78350F" />
        <circle cx="10" cy="12" r="1.1" fill="#EF4444" />
        <circle cx="14.5" cy="15.2" r="1.1" fill="#FACC15" />
        <circle cx="9.2" cy="18.2" r="1.1" fill="#38BDF8" />
      </svg>
    );
  }
  if (theme === 'ramadhan') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
        <path d="M15.5 3.5A8.5 8.5 0 1 0 20.5 16a6.8 6.8 0 1 1-5-12.5Z" fill="#FACC15" />
        <polygon points="17.5,4.8 18.2,6.8 20.2,7.2 18.6,8.4 19,10.2 17.5,9.1 16,10.2 16.4,8.4 14.8,7.2 16.8,6.8" fill="#FEF08A" />
      </svg>
    );
  }
  if (theme === 'halloween') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
        <path d="M12 4c.5-1.5 1.8-2 2.5-1.5-.3 1-.7 1.8-1 2.5H11c0-.4.5-.6 1-1Z" fill="#15803D" />
        <ellipse cx="12" cy="13.5" rx="8.8" ry="7.2" fill="#EA580C" />
        <polygon points="7.8,11.5 10.2,11.5 9,9.3" fill="#FEF08A" />
        <polygon points="13.8,11.5 16.2,11.5 15,9.3" fill="#FEF08A" />
        <path d="M7.4 15.2 Q12 18.8 16.6 15.2 L15 16.8 L13.5 15.5 L12 17.2 L10.5 15.5 L9 16.8 Z" fill="#FEF08A" />
      </svg>
    );
  }
  if (theme === 'rainy') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
        <path d="M6.8 14.8h10.8a3.5 3.5 0 0 0 .4-6.98A5.5 5.5 0 0 0 7.2 6.6 4 4 0 0 0 6.8 14.8Z" fill="#BAE6FD" />
        <path d="M8.5 17.2 7 21M12.5 17.2 11 21M16.5 17.2 15 21" stroke="#38BDF8" strokeWidth="2.1" strokeLinecap="round" />
      </svg>
    );
  }
  if (theme === 'summer') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
        <circle cx="12" cy="12" r="5.2" fill="#FACC15" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" stroke="#F59E0B" strokeWidth="2.1" strokeLinecap="round" />
        <rect x="8.5" y="10.2" width="3" height="2" rx="0.6" fill="#111827" />
        <rect x="12.5" y="10.2" width="3" height="2" rx="0.6" fill="#111827" />
        <line x1="11.5" y1="11" x2="12.5" y2="11" stroke="#111827" strokeWidth="1" />
      </svg>
    );
  }
  if (theme === 'newyear') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
        <path d="M12 2 14.3 9.2 21.5 12 14.3 14.8 12 22 9.7 14.8 2.5 12 9.7 9.2 12 2Z" fill="#FACC15" />
        <circle cx="5.2" cy="5.2" r="1.6" fill="#38BDF8" />
        <circle cx="18.8" cy="5.8" r="1.4" fill="#F43F5E" />
        <circle cx="18.5" cy="18.5" r="1.6" fill="#A855F7" />
      </svg>
    );
  }
  if (theme === 'imlek') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
        <rect x="8.5" y="2.5" width="7" height="2.2" rx="1" fill="#FACC15" />
        <ellipse cx="12" cy="11.2" rx="7.2" ry="6.5" fill="#DC2626" stroke="#FACC15" strokeWidth="1.2" />
        <path d="M12 4.8v12.8M8.3 5.6c-1.5 3.5-1.5 7.9 0 11.4M15.7 5.6c1.5 3.5 1.5 7.9 0 11.4" stroke="#FACC15" strokeWidth="1" fill="none" />
        <rect x="9.2" y="17.8" width="5.6" height="2" rx="0.8" fill="#FACC15" />
        <path d="M12 19.8v3.2" stroke="#FACC15" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (theme === 'independence') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
        <rect x="3" y="4" width="18" height="8" rx="1.5" fill="#DC2626" />
        <rect x="3" y="12" width="18" height="8" rx="1.5" fill="#FFFFFF" stroke="#D1D5DB" strokeWidth="1" />
        <circle cx="5.5" cy="6.5" r="1" fill="#FEF08A" />
      </svg>
    );
  }
  if (theme === 'batik') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
        <circle cx="12" cy="12" r="9.2" fill="#78350F" stroke="#F59E0B" strokeWidth="1.5" />
        <ellipse cx="12" cy="7.2" rx="2.3" ry="3.3" fill="#FDE68A" />
        <ellipse cx="12" cy="16.8" rx="2.3" ry="3.3" fill="#FDE68A" />
        <ellipse cx="7.2" cy="12" rx="3.3" ry="2.3" fill="#FDE68A" />
        <ellipse cx="16.8" cy="12" rx="3.3" ry="2.3" fill="#FDE68A" />
        <circle cx="12" cy="12" r="2.2" fill="#D97706" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className}>
      <path fill="currentColor" d="M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.18L18.74 8 12 11.82 5.26 8 12 4.18z" />
    </svg>
  );
}

/** 10 Ikon Kendaraan Kustom Lucu Sesuai Tema (untuk Muat Screen 1, Topbar Muat, dll) */
export function ThemedVehicleIcon({
  theme,
  className = 'h-12 w-16',
}: {
  theme: AppThemeId;
  className?: string;
}) {
  if (theme === 'christmas') {
    // Kereta Santa + Karung Kado
    return (
      <svg aria-hidden="true" viewBox="0 0 48 34" className={className}>
        <path d="M5 29 Q12 31 20 31 H38 Q44 31 45 25" fill="none" stroke="#FACC15" strokeWidth="2.8" strokeLinecap="round" />
        <line x1="15" y1="24" x2="15" y2="30" stroke="#FACC15" strokeWidth="2.2" />
        <line x1="33" y1="24" x2="33" y2="30" stroke="#FACC15" strokeWidth="2.2" />
        <path d="M7 14 Q9 24 16 24 H36 Q41 24 41 17 H29 L24 13 H7 Z" fill="#DC2626" stroke="#FEF08A" strokeWidth="1.4" />
        <rect x="11" y="7" width="8" height="7" rx="1.5" fill="#16A34A" stroke="#FEF08A" strokeWidth="1" />
        <line x1="15" y1="7" x2="15" y2="14" stroke="#FEF08A" strokeWidth="1.4" />
        <rect x="20" y="9" width="7" height="5.5" rx="1.2" fill="#FACC15" />
        <circle cx="34" cy="12" r="3" fill="#FDE68A" />
        <path d="M31 10 Q34 4 38 9 Z" fill="#DC2626" />
        <circle cx="38.5" cy="9" r="1.2" fill="#FFFFFF" />
      </svg>
    );
  }
  if (theme === 'ramadhan') {
    // Karavan Lentera Emas & Kubah
    return (
      <svg aria-hidden="true" viewBox="0 0 48 34" className={className}>
        <path d="M6 15 Q16 4 26 15 Z" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="1.2" />
        <rect x="6" y="15" width="22" height="11" rx="2" fill="#059669" stroke="#FDE68A" strokeWidth="1.4" />
        <path d="M16 17 A3.2 3.2 0 1 0 18.5 22 A2.5 2.5 0 1 1 16 17 Z" fill="#FEF08A" />
        <path d="M28 17 H37 L42 22 V26 H28 Z" fill="#047857" stroke="#FDE68A" strokeWidth="1.3" />
        <rect x="33" y="19" width="5" height="3.5" rx="0.8" fill="#FEF3C7" />
        <circle cx="13" cy="28" r="3.4" fill="#1F2937" stroke="#FACC15" strokeWidth="1.3" />
        <circle cx="35" cy="28" r="3.4" fill="#1F2937" stroke="#FACC15" strokeWidth="1.3" />
      </svg>
    );
  }
  if (theme === 'halloween') {
    // Kereta Labu Jack-o-Lantern
    return (
      <svg aria-hidden="true" viewBox="0 0 48 34" className={className}>
        <ellipse cx="22" cy="18" rx="14" ry="10" fill="#EA580C" stroke="#FDBA74" strokeWidth="1.4" />
        <path d="M22 8 Q24 3 27 5" fill="none" stroke="#22C55E" strokeWidth="2.4" strokeLinecap="round" />
        <polygon points="15,16 19,16 17,13" fill="#FEF08A" />
        <polygon points="25,16 29,16 27,13" fill="#FEF08A" />
        <path d="M15 21 Q22 25 29 21" fill="none" stroke="#FEF08A" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M36 10 Q40 6 44 10 Q41 11 40 13 Q39 11 36 10 Z" fill="#A855F7" />
        <circle cx="14" cy="29" r="3.5" fill="#1E1B4B" stroke="#F59E0B" strokeWidth="1.4" />
        <circle cx="30" cy="29" r="3.5" fill="#1E1B4B" stroke="#F59E0B" strokeWidth="1.4" />
      </svg>
    );
  }
  if (theme === 'rainy') {
    // Perahu-Truk Amfibi dengan Payung Besar di Atasnya
    return (
      <svg aria-hidden="true" viewBox="0 0 48 34" className={className}>
        <path d="M11 12 Q24 1 37 12 Z" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="1.3" />
        <line x1="24" y1="12" x2="24" y2="17" stroke="#E0F2FE" strokeWidth="1.8" />
        <path d="M6 17 H38 L43 24 L38 28 H10 L6 24 Z" fill="#0284C7" stroke="#BAE6FD" strokeWidth="1.4" />
        <rect x="13" y="19" width="12" height="5" rx="1" fill="#FACC15" />
        <path d="M4 31 Q10 28 16 31 Q22 28 28 31 Q34 28 40 31 Q44 29 46 31" fill="none" stroke="#7DD3FC" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (theme === 'summer') {
    // Mobil Pantai + Papan Selancar di Atap
    return (
      <svg aria-hidden="true" viewBox="0 0 48 34" className={className}>
        <ellipse cx="22" cy="9" rx="14" ry="2.6" fill="#FACC15" stroke="#FFFFFF" strokeWidth="1" />
        <path d="M7 13 H33 L41 19 V26 H7 Z" fill="#06B6D4" stroke="#FEF08A" strokeWidth="1.4" />
        <rect x="7" y="20" width="34" height="3.5" fill="#F59E0B" />
        <rect x="11" y="15" width="7" height="4" rx="1" fill="#E0F2FE" />
        <rect x="21" y="15" width="7" height="4" rx="1" fill="#E0F2FE" />
        <rect x="31" y="15" width="6" height="4" rx="1" fill="#E0F2FE" />
        <circle cx="15" cy="28" r="3.5" fill="#1F2937" stroke="#FEF08A" strokeWidth="1.4" />
        <circle cx="34" cy="28" r="3.5" fill="#1F2937" stroke="#FEF08A" strokeWidth="1.4" />
      </svg>
    );
  }
  if (theme === 'newyear') {
    // Truk Roket Kembang Api
    return (
      <svg aria-hidden="true" viewBox="0 0 48 34" className={className}>
        <polygon points="16,4 20,12 12,12" fill="#FACC15" />
        <rect x="13" y="12" width="6" height="4" fill="#38BDF8" />
        <rect x="6" y="15" width="23" height="11" rx="2" fill="#1E293B" stroke="#FACC15" strokeWidth="1.4" />
        <path d="M29 17 H37 L42 22 V26 H29 Z" fill="#CA8A04" stroke="#FEF08A" strokeWidth="1.2" />
        <circle cx="34" cy="9" r="2" fill="#FACC15" />
        <circle cx="40" cy="11" r="1.5" fill="#A855F7" />
        <circle cx="14" cy="28" r="3.4" fill="#0F172A" stroke="#FACC15" strokeWidth="1.4" />
        <circle cx="35" cy="28" r="3.4" fill="#0F172A" stroke="#FACC15" strokeWidth="1.4" />
      </svg>
    );
  }
  if (theme === 'imlek') {
    // Mobil Barongsai & Lampion
    return (
      <svg aria-hidden="true" viewBox="0 0 48 34" className={className}>
        <rect x="6" y="12" width="23" height="14" rx="2.5" fill="#DC2626" stroke="#FACC15" strokeWidth="1.5" />
        <ellipse cx="17.5" cy="19" rx="4.5" ry="4" fill="#B91C1C" stroke="#FACC15" strokeWidth="1.2" />
        <path d="M29 14 H38 L42 20 V26 H29 Z" fill="#F59E0B" stroke="#FEF08A" strokeWidth="1.2" />
        <circle cx="37" cy="17" r="2" fill="#FFFFFF" />
        <circle cx="37.5" cy="17" r="1" fill="#111827" />
        <circle cx="14" cy="28" r="3.4" fill="#1F2937" stroke="#FACC15" strokeWidth="1.4" />
        <circle cx="35" cy="28" r="3.4" fill="#1F2937" stroke="#FACC15" strokeWidth="1.4" />
      </svg>
    );
  }
  if (theme === 'independence') {
    // Mobil Karnaval Merah Putih + Bendera
    return (
      <svg aria-hidden="true" viewBox="0 0 48 34" className={className}>
        <line x1="10" y1="14" x2="10" y2="3" stroke="#FEF08A" strokeWidth="1.6" />
        <rect x="10.5" y="3.5" width="12" height="4" fill="#DC2626" />
        <rect x="10.5" y="7.5" width="12" height="4" fill="#FFFFFF" />
        <rect x="6" y="14" width="23" height="6" fill="#DC2626" />
        <rect x="6" y="20" width="23" height="6" fill="#FFFFFF" />
        <rect x="6" y="14" width="23" height="12" rx="2" fill="none" stroke="#FEF08A" strokeWidth="1.2" />
        <path d="M29 17 H37 L42 22 V26 H29 Z" fill="#B91C1C" stroke="#FFFFFF" strokeWidth="1.2" />
        <circle cx="14" cy="28" r="3.4" fill="#1F2937" stroke="#FFFFFF" strokeWidth="1.3" />
        <circle cx="35" cy="28" r="3.4" fill="#1F2937" stroke="#FFFFFF" strokeWidth="1.3" />
      </svg>
    );
  }
  if (theme === 'batik') {
    // Kereta Kencana / Andong Batik Nusantara
    return (
      <svg aria-hidden="true" viewBox="0 0 48 34" className={className}>
        <path d="M8 12 Q21 4 34 12 Z" fill="#D97706" stroke="#FEF3C7" strokeWidth="1.3" />
        <rect x="9" y="12" width="24" height="13" rx="2.5" fill="#78350F" stroke="#FDE68A" strokeWidth="1.4" />
        <circle cx="21" cy="18.5" r="3.5" fill="#D97706" stroke="#FEF3C7" strokeWidth="1" />
        <path d="M33 21 H42" stroke="#FDE68A" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="15" cy="27.5" r="4.2" fill="none" stroke="#FACC15" strokeWidth="2" />
        <circle cx="29" cy="27.5" r="4.2" fill="none" stroke="#FACC15" strokeWidth="2" />
      </svg>
    );
  }
  // Standar: Truk Kargo
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M2 8h11v8H2z" />
      <path d="M13 11h4l4 3v2h-8z" />
      <circle cx="6" cy="18" r="1.8" />
      <circle cx="17.5" cy="18" r="1.8" />
    </svg>
  );
}

/** Pita dekorasi meriah di tepi bawah header sesuai tema aktif */
export function ThemeHeaderAccent({ theme }: { theme: AppThemeId }) {
  if (theme === 'default') return null;

  if (theme === 'christmas') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none relative flex h-3.5 w-full items-start justify-around overflow-hidden px-2"
      >
        <div className="absolute top-0 right-0 left-0 h-[2px] bg-[#0F2418]/80" />
        {Array.from({ length: 24 }, (_, idx) => {
          const color = XMAS_BULBS[idx % XMAS_BULBS.length];
          return (
            <span
              key={idx}
              className="xmas-bulb mt-[1px] h-2.5 w-2 rounded-b-full"
              style={{
                backgroundColor: color,
                boxShadow: `0 0 7px 1.5px ${color}`,
                animationDelay: `${(idx % 5) * 0.32}s`,
              }}
            />
          );
        })}
      </div>
    );
  }

  if (theme === 'independence') {
    // Umbul-umbul / bendera segitiga Merah-Putih sepanjang header!
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none relative flex h-4 w-full items-start justify-around overflow-hidden px-1"
      >
        <div className="absolute top-0 right-0 left-0 h-[1.5px] bg-[#FEF08A]" />
        {Array.from({ length: 26 }, (_, idx) => (
          <svg
            key={idx}
            viewBox="0 0 18 14"
            className="theme-sway h-3.5 w-4 shrink-0"
            style={{ animationDelay: `${(idx % 6) * 0.25}s` }}
          >
            <polygon
              points="1,0 17,0 9,13"
              fill={idx % 2 === 0 ? '#DC2626' : '#FFFFFF'}
              stroke="#B91C1C"
              strokeWidth="0.7"
            />
          </svg>
        ))}
      </div>
    );
  }

  if (theme === 'batik') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none flex h-3 w-full items-center justify-around overflow-hidden bg-[#451A03]/95 px-1"
      >
        {Array.from({ length: 28 }, (_, idx) => (
          <svg key={idx} viewBox="0 0 16 12" className="h-3 w-4 shrink-0">
            <ellipse cx="8" cy="2.5" rx="1.6" ry="2.2" fill="#D97706" />
            <ellipse cx="8" cy="9.5" rx="1.6" ry="2.2" fill="#D97706" />
            <ellipse cx="4.5" cy="6" rx="2.4" ry="1.5" fill="#D97706" />
            <ellipse cx="11.5" cy="6" rx="2.4" ry="1.5" fill="#D97706" />
            <circle cx="8" cy="6" r="1.4" fill="#FEF3C7" />
          </svg>
        ))}
      </div>
    );
  }

  if (theme === 'imlek') {
    // Lampion merah-emas bergoyang dengan rumbai
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none relative flex h-5 w-full items-start justify-around overflow-hidden px-2"
      >
        <div className="absolute top-0 right-0 left-0 h-[2px] bg-[#FACC15]" />
        {Array.from({ length: 16 }, (_, idx) => (
          <svg
            key={idx}
            viewBox="0 0 18 22"
            className="theme-sway h-5 w-4 shrink-0"
            style={{ animationDelay: `${(idx % 5) * 0.3}s` }}
          >
            <line x1="9" y1="0" x2="9" y2="4" stroke="#FACC15" strokeWidth="1.5" />
            <ellipse cx="9" cy="10" rx="6.5" ry="6" fill="#DC2626" stroke="#FACC15" strokeWidth="1.2" />
            <line x1="9" y1="16" x2="9" y2="21" stroke="#FACC15" strokeWidth="2" />
          </svg>
        ))}
      </div>
    );
  }

  if (theme === 'ramadhan') {
    // Ketupat & Lentera Emas bergoyang sepanjang header
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none relative flex h-5 w-full items-start justify-around overflow-hidden px-2"
      >
        <div className="absolute top-0 right-0 left-0 h-[2px] bg-[#F59E0B]" />
        {Array.from({ length: 16 }, (_, idx) => (
          <svg
            key={idx}
            viewBox="0 0 18 22"
            className="theme-sway h-5 w-4 shrink-0"
            style={{ animationDelay: `${(idx % 5) * 0.32}s` }}
          >
            <line x1="9" y1="0" x2="9" y2="4" stroke="#FACC15" strokeWidth="1.3" />
            {idx % 2 === 0 ? (
              <polygon points="9,4 15,10 9,16 3,10" fill="#10B981" stroke="#FDE68A" strokeWidth="1.2" />
            ) : (
              <polygon points="9,4 14,10 12,17 6,17 4,10" fill="#D97706" stroke="#FEF08A" strokeWidth="1.1" />
            )}
          </svg>
        ))}
      </div>
    );
  }

  if (theme === 'halloween') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none relative flex h-4 w-full items-start justify-around overflow-hidden px-2"
      >
        <div className="absolute top-0 right-0 left-0 h-[2px] bg-[#EA580C]/80" />
        {Array.from({ length: 18 }, (_, idx) => (
          <svg
            key={idx}
            viewBox="0 0 18 16"
            className="theme-sway h-4 w-4 shrink-0"
            style={{ animationDelay: `${(idx % 4) * 0.35}s` }}
          >
            {idx % 2 === 0 ? (
              <circle cx="9" cy="8" r="5" fill="#EA580C" stroke="#FEF08A" strokeWidth="1" />
            ) : (
              <path d="M2 8 Q5 4 9 7 Q13 4 16 8 Q13 10 9 12 Q5 10 2 8 Z" fill="#A855F7" />
            )}
          </svg>
        ))}
      </div>
    );
  }

  if (theme === 'rainy') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none relative flex h-4 w-full items-start justify-around overflow-hidden px-2"
      >
        {Array.from({ length: 14 }, (_, idx) => (
          <svg key={idx} viewBox="0 0 28 16" className="h-4 w-7 shrink-0 opacity-85">
            <path d="M6 12h15a3.5 3.5 0 0 0 .5-6.9A4.8 4.8 0 0 0 12 4.5 3.8 3.8 0 0 0 6 12Z" fill="#BAE6FD" />
            <line x1="10" y1="13" x2="9" y2="16" stroke="#38BDF8" strokeWidth="1.5" />
            <line x1="16" y1="13" x2="15" y2="16" stroke="#38BDF8" strokeWidth="1.5" />
          </svg>
        ))}
      </div>
    );
  }

  if (theme === 'summer') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none relative flex h-3 w-full items-center justify-around overflow-hidden"
        style={{
          background: 'linear-gradient(90deg, #F59E0B, #FACC15, #38BDF8, #FACC15, #F59E0B)',
        }}
      >
        {Array.from({ length: 16 }, (_, idx) => (
          <span key={idx} className="h-1.5 w-1.5 rounded-full bg-white/85" />
        ))}
      </div>
    );
  }

  // newyear
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative flex h-4 w-full items-start justify-around overflow-hidden px-2"
    >
      <div className="absolute top-0 right-0 left-0 h-[1.5px] bg-[#FACC15]" />
      {Array.from({ length: 20 }, (_, idx) => {
        const col = ['#FACC15', '#38BDF8', '#C084FC', '#F43F5E', '#FFFFFF'][idx % 5];
        return (
          <svg
            key={idx}
            viewBox="0 0 16 16"
            className="xmas-bulb mt-[1px] h-3.5 w-3.5 shrink-0"
            style={{ animationDelay: `${(idx % 5) * 0.25}s` }}
          >
            <path d="M8 1 9.5 6 15 8 9.5 10 8 15 6.5 10 1 8 6.5 6 Z" fill={col} />
          </svg>
        );
      })}
    </div>
  );
}

/** Lapisan partikel & ornamen penuh non-interaktif (pointer-events-none) untuk semua 10 tema */
export function ThemeAmbientOverlay({
  theme,
  subtle = false,
}: {
  theme: AppThemeId;
  subtle?: boolean;
}) {
  if (theme === 'default') return null;

  // Musim Hujan: hujan deras miring + awan sudut atas
  if (theme === 'rainy') {
    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-30 overflow-hidden ${
          subtle ? 'opacity-45' : 'opacity-75'
        }`}
      >
        {RAIN_DROPS.map((d, idx) => (
          <span
            key={idx}
            className="theme-raindrop absolute -top-8 w-[2px] rounded-full bg-gradient-to-b from-transparent via-sky-300 to-sky-500"
            style={{
              left: d.left,
              height: `${d.height}px`,
              animationDuration: d.dur,
              animationDelay: d.delay,
            }}
          />
        ))}
      </div>
    );
  }

  // Musim Panas: matahari berputar ceria di pojok + gelembung cahaya emas
  if (theme === 'summer') {
    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-30 overflow-hidden ${
          subtle ? 'opacity-45' : 'opacity-75'
        }`}
      >
        <div
          className="absolute -top-20 -right-20 h-72 w-72 rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(250,204,21,0.42) 0%, rgba(245,158,11,0.14) 45%, transparent 72%)',
          }}
        />
        <svg
          viewBox="0 0 80 80"
          className="theme-spin-slow absolute top-14 right-4 h-16 w-16 opacity-65"
        >
          <circle cx="40" cy="40" r="16" fill="#FACC15" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <line
              key={deg}
              x1="40"
              y1="8"
              x2="40"
              y2="18"
              stroke="#F59E0B"
              strokeWidth="4"
              strokeLinecap="round"
              transform={`rotate(${deg} 40 40)`}
            />
          ))}
        </svg>
        {PARTICLE_SLOTS.slice(0, 10).map((p, idx) => (
          <span
            key={idx}
            className="xmas-snowflake absolute -top-4 rounded-full bg-amber-300/85 shadow-[0_0_8px_rgba(251,191,36,0.85)]"
            style={{
              left: p.left,
              width: `${p.size * 0.75}px`,
              height: `${p.size * 0.75}px`,
              animationDuration: p.dur,
              animationDelay: p.delay,
            }}
          />
        ))}
      </div>
    );
  }

  const baseOpacity = subtle ? 'opacity-50' : 'opacity-80';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-30 overflow-hidden ${baseOpacity}`}
    >
      {/* Ornamen Sudut Khusus Halloween (Jaring Laba-laba) */}
      {theme === 'halloween' && (
        <>
          <svg viewBox="0 0 120 120" className="absolute top-12 left-0 h-24 w-24 text-purple-900/25">
            <path d="M0 0 L120 0 M0 0 L100 60 M0 0 L60 100 M0 0 L0 120" stroke="currentColor" strokeWidth="1.5" fill="none" />
            <path d="M30 0 Q25 18 0 30 M60 0 Q50 38 0 60 M90 0 Q72 56 0 90" stroke="currentColor" strokeWidth="1.2" fill="none" />
          </svg>
          <svg viewBox="0 0 120 120" className="absolute top-12 right-0 h-24 w-24 -scale-x-100 text-purple-900/25">
            <path d="M0 0 L120 0 M0 0 L100 60 M0 0 L60 100 M0 0 L0 120" stroke="currentColor" strokeWidth="1.5" fill="none" />
            <path d="M30 0 Q25 18 0 30 M60 0 Q50 38 0 60 M90 0 Q72 56 0 90" stroke="currentColor" strokeWidth="1.2" fill="none" />
          </svg>
        </>
      )}

      {/* Ornamen Kembang Api Berdenyut Tahun Baru */}
      {theme === 'newyear' && (
        <>
          {[
            { top: '14%', left: '8%', col: '#FACC15', delay: '0s' },
            { top: '18%', left: '86%', col: '#38BDF8', delay: '0.8s' },
            { top: '34%', left: '90%', col: '#C084FC', delay: '1.4s' },
          ].map((fw, i) => (
            <svg
              key={i}
              viewBox="0 0 60 60"
              className="xmas-bulb absolute h-16 w-16 opacity-60"
              style={{ top: fw.top, left: fw.left, animationDelay: fw.delay }}
            >
              {BURST_ANGLES.map((deg) => (
                <line
                  key={deg}
                  x1="30"
                  y1="30"
                  x2="30"
                  y2="8"
                  stroke={fw.col}
                  strokeWidth="2.2"
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                  transform={`rotate(${deg} 30 30)`}
                />
              ))}
            </svg>
          ))}
        </>
      )}

      {PARTICLE_SLOTS.map((p, idx) => {
        if (theme === 'christmas') {
          return (
            <svg
              key={idx}
              viewBox="0 0 24 24"
              className="xmas-snowflake absolute -top-5 text-sky-200 drop-shadow-[0_0_3px_rgba(148,163,184,0.75)]"
              style={{
                left: p.left,
                width: `${p.size}px`,
                height: `${p.size}px`,
                animationDuration: p.dur,
                animationDelay: p.delay,
              }}
            >
              <path
                fill="currentColor"
                d="M11 2h2v4.17l2.59-2.58L17 5l-4 4v2h2l4-4 1.41 1.41L17.83 11H22v2h-4.17l2.58 2.59L19 17l-4-4h-2v2l4 4-1.41 1.41L13 17.83V22h-2v-4.17l-2.59 2.58L7 19l4-4v-2H9l-4 4-1.41-1.41L6.17 13H2v-2h4.17L3.59 8.41 5 7l4 4h2V9L7 5l1.41-1.41L11 6.17V2Z"
              />
            </svg>
          );
        }

        if (theme === 'ramadhan') {
          return (
            <svg
              key={idx}
              viewBox="0 0 24 24"
              className={`xmas-snowflake absolute -top-5 ${
                idx % 3 === 0 ? 'text-emerald-600' : 'text-amber-400'
              }`}
              style={{
                left: p.left,
                width: `${p.size + 3}px`,
                height: `${p.size + 3}px`,
                animationDuration: p.dur,
                animationDelay: p.delay,
              }}
            >
              {idx % 3 === 0 ? (
                <polygon points="12,3 20,12 12,21 4,12" fill="currentColor" stroke="#FEF08A" strokeWidth="1.5" />
              ) : idx % 3 === 1 ? (
                <path fill="currentColor" d="M12 2 14.4 9.6 22 12 14.4 14.4 12 22 9.6 14.4 2 12 9.6 9.6 12 2Z" />
              ) : (
                <path fill="currentColor" d="M15.5 3.5A8.5 8.5 0 1 0 20.5 16a6.8 6.8 0 1 1-5-12.5Z" />
              )}
            </svg>
          );
        }

        if (theme === 'halloween') {
          return (
            <svg
              key={idx}
              viewBox="0 0 24 24"
              className={`xmas-snowflake absolute -top-5 ${
                idx % 3 === 0
                  ? 'text-orange-500'
                  : idx % 3 === 1
                  ? 'text-purple-600'
                  : 'text-slate-700'
              }`}
              style={{
                left: p.left,
                width: `${p.size + 5}px`,
                height: `${p.size + 5}px`,
                animationDuration: p.dur,
                animationDelay: p.delay,
              }}
            >
              {idx % 3 === 0 ? (
                <ellipse cx="12" cy="13" rx="8" ry="6.5" fill="currentColor" />
              ) : idx % 3 === 1 ? (
                <path fill="currentColor" d="M2 12c3-4 6-3 8 0 1-2 3-2 4 0 2-3 5-4 8 0-3 1-5 3-6 5-2-2-3-2-4 0-1-2-2-2-4 0-1-2-3-4-6-5Z" />
              ) : (
                <path fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1" d="M12 3a6 6 0 0 1 6 6v10l-2-2-2 2-2-2-2 2-2-2-2 2V9a6 6 0 0 1 6-6Z" />
              )}
            </svg>
          );
        }

        if (theme === 'newyear') {
          const confettiCols = ['#FACC15', '#38BDF8', '#A855F7', '#F43F5E', '#87BD40'];
          return (
            <span
              key={idx}
              className="xmas-snowflake absolute -top-4 rounded-xs"
              style={{
                left: p.left,
                width: `${p.size}px`,
                height: `${Math.max(5, Math.round(p.size * 0.55))}px`,
                backgroundColor: confettiCols[idx % confettiCols.length],
                animationDuration: p.dur,
                animationDelay: p.delay,
              }}
            />
          );
        }

        if (theme === 'imlek') {
          return (
            <svg
              key={idx}
              viewBox="0 0 24 24"
              className={`xmas-snowflake absolute -top-5 ${
                idx % 2 === 0 ? 'text-red-600' : 'text-amber-400'
              }`}
              style={{
                left: p.left,
                width: `${p.size + 4}px`,
                height: `${p.size + 4}px`,
                animationDuration: p.dur,
                animationDelay: p.delay,
              }}
            >
              {idx % 3 === 0 ? (
                <>
                  <circle cx="12" cy="12" r="8" fill="#FACC15" stroke="#B45309" strokeWidth="1.2" />
                  <rect x="9.5" y="9.5" width="5" height="5" fill="#B91C1C" />
                </>
              ) : (
                <>
                  <circle cx="12" cy="7" r="4" fill="currentColor" />
                  <circle cx="16.8" cy="10.5" r="4" fill="currentColor" />
                  <circle cx="15" cy="16" r="4" fill="currentColor" />
                  <circle cx="9" cy="16" r="4" fill="currentColor" />
                  <circle cx="7.2" cy="10.5" r="4" fill="currentColor" />
                  <circle cx="12" cy="12" r="2.2" fill="#FEF08A" />
                </>
              )}
            </svg>
          );
        }

        if (theme === 'independence') {
          return (
            <span
              key={idx}
              className="xmas-snowflake absolute -top-4 rounded-xs border border-red-300/80 shadow-xs"
              style={{
                left: p.left,
                width: `${p.size + 3}px`,
                height: `${Math.max(6, Math.round(p.size * 0.65))}px`,
                background:
                  idx % 2 === 0
                    ? 'linear-gradient(180deg, #DC2626 50%, #FFFFFF 50%)'
                    : '#DC2626',
                animationDuration: p.dur,
                animationDelay: p.delay,
              }}
            />
          );
        }

        // batik
        return (
          <svg
            key={idx}
            viewBox="0 0 24 24"
            className="xmas-snowflake absolute -top-5 text-amber-800/75"
            style={{
              left: p.left,
              width: `${p.size + 5}px`,
              height: `${p.size + 5}px`,
              animationDuration: p.dur,
              animationDelay: p.delay,
            }}
          >
            <ellipse cx="12" cy="6.5" rx="2.5" ry="3.8" fill="currentColor" />
            <ellipse cx="12" cy="17.5" rx="2.5" ry="3.8" fill="currentColor" />
            <ellipse cx="6.5" cy="12" rx="3.8" ry="2.5" fill="currentColor" />
            <ellipse cx="17.5" cy="12" rx="3.8" ry="2.5" fill="currentColor" />
            <circle cx="12" cy="12" r="2.2" fill="#F59E0B" />
          </svg>
        );
      })}
    </div>
  );
}

/** Karakter Maskot Lucu SVG per Tema untuk Tombol Interaktif Mengambang */
function MascotCharacterSvg({ theme }: { theme: AppThemeId }) {
  if (theme === 'christmas') {
    // Santa Lucu
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9">
        <circle cx="20" cy="22" r="11" fill="#FDE68A" />
        <path d="M10 23 Q20 38 30 23 Q25 30 20 30 Q15 30 10 23 Z" fill="#FFFFFF" />
        <circle cx="16" cy="20" r="1.5" fill="#111827" />
        <circle cx="24" cy="20" r="1.5" fill="#111827" />
        <circle cx="13.5" cy="22.5" r="2" fill="#FCA5A5" opacity="0.7" />
        <circle cx="26.5" cy="22.5" r="2" fill="#FCA5A5" opacity="0.7" />
        <circle cx="20" cy="23" r="2" fill="#EF4444" />
        <path d="M9 15 Q20 1 32 14 Z" fill="#DC2626" />
        <rect x="8" y="13.5" width="24" height="4.2" rx="2" fill="#FFFFFF" />
        <circle cx="33" cy="12" r="3" fill="#FFFFFF" />
      </svg>
    );
  }
  if (theme === 'ramadhan') {
    // Ketupat Lucu Berpeci
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9">
        <polygon points="20,9 33,22 20,35 7,22" fill="#10B981" stroke="#FEF08A" strokeWidth="1.6" />
        <rect x="13" y="5" width="14" height="6" rx="2" fill="#111827" stroke="#FACC15" strokeWidth="1" />
        <circle cx="16.5" cy="21" r="1.6" fill="#111827" />
        <circle cx="23.5" cy="21" r="1.6" fill="#111827" />
        <path d="M16.5 25 Q20 28.5 23.5 25" fill="none" stroke="#111827" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="13.5" cy="23.5" r="1.8" fill="#FDE68A" opacity="0.8" />
        <circle cx="26.5" cy="23.5" r="1.8" fill="#FDE68A" opacity="0.8" />
      </svg>
    );
  }
  if (theme === 'halloween') {
    // Hantu Lucu + Topi Penyihir
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9">
        <path d="M10 21 A10 10 0 0 1 30 21 V34 L26 30 L22 34 L18 30 L14 34 L10 30 Z" fill="#FFFFFF" stroke="#C084FC" strokeWidth="1.3" />
        <polygon points="20,2 11,13 29,13" fill="#581C87" />
        <ellipse cx="20" cy="13" rx="12" ry="2.2" fill="#EA580C" />
        <circle cx="16.5" cy="21" r="1.8" fill="#1E1B4B" />
        <circle cx="23.5" cy="21" r="1.8" fill="#1E1B4B" />
        <ellipse cx="20" cy="25.5" rx="2.2" ry="1.8" fill="#EA580C" />
      </svg>
    );
  }
  if (theme === 'rainy') {
    // Bebek Kuning Berpayung
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9">
        <path d="M9 14 Q20 2 31 14 Z" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="1.2" />
        <line x1="20" y1="14" x2="20" y2="21" stroke="#E0F2FE" strokeWidth="1.6" />
        <circle cx="20" cy="25" r="9" fill="#FACC15" stroke="#CA8A04" strokeWidth="1" />
        <circle cx="17" cy="23" r="1.5" fill="#111827" />
        <circle cx="23" cy="23" r="1.5" fill="#111827" />
        <ellipse cx="20" cy="26.5" rx="3.5" ry="2" fill="#F97316" />
      </svg>
    );
  }
  if (theme === 'summer') {
    // Matahari Berkacamata Hitam Keren
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9">
        <circle cx="20" cy="20" r="11" fill="#FACC15" stroke="#F59E0B" strokeWidth="2" />
        <rect x="11.5" y="16.5" width="7.2" height="4.5" rx="1.4" fill="#111827" />
        <rect x="21.3" y="16.5" width="7.2" height="4.5" rx="1.4" fill="#111827" />
        <line x1="18.7" y1="18.5" x2="21.3" y2="18.5" stroke="#111827" strokeWidth="1.6" />
        <path d="M15.5 24.5 Q20 28.5 24.5 24.5" fill="none" stroke="#92400E" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (theme === 'newyear') {
    // Bintang Pesta Bertopi Kerucut
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9">
        <polygon points="20,2 14,13 26,13" fill="#38BDF8" stroke="#FACC15" strokeWidth="1" />
        <circle cx="20" cy="2.5" r="2" fill="#FACC15" />
        <polygon points="20,10 23.5,18 32,19 25.5,24.5 27.5,33 20,28.5 12.5,33 14.5,24.5 8,19 16.5,18" fill="#FACC15" stroke="#CA8A04" strokeWidth="1" />
        <circle cx="17.5" cy="21" r="1.4" fill="#0F172A" />
        <circle cx="22.5" cy="21" r="1.4" fill="#0F172A" />
        <path d="M17.5 24.5 Q20 27 22.5 24.5" fill="none" stroke="#0F172A" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (theme === 'imlek') {
    // Barongsai Lucu
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9">
        <circle cx="20" cy="21" r="12" fill="#DC2626" stroke="#FACC15" strokeWidth="2" />
        <circle cx="12" cy="11" r="3.5" fill="#FACC15" />
        <circle cx="28" cy="11" r="3.5" fill="#FACC15" />
        <circle cx="15.5" cy="19.5" r="3.2" fill="#FFFFFF" />
        <circle cx="24.5" cy="19.5" r="3.2" fill="#FFFFFF" />
        <circle cx="16" cy="19.5" r="1.5" fill="#111827" />
        <circle cx="24" cy="19.5" r="1.5" fill="#111827" />
        <ellipse cx="20" cy="24" rx="3.2" ry="2" fill="#FACC15" />
        <path d="M14 27 Q20 31 26 27" fill="none" stroke="#FEF08A" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (theme === 'independence') {
    // Maskot Ikat Kepala Merah Putih
    return (
      <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9">
        <circle cx="20" cy="21" r="11" fill="#FDE68A" />
        <rect x="9" y="13" width="22" height="3.2" fill="#DC2626" />
        <rect x="9" y="16.2" width="22" height="2.6" fill="#FFFFFF" />
        <circle cx="16" cy="22" r="1.6" fill="#111827" />
        <circle cx="24" cy="22" r="1.6" fill="#111827" />
        <path d="M16 26 Q20 29.5 24 26" fill="none" stroke="#991B1B" strokeWidth="1.8" strokeLinecap="round" />
        <rect x="30" y="9" width="7" height="3" fill="#DC2626" />
        <rect x="30" y="12" width="7" height="3" fill="#FFFFFF" />
        <line x1="30" y1="9" x2="30" y2="23" stroke="#78350F" strokeWidth="1.5" />
      </svg>
    );
  }
  // Hari Batik: Mas Blangkon Lucu
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className="h-9 w-9">
      <circle cx="20" cy="22" r="10.5" fill="#FDE68A" />
      <path d="M8.5 18 Q20 6 31.5 18 Z" fill="#451A03" stroke="#D97706" strokeWidth="1.6" />
      <path d="M12 16 L20 11 L28 16" fill="none" stroke="#FDE68A" strokeWidth="1.4" />
      <circle cx="16.5" cy="22" r="1.5" fill="#111827" />
      <circle cx="23.5" cy="22" r="1.5" fill="#111827" />
      <path d="M16.5 26 Q20 29.5 23.5 26" fill="none" stroke="#78350F" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Maskot Interaktif Mengambang di Pojok Kanan Bawah (Klik -> Loncat + Ledakan Sparkle + Sapaan Lucu!) */
export function InteractiveThemeBuddy({ theme }: { theme: AppThemeId }) {
  const [hidden, setHidden] = useState(false);
  const [quoteIdx, setQuoteIdx] = useState(0);
  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [burstKey, setBurstKey] = useState(0);

  useEffect(() => {
    setHidden(false);
    setBubbleOpen(false);
    setQuoteIdx(0);
  }, [theme]);

  useEffect(() => {
    if (!bubbleOpen) return;
    const t = setTimeout(() => setBubbleOpen(false), 3200);
    return () => clearTimeout(t);
  }, [bubbleOpen, burstKey]);

  if (theme === 'default') return null;

  const cfg = getThemeConfig(theme);
  const quote = cfg.mascotQuotes[quoteIdx % cfg.mascotQuotes.length];

  if (hidden) {
    return (
      <button
        type="button"
        onClick={() => setHidden(false)}
        aria-label={`Tampilkan maskot ${cfg.mascotName}`}
        title={`Tampilkan ${cfg.mascotName}`}
        className="fixed right-3 bottom-3 z-40 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border shadow-md transition hover:scale-110"
        style={{
          backgroundColor: cfg.headerBg,
          borderColor: cfg.swatchAccent,
          color: '#FFFFFF',
        }}
      >
        <ThemeIcon theme={theme} className="h-4 w-4" />
      </button>
    );
  }

  return (
    <div className="fixed right-3 bottom-3 z-40 flex flex-col items-end gap-1.5">
      {bubbleOpen && (
        <div
          role="status"
          className="theme-pop-in max-w-[220px] rounded-2xl border px-3 py-2 text-xs font-extrabold shadow-lg"
          style={{
            backgroundColor: '#FFFFFF',
            borderColor: cfg.swatchAccent,
            color: '#1F2937',
          }}
        >
          <div className="text-[9.5px] font-black uppercase" style={{ color: cfg.swatchPrimary }}>
            {cfg.mascotName}
          </div>
          <div className="mt-0.5 leading-snug">{quote}</div>
        </div>
      )}

      <div className="relative flex items-center">
        {/* Ledakan Sparkle Saat Maskot Diklik */}
        {burstKey > 0 && (
          <div
            key={burstKey}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            {BURST_ANGLES.map((deg, idx) => (
              <span
                key={deg}
                className="theme-spark-burst absolute h-2 w-2 rounded-full"
                style={{
                  backgroundColor: idx % 2 === 0 ? cfg.swatchAccent : '#FACC15',
                  ['--burst-angle' as any]: `${deg}deg`,
                }}
              />
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setQuoteIdx((i) => i + 1);
            setBubbleOpen(true);
            setBurstKey((k) => k + 1);
          }}
          aria-label={`Klik maskot ${cfg.mascotName}`}
          title={`Klik ${cfg.mascotName}!`}
          className="theme-buddy-float flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border-2 shadow-lg transition hover:scale-110 active:scale-95"
          style={{
            backgroundColor: cfg.headerBg,
            borderColor: cfg.swatchAccent,
          }}
        >
          <MascotCharacterSvg theme={theme} />
        </button>

        <button
          type="button"
          aria-label="Sembunyikan maskot tema"
          onClick={() => setHidden(true)}
          className="absolute -top-1 -right-1 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border border-white bg-[#333333] text-[9px] font-black text-white hover:bg-black"
        >
          x
        </button>
      </div>
    </div>
  );
}
