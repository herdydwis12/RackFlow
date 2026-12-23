'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { getThemeConfig, type AppThemeId } from '@/lib/themes';

export type LiveEventType =
  | 'INBOUND'
  | 'MOVE'
  | 'UNLOAD'
  | 'RESTOCK'
  | 'COMPACT'
  | 'UNDO';

export interface LiveOperationEvent {
  id: string;
  event_type: LiveEventType;
  batch_id: string;
  product_code?: string | null;
  product_name?: string | null;
  qty_pallets: number;
  from_loc: string;
  to_loc: string;
  door_mode: string;
  status: string;
  destination: string;
  operator_name: string;
  created_at: string;
}

export interface LiveLoadingItemSummary {
  batch_id: string;
  product_code: string;
  ob_loaded: number;
  ob_planned: number;
  pallets_loaded: number;
  pallets_total: number;
  eceran_checked?: boolean;
}

export interface LiveLoadingDockState {
  destination: string;
  is_active: boolean;
  operator_name: string;
  no_kendaraan: string;
  vehicle_type?: string | null;
  current_batch_id: string | null;
  current_product_code: string | null;
  current_product_name: string | null;
  current_pallet_no: number | null;
  total_batches: number;
  total_ob_planned: number;
  total_ob_loaded: number;
  total_ob_remaining: number;
  total_pallets_planned: number;
  total_pallets_loaded: number;
  total_kubikasi?: number | null;
  ppic_target_ob: number;
  items_summary: LiveLoadingItemSummary[];
  last_action_text: string;
  started_at?: string | null;
  updated_at: string;
}

const LIVE_VEHICLE_KUBIKASI: Record<string, { min: number; max: number; label: string }> = {
  CDD: { min: 10, max: 15, label: 'CDD' },
  FUSO: { min: 20, max: 25, label: 'FUSO' },
  BUP: { min: 25, max: 35, label: 'BUP' },
};

function getLiveVehicleCap(rawType?: string | null) {
  const key = String(rawType || 'CDD').trim().toUpperCase();
  return LIVE_VEHICLE_KUBIKASI[key] || LIVE_VEHICLE_KUBIKASI.CDD;
}

export interface LiveStagingSummary {
  batch_id: string;
  count: number;
  status: string;
  destination: string;
}

interface LiveOperationsBoardProps {
  stagingGroups: LiveStagingSummary[];
  totalRackFilled: number;
  totalRackCapacity?: number;
  realtimeConnected: boolean;
  activeTheme?: AppThemeId;
  christmasMode?: boolean;
}

const DEST_ORDER = ['JAKARTA', 'SURABAYA', 'CIKARANG', 'EXPORT'];

function parseLevelFromLoc(loc: string): number {
  const m = String(loc || '').match(/[A-E]-([1-5])|([1-5])-[A-E]/i);
  if (!m) return 2;
  return Number(m[1] || m[2] || 2);
}

function parseLaneFromLoc(loc: string): string {
  const m = String(loc || '').match(/([A-E])-[1-5]|[1-5]-([A-E])/i);
  if (!m) return 'B';
  return String(m[1] || m[2] || 'B').toUpperCase();
}

function formatTimeShort(iso?: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getEventBadgeStyle(evType: LiveEventType | 'STANDBY') {
  if (evType === 'UNLOAD') {
    return {
      label: 'FORKLIFT NURUNIN KE STAGING',
      bg: '#D97706',
      ring: '#F59E0B',
      text: '#FFFFFF',
    };
  }
  if (evType === 'INBOUND') {
    return {
      label: 'FORKLIFT INBOUND KE RAK',
      bg: '#4D7C0F',
      ring: '#87BD40',
      text: '#FFFFFF',
    };
  }
  if (evType === 'MOVE') {
    return {
      label: 'SHUFFLE PINDAH ANTAR RAK',
      bg: '#2563EB',
      ring: '#60A5FA',
      text: '#FFFFFF',
    };
  }
  if (evType === 'RESTOCK') {
    return {
      label: 'FORKLIFT NAIKIN KE RAK',
      bg: '#059669',
      ring: '#34D399',
      text: '#FFFFFF',
    };
  }
  if (evType === 'COMPACT') {
    return {
      label: 'SHUTTLE PADATKAN LORONG',
      bg: '#0284C7',
      ring: '#38BDF8',
      text: '#FFFFFF',
    };
  }
  if (evType === 'UNDO') {
    return {
      label: 'BATAL INBOUND (UNDO)',
      bg: '#B84B18',
      ring: '#EA580C',
      text: '#FFFFFF',
    };
  }
  return {
    label: 'FORKLIFT STANDBY',
    bg: '#334155',
    ring: '#64748B',
    text: '#F8FAFC',
  };
}

// Demo scenarios so supervisor/operator can preview all animations without writing to DB
const DEMO_FORKLIFT_EVENTS: LiveOperationEvent[] = [
  {
    id: 'demo-ev-1',
    event_type: 'UNLOAD',
    batch_id: 'HTVTC526001',
    product_code: 'TVTC5',
    product_name: 'VITAMIN C 500MG TABLET',
    qty_pallets: 4,
    from_loc: 'C-1',
    to_loc: 'STAGING',
    door_mode: 'front',
    status: 'Release',
    destination: 'DC1',
    operator_name: 'Budi Forklift',
    created_at: new Date().toISOString(),
  },
  {
    id: 'demo-ev-2',
    event_type: 'INBOUND',
    batch_id: 'HTDEXP26001',
    product_code: 'TDEXP',
    product_name: 'EXPORT WELLNESS PACK 500G',
    qty_pallets: 5,
    from_loc: 'DOCK',
    to_loc: 'C-4',
    door_mode: 'back',
    status: 'Release',
    destination: 'STUFFING',
    operator_name: 'Rizky Forklift',
    created_at: new Date().toISOString(),
  },
  {
    id: 'demo-ev-3',
    event_type: 'MOVE',
    batch_id: 'HTPARC26002',
    product_code: 'TPARC',
    product_name: 'PARACETAMOL 500MG CAPLET',
    qty_pallets: 5,
    from_loc: 'B-1',
    to_loc: 'A-3',
    door_mode: 'front',
    status: 'Release',
    destination: 'DC2',
    operator_name: 'Budi Forklift',
    created_at: new Date().toISOString(),
  },
  {
    id: 'demo-ev-4',
    event_type: 'COMPACT',
    batch_id: 'LORONG B-2',
    product_code: 'B-2',
    product_name: 'Padatkan Rel Shuttle',
    qty_pallets: 14,
    from_loc: 'B-2',
    to_loc: 'B-2',
    door_mode: 'front',
    status: 'Release',
    destination: '-',
    operator_name: 'Budi Forklift',
    created_at: new Date().toISOString(),
  },
];

function createDemoDockState(step: number): LiveLoadingDockState {
  const loadedPallets = Math.min(5, 2 + (step % 4));
  const loadedOb = Math.min(100, loadedPallets * 20);
  const loadedM3 = Number((8.5 + loadedPallets * 2.25).toFixed(2));
  return {
    destination: 'JAKARTA',
    is_active: true,
    operator_name: 'Tim Muat 1',
    no_kendaraan: 'B 9124 TXD',
    vehicle_type: 'FUSO',
    current_batch_id: 'HTVTC526001',
    current_product_code: 'TVTC5',
    current_product_name: 'VITAMIN C 500MG TABLET / 10X10',
    current_pallet_no: loadedPallets,
    total_batches: 2,
    total_ob_planned: 180,
    total_ob_loaded: loadedOb + 40,
    total_ob_remaining: Math.max(0, 180 - (loadedOb + 40)),
    total_pallets_planned: 9,
    total_pallets_loaded: loadedPallets + 2,
    total_kubikasi: loadedM3,
    ppic_target_ob: 180,
    items_summary: [
      {
        batch_id: 'HTVTC526001',
        product_code: 'TVTC5',
        ob_loaded: loadedOb,
        ob_planned: 80,
        pallets_loaded: Math.min(4, loadedPallets),
        pallets_total: 4,
      },
      {
        batch_id: 'HTPARC26004',
        product_code: 'TPARC',
        ob_loaded: 40,
        ob_planned: 100,
        pallets_loaded: 2,
        pallets_total: 5,
      },
    ],
    last_action_text: `Pallet #${loadedPallets} masuk (20 OB) - TVTC5`,
    updated_at: new Date().toISOString(),
  };
}

// ============================================================================
// LEFT STAGE: ANIMATED FORKLIFT + 5-LEVEL RADIO SHUTTLE RACK (60 FPS RAF)
// ============================================================================

function ForkliftShuttleStage({
  event,
  isDark,
  stagingCount,
  activeTheme = 'default',
}: {
  event: LiveOperationEvent | null;
  isDark: boolean;
  stagingCount: number;
  activeTheme?: AppThemeId;
}) {
  const christmasMode = activeTheme === 'christmas';
  const themeCfg = getThemeConfig(activeTheme);
  const forkliftRef = useRef<SVGGElement>(null);
  const carriageRef = useRef<SVGGElement>(null);
  const cargoOnForkRef = useRef<SVGGElement>(null);
  const shuttleRef = useRef<SVGGElement>(null);
  const wheel1Ref = useRef<SVGGElement>(null);
  const wheel2Ref = useRef<SVGGElement>(null);
  const beaconRef = useRef<SVGCircleElement>(null);
  const flowArrowRef = useRef<SVGGElement>(null);

  const evType: LiveEventType | 'STANDBY' = event?.event_type || 'STANDBY';
  const isQuarantine = String(event?.status || '').toLowerCase() === 'quarantine';
  const cargoColor = isQuarantine ? '#EA580C' : '#87BD40';

  const originLevel = event ? parseLevelFromLoc(event.from_loc) : 2;
  const targetLevel = event ? parseLevelFromLoc(event.to_loc) : 2;
  const activeLevel =
    evType === 'UNLOAD' ? originLevel : targetLevel;

  // Map Level 1..5 to SVG Y coordinates inside the 640x320 stage
  // Floor is at y = 278. Level 1 rail y = 250, Level 5 rail y = 74 (step = 44px)
  const levelToY = (lv: number) => 250 - (Math.max(1, Math.min(5, lv)) - 1) * 44;

  useEffect(() => {
    let rafId = 0;
    const start = performance.now();

    const animate = (now: number) => {
      const elapsed = (now - start) / 1000;
      // 7-second smooth operational loop
      const cycle = (elapsed % 7.0) / 7.0;
      const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
      const ease = (t: number) => {
        const c = Math.max(0, Math.min(1, t));
        return c * c * (3 - 2 * c);
      };

      // Default standby resting coordinates
      let fx = 395; // Forklift X (front aisle right of rack mouth x=285)
      let liftOffset = 0; // Negative Y lifts forks UP (0 = floor level)
      let showCargoOnFork = false;
      let shuttleX = 165;
      let shuttleY = levelToY(activeLevel);
      let wheelRot = 0;

      const rackMouthX = 304;
      const stagingX = 505;
      const dockEntryX = 520;
      const targetRailY = levelToY(targetLevel);
      const originRailY = levelToY(originLevel);
      const liftFor = (railY: number) => Math.min(0, railY - 250);

      if (evType === 'UNLOAD') {
        // Shuttle brings pallet out -> Forklift lifts to Origin Level -> picks up -> lowers -> drives to STAGING
        shuttleY = originRailY;
        if (cycle < 0.25) {
          const t = ease(cycle / 0.25);
          shuttleX = lerp(92, 232, t);
          fx = lerp(430, rackMouthX, t);
          liftOffset = lerp(0, liftFor(originRailY), t);
          showCargoOnFork = false;
          wheelRot = -t * 280;
        } else if (cycle < 0.42) {
          const t = ease((cycle - 0.25) / 0.17);
          shuttleX = lerp(232, 160, t);
          fx = rackMouthX;
          liftOffset = liftFor(originRailY);
          showCargoOnFork = true;
        } else if (cycle < 0.62) {
          const t = ease((cycle - 0.42) / 0.2);
          shuttleX = 160;
          fx = lerp(rackMouthX, rackMouthX + 35, t);
          liftOffset = lerp(liftFor(originRailY), 0, t);
          showCargoOnFork = true;
          wheelRot = t * 90;
        } else if (cycle < 0.86) {
          const t = ease((cycle - 0.62) / 0.24);
          shuttleX = 160;
          fx = lerp(rackMouthX + 35, stagingX, t);
          liftOffset = 0;
          showCargoOnFork = true;
          wheelRot = 90 + t * 380;
        } else {
          const t = ease((cycle - 0.86) / 0.14);
          shuttleX = lerp(160, 92, t);
          fx = lerp(stagingX, 430, t);
          liftOffset = 0;
          showCargoOnFork = false;
          wheelRot = 470 - t * 180;
        }
      } else if (evType === 'INBOUND' || evType === 'RESTOCK') {
        // Forklift picks from Dock/Staging -> drives to rack -> lifts to Target Level -> Shuttle pulls it deep in
        shuttleY = targetRailY;
        if (cycle < 0.28) {
          const t = ease(cycle / 0.28);
          fx = lerp(dockEntryX, rackMouthX, t);
          liftOffset = 0;
          showCargoOnFork = true;
          shuttleX = 228;
          wheelRot = -t * 420;
        } else if (cycle < 0.5) {
          const t = ease((cycle - 0.28) / 0.22);
          fx = rackMouthX;
          liftOffset = lerp(0, liftFor(targetRailY), t);
          showCargoOnFork = true;
          shuttleX = 228;
        } else if (cycle < 0.78) {
          const t = ease((cycle - 0.5) / 0.28);
          fx = lerp(rackMouthX, 375, t);
          liftOffset = lerp(liftFor(targetRailY), 0, t);
          showCargoOnFork = false;
          shuttleX = lerp(228, 78, t);
          wheelRot = t * 160;
        } else {
          const t = ease((cycle - 0.78) / 0.22);
          fx = lerp(375, dockEntryX, t);
          liftOffset = 0;
          showCargoOnFork = false;
          shuttleX = lerp(78, 228, t);
          wheelRot = 160 + t * 240;
        }
      } else if (evType === 'MOVE') {
        // Shuffle: Forklift picks from Origin Level -> lowers -> lifts to Target Level -> Shuttle glides it in
        if (cycle < 0.26) {
          const t = ease(cycle / 0.26);
          fx = lerp(385, rackMouthX, t);
          liftOffset = lerp(0, liftFor(originRailY), t);
          shuttleY = originRailY;
          shuttleX = lerp(120, 228, t);
          showCargoOnFork = false;
          wheelRot = -t * 180;
        } else if (cycle < 0.52) {
          const t = ease((cycle - 0.26) / 0.26);
          fx = lerp(rackMouthX, 355, Math.sin(t * Math.PI));
          liftOffset = lerp(liftFor(originRailY), liftFor(targetRailY), t);
          shuttleY = targetRailY;
          shuttleX = 228;
          showCargoOnFork = true;
        } else if (cycle < 0.8) {
          const t = ease((cycle - 0.52) / 0.28);
          fx = lerp(rackMouthX, 385, t);
          liftOffset = lerp(liftFor(targetRailY), 0, t);
          shuttleY = targetRailY;
          shuttleX = lerp(228, 86, t);
          showCargoOnFork = false;
          wheelRot = t * 180;
        } else {
          const t = ease((cycle - 0.8) / 0.2);
          fx = 385;
          liftOffset = 0;
          shuttleY = originRailY;
          shuttleX = lerp(86, 120, t);
          showCargoOnFork = false;
        }
      } else if (evType === 'COMPACT') {
        // Radio Shuttle zips rapidly compressing lane while forklift idles in aisle
        fx = 415;
        liftOffset = 0;
        showCargoOnFork = false;
        shuttleY = targetRailY;
        const zip = (Math.sin(elapsed * 2.6) + 1) * 0.5;
        shuttleX = lerp(66, 232, zip);
      } else {
        // Calm idle patrol
        fx = 410 + Math.sin(elapsed * 0.8) * 14;
        liftOffset = 0;
        showCargoOnFork = false;
        shuttleY = levelToY(2);
        shuttleX = 110 + ((Math.sin(elapsed * 1.1) + 1) * 0.5) * 95;
      }

      if (forkliftRef.current) {
        forkliftRef.current.setAttribute('transform', `translate(${fx.toFixed(1)}, 236)`);
      }
      if (carriageRef.current) {
        carriageRef.current.setAttribute('transform', `translate(0, ${liftOffset.toFixed(1)})`);
      }
      if (cargoOnForkRef.current) {
        cargoOnForkRef.current.style.opacity = showCargoOnFork ? '1' : '0';
      }
      if (shuttleRef.current) {
        shuttleRef.current.setAttribute(
          'transform',
          `translate(${shuttleX.toFixed(1)}, ${(shuttleY - 5).toFixed(1)})`
        );
      }
      if (wheel1Ref.current) {
        wheel1Ref.current.setAttribute('transform', `rotate(${wheelRot.toFixed(0)} 14 36)`);
      }
      if (wheel2Ref.current) {
        wheel2Ref.current.setAttribute('transform', `rotate(${wheelRot.toFixed(0)} 62 36)`);
      }
      if (beaconRef.current) {
        const blink = evType === 'STANDBY' ? 0.35 : 0.4 + 0.6 * Math.abs(Math.sin(elapsed * 7));
        beaconRef.current.style.opacity = blink.toFixed(2);
      }
      if (flowArrowRef.current) {
        const pulse = 0.4 + 0.6 * Math.abs(Math.sin(elapsed * 3.5));
        flowArrowRef.current.style.opacity = pulse.toFixed(2);
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [evType, originLevel, targetLevel, activeLevel]);

  const batchShort = event?.batch_id ? event.batch_id.slice(0, 12) : 'STANDBY';
  const prodShort = event?.product_code || (event?.batch_id ? event.batch_id.slice(1, 6) : '-');

  return (
    <svg
      viewBox="0 0 640 310"
      className="h-full w-full select-none"
      aria-label="Animasi live Forklift dan Radio Shuttle"
    >
      {/* Background Warehouse Panel */}
      <rect
        x="0"
        y="0"
        width="640"
        height="310"
        rx="14"
        fill={isDark ? themeCfg.tvSkyDark : themeCfg.tvSkyLight}
      />

      {/* Efek Latar Panggung Forklift per Tema */}
      {christmasMode && (
        <g opacity={isDark ? 0.55 : 0.75}>
          {[
            [45, 58, 2.2],
            [110, 96, 1.8],
            [290, 68, 2.4],
            [355, 118, 1.8],
            [420, 74, 2.6],
            [485, 128, 2],
            [555, 62, 2.3],
            [608, 108, 1.8],
            [325, 178, 2],
            [510, 172, 2.2],
          ].map(([cx, cy, r], i) => (
            <circle key={i} cx={cx} cy={cy} r={r} fill={isDark ? '#E0F2FE' : '#FFFFFF'} />
          ))}
        </g>
      )}
      {activeTheme === 'rainy' && (
        <g stroke="#38BDF8" strokeWidth="1.4" opacity={isDark ? 0.45 : 0.55}>
          {[60, 130, 210, 295, 360, 430, 495, 560, 610].map((rx, idx) => (
            <line key={rx} x1={rx} y1={28 + (idx % 3) * 30} x2={rx - 14} y2={78 + (idx % 3) * 30} />
          ))}
        </g>
      )}
      {activeTheme === 'ramadhan' && (
        <g opacity="0.85">
          <path d="M582 28 A16 16 0 1 0 598 52 A12.5 12.5 0 1 1 582 28 Z" fill="#FACC15" />
          {[330, 410, 520].map((sx, idx) => (
            <circle key={sx} cx={sx} cy={38 + idx * 14} r="2.3" fill="#FDE68A" />
          ))}
        </g>
      )}
      {activeTheme === 'summer' && (
        <g opacity="0.85">
          <circle cx="590" cy="40" r="18" fill="#FACC15" opacity="0.28" />
          <circle cx="590" cy="40" r="11" fill="#F59E0B" />
        </g>
      )}
      {activeTheme === 'newyear' && (
        <g opacity="0.85">
          {[
            [340, 46, '#FACC15'],
            [560, 44, '#38BDF8'],
            [495, 70, '#C084FC'],
          ].map(([fx, fy, col], idx) => (
            <g key={idx} stroke={String(col)} strokeWidth="1.5">
              <line x1={Number(fx) - 10} y1={Number(fy)} x2={Number(fx) + 10} y2={Number(fy)} />
              <line x1={Number(fx)} y1={Number(fy) - 10} x2={Number(fx)} y2={Number(fy) + 10} />
              <line x1={Number(fx) - 7} y1={Number(fy) - 7} x2={Number(fx) + 7} y2={Number(fy) + 7} />
              <line x1={Number(fx) + 7} y1={Number(fy) - 7} x2={Number(fx) - 7} y2={Number(fy) + 7} />
            </g>
          ))}
        </g>
      )}
      {activeTheme === 'halloween' && (
        <g opacity="0.85">
          <circle cx="586" cy="42" r="14" fill="#FDBA74" opacity="0.3" />
          <circle cx="586" cy="42" r="9" fill="#FED7AA" />
        </g>
      )}

      {/* Overhead High-Bay Lamps */}
      {[120, 320, 520].map((lx) => (
        <g key={lx}>
          <rect x={lx - 26} y="8" width="52" height="6" rx="3" fill={isDark ? '#38BDF8' : '#CBD5E1'} opacity={isDark ? 0.75 : 0.9} />
          <polygon
            points={`${lx - 22},14 ${lx + 22},14 ${lx + 65},110 ${lx - 65},110`}
            fill={isDark ? '#38BDF8' : '#FFFFFF'}
            opacity={isDark ? 0.04 : 0.22}
          />
        </g>
      ))}

      {/* Concrete Floor & Yellow Safety Line */}
      <rect x="0" y="278" width="640" height="32" fill={isDark ? '#182433' : '#E2E8F0'} />
      <rect x="14" y="276" width="612" height="4" fill="#EAB308" />

      {/* 5-LEVEL RADIO SHUTTLE RACK STRUCTURE (LEFT SIDE: x=38..272) */}
      <g>
        {/* Vertical Steel Columns */}
        {[40, 118, 196, 268].map((px) => (
          <g key={px}>
            <rect x={px} y="38" width="6" height="240" fill={isDark ? '#334155' : '#64748B'} />
            <rect x={px - 2} y="256" width="10" height="22" rx="1" fill="#EAB308" />
          </g>
        ))}

        {/* 5 Horizontal Shuttle Rails & Static Stacked Pallets */}
        {[1, 2, 3, 4, 5].map((lv) => {
          const ry = levelToY(lv);
          const isHighlightLv =
            evType !== 'STANDBY' && (lv === targetLevel || lv === originLevel);
          return (
            <g key={lv}>
              {/* Level Badge */}
              <rect
                x="8"
                y={ry - 18}
                width="26"
                height="18"
                rx="4"
                fill={isHighlightLv ? '#87BD40' : isDark ? '#1E293B' : '#333333'}
              />
              <text
                x="21"
                y={ry - 6}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="900"
                fill={isHighlightLv ? '#0B1118' : '#FFFFFF'}
              >
                L{lv}
              </text>

              {/* Shuttle Rail */}
              <rect
                x="42"
                y={ry}
                width="230"
                height="5"
                rx="2"
                fill={isHighlightLv ? '#87BD40' : isDark ? '#475569' : '#4D7C0F'}
              />

              {/* Background Pallets Sitting in Rack */}
              {[54, 102, 150].map((bx, bIdx) => (
                <g key={bIdx} opacity={isHighlightLv ? 0.95 : 0.62}>
                  <rect
                    x={bx}
                    y={ry - 26}
                    width="38"
                    height="20"
                    rx="2"
                    fill={isDark ? '#B08968' : '#D4A373'}
                    stroke={isDark ? '#1E293B' : '#8B5E3C'}
                    strokeWidth="1"
                  />
                  <rect
                    x={bx - 1}
                    y={ry - 6}
                    width="40"
                    height="5"
                    rx="1"
                    fill={lv === 3 && bIdx === 2 ? '#EA580C' : '#6E9E31'}
                  />
                </g>
              ))}
            </g>
          );
        })}

        {/* Rack Header Label */}
        <rect
          x="42"
          y="18"
          width="230"
          height="20"
          rx="5"
          fill={activeTheme !== 'default' ? themeCfg.tvTruckHeaderBg : isDark ? '#1E293B' : '#333333'}
          stroke={themeCfg.tvVehicleStripe}
          strokeWidth="1.2"
        />
        <text
          x="157"
          y="31.5"
          textAnchor="middle"
          fontSize="10"
          fontWeight="900"
          fill="#F8FAFC"
        >
          {event
            ? `RAK SHUTTLE (LANE ${parseLaneFromLoc(
                evType === 'UNLOAD' ? event.from_loc : event.to_loc
              )})`
            : 'RAK SHUTTLE (L1 - L5)'}
        </text>
        {/* Lampu Natal di Sepanjang Balok Atas Rak */}
        {christmasMode && (
          <g>
            {[54, 78, 102, 126, 150, 174, 198, 222, 246, 262].map((lx, i) => {
              const bulbCols = ['#EF4444', '#FACC15', '#87BD40', '#38BDF8'];
              return (
                <circle
                  key={lx}
                  cx={lx}
                  cy="41"
                  r="3"
                  fill={bulbCols[i % bulbCols.length]}
                />
              );
            })}
          </g>
        )}
      </g>

      {/* ANIMATED RADIO SHUTTLE CARRIER ON ACTIVE RAIL */}
      <g ref={shuttleRef} transform={`translate(165, ${levelToY(activeLevel) - 5})`}>
        <rect x="0" y="-4" width="38" height="8" rx="2" fill="#1E293B" stroke="#EAB308" strokeWidth="1.2" />
        <rect x="4" y="-6" width="30" height="3" rx="1" fill="#87BD40" />
        <circle cx="8" cy="4" r="2.6" fill="#94A3B8" />
        <circle cx="30" cy="4" r="2.6" fill="#94A3B8" />
        <rect x="35" y="-2" width="4" height="3" fill="#38BDF8" />
      </g>

      {/* DIRECTIONAL FLOW INDICATOR IN AISLE */}
      {evType !== 'STANDBY' && (
        <g ref={flowArrowRef}>
          <rect
            x="292"
            y="22"
            width="210"
            height="24"
            rx="12"
            fill={isDark ? '#1E293B' : '#FFFFFF'}
            stroke={cargoColor}
            strokeWidth="1.5"
          />
          <text
            x="397"
            y="37.5"
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="900"
            fill={isDark ? '#F8FAFC' : '#1F2937'}
          >
            {`${event?.from_loc || '-'} -> ${event?.to_loc || '-'} (${event?.qty_pallets || 1} PLT)`}
          </text>
        </g>
      )}

      {/* AREA STAGING FLOOR ZONE (RIGHT SIDE LEADING TO MUAT DOCK: x=512..626) */}
      <g>
        <rect
          x="512"
          y="252"
          width="114"
          height="24"
          rx="4"
          fill={isDark ? '#422006' : '#FEF9C3'}
          stroke="#EAB308"
          strokeWidth="1.5"
          strokeDasharray="5 3"
        />
        <text
          x="569"
          y="296"
          textAnchor="middle"
          fontSize="10"
          fontWeight="900"
          fill={isDark ? '#FDE047' : '#854D0E'}
        >
          {`STAGING (${stagingCount} PLT)`}
        </text>
        {/* Visual waiting pallets in Staging */}
        {stagingCount > 0 && (
          <g>
            <rect x="526" y="232" width="38" height="22" rx="2" fill="#D4A373" stroke="#8B5E3C" />
            <rect x="524" y="254" width="42" height="6" rx="1" fill="#6E9E31" />
            {stagingCount > 3 && (
              <>
                <rect x="574" y="232" width="38" height="22" rx="2" fill="#D4A373" stroke="#8B5E3C" />
                <rect x="572" y="254" width="42" height="6" rx="1" fill="#6E9E31" />
              </>
            )}
          </g>
        )}
        {/* Dekorasi Sudut Area Staging Sesuai 10 Tema */}
        {christmasMode && (
          <g transform="translate(612, 224)">
            <rect x="-3" y="20" width="6" height="8" rx="1" fill="#78350F" />
            <polygon points="0,-24 -13,0 13,0" fill="#15803D" />
            <polygon points="0,-12 -16,12 16,12" fill="#166534" />
            <polygon points="0,-1 -19,22 19,22" fill="#14532D" />
            <polygon
              points="0,-31 2.2,-25.5 8,-25 3.6,-21.2 4.9,-15.5 0,-18.6 -4.9,-15.5 -3.6,-21.2 -8,-25 -2.2,-25.5"
              fill="#FACC15"
              transform="scale(0.65) translate(0, -14)"
            />
            <circle cx="-5" cy="-4" r="2.2" fill="#EF4444" />
            <circle cx="6" cy="5" r="2.2" fill="#FACC15" />
            <circle cx="-8" cy="14" r="2.2" fill="#38BDF8" />
            <circle cx="5" cy="16" r="2.2" fill="#EF4444" />
          </g>
        )}
        {activeTheme === 'ramadhan' && (
          <g transform="translate(612, 224)">
            <rect x="-2" y="-12" width="4" height="40" fill="#D97706" />
            <path d="M-12 -12 H12" stroke="#FACC15" strokeWidth="2.5" strokeLinecap="round" />
            <polygon points="-9,-10 -3,-2 -9,6 -15,-2" fill="#10B981" stroke="#FEF08A" strokeWidth="1.2" />
            <polygon points="9,-10 15,-2 9,6 3,-2" fill="#059669" stroke="#FEF08A" strokeWidth="1.2" />
            <circle cx="0" cy="-16" r="5" fill="#FACC15" />
          </g>
        )}
        {activeTheme === 'halloween' && (
          <g transform="translate(612, 236)">
            <ellipse cx="0" cy="4" rx="14" ry="11" fill="#EA580C" stroke="#9A3412" strokeWidth="1.2" />
            <rect x="-2" y="-10" width="4" height="5" rx="1" fill="#15803D" />
            <polygon points="-6,2 -2,2 -4,-2" fill="#FEF08A" />
            <polygon points="2,2 6,2 4,-2" fill="#FEF08A" />
            <path d="M-6 8 Q0 12 6 8" fill="none" stroke="#FEF08A" strokeWidth="1.6" />
          </g>
        )}
        {activeTheme === 'rainy' && (
          <g transform="translate(610, 232)">
            <path d="M-18 -8 Q0 -26 18 -8 Z" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="1.4" />
            <line x1="0" y1="-8" x2="0" y2="18" stroke="#E0F2FE" strokeWidth="2.2" />
            <circle cx="-7" cy="14" r="6" fill="#FACC15" />
            <ellipse cx="-2" cy="15" rx="2.5" ry="1.4" fill="#F97316" />
            <circle cx="-5.5" cy="12.5" r="1" fill="#111827" />
          </g>
        )}
        {activeTheme === 'summer' && (
          <g transform="translate(612, 224)">
            <path d="M0 28 Q-4 8 2 -14" fill="none" stroke="#92400E" strokeWidth="5" strokeLinecap="round" />
            <path d="M2 -14 Q-16 -20 -20 -6 Q-6 -10 2 -14 Z" fill="#16A34A" />
            <path d="M2 -14 Q18 -22 22 -8 Q10 -10 2 -14 Z" fill="#22C55E" />
            <path d="M2 -14 Q-12 -30 4 -28 Q4 -20 2 -14 Z" fill="#15803D" />
            <circle cx="-12" cy="22" r="6" fill="#FACC15" stroke="#EF4444" strokeWidth="1.5" />
          </g>
        )}
        {activeTheme === 'newyear' && (
          <g transform="translate(612, 226)">
            <polygon points="0,-24 9,-8 -9,-8" fill="#FACC15" />
            <rect x="-7" y="-8" width="14" height="26" rx="2" fill="#38BDF8" stroke="#FACC15" strokeWidth="1.3" />
            <polygon points="-7,12 -14,22 -7,20" fill="#A855F7" />
            <polygon points="7,12 14,22 7,20" fill="#A855F7" />
            <polygon points="-4,18 0,28 4,18" fill="#F97316" />
          </g>
        )}
        {activeTheme === 'imlek' && (
          <g transform="translate(612, 222)">
            <rect x="-2" y="-14" width="4" height="44" fill="#B45309" />
            <ellipse cx="0" cy="-2" rx="11" ry="10" fill="#DC2626" stroke="#FACC15" strokeWidth="1.5" />
            <line x1="0" y1="8" x2="0" y2="18" stroke="#FACC15" strokeWidth="2.4" />
          </g>
        )}
        {activeTheme === 'independence' && (
          <g transform="translate(604, 212)">
            <rect x="0" y="-12" width="3" height="52" fill="#CBD5E1" />
            <circle cx="1.5" cy="-13" r="2.6" fill="#FACC15" />
            <rect x="3" y="-10" width="26" height="9" fill="#DC2626" />
            <rect x="3" y="-1" width="26" height="9" fill="#FFFFFF" stroke="#E5E7EB" strokeWidth="0.6" />
          </g>
        )}
        {activeTheme === 'batik' && (
          <g transform="translate(612, 222)">
            <rect x="-1.5" y="-10" width="3" height="40" fill="#78350F" />
            <path d="M-16 -6 Q0 -22 16 -6 Z" fill="#D97706" stroke="#FEF3C7" strokeWidth="1.4" />
            <path d="M-16 -6 H16" stroke="#451A03" strokeWidth="2.5" />
            <circle cx="0" cy="-18" r="2.5" fill="#FACC15" />
          </g>
        )}
      </g>

      {/* ANIMATED COUNTERBALANCE FORKLIFT (FACES LEFT TOWARD RACK) */}
      <g ref={forkliftRef} transform="translate(395, 236)">
        {/* Vertical Fixed Mast Rail (telescoping height to reach L5) */}
        <rect x="-4" y="-182" width="7" height="218" rx="2" fill={isDark ? '#475569' : '#334155'} />
        <rect x="2" y="-182" width="3" height="218" fill="#94A3B8" opacity="0.5" />

        {/* Lifting Fork Carriage + Optional Carried Pallet */}
        <g ref={carriageRef} transform="translate(0, 0)">
          <rect x="-8" y="4" width="8" height="26" rx="1.5" fill="#1E293B" />
          {/* Steel Forks pointing Left (-X) */}
          <rect x="-46" y="26" width="42" height="5" rx="1.5" fill="#94A3B8" />
          {/* Carried Labeled Pallet Box */}
          <g ref={cargoOnForkRef} style={{ opacity: 0 }}>
            <rect x="-44" y="20" width="38" height="6" rx="1" fill={cargoColor} />
            <rect
              x="-42"
              y="-4"
              width="34"
              height="24"
              rx="2"
              fill="#D4A373"
              stroke="#78350F"
              strokeWidth="1"
            />
            <rect x="-39" y="1" width="28" height="11" rx="1.5" fill="#FDFDFD" />
            {christmasMode && (
              <>
                <rect x="-27" y="-4" width="4" height="24" fill="#DC2626" opacity="0.6" />
                <rect x="-42" y="13" width="34" height="3" fill="#FACC15" opacity="0.85" />
              </>
            )}
            <text
              x="-25"
              y="9"
              textAnchor="middle"
              fontSize="6.5"
              fontWeight="900"
              fill="#111827"
            >
              {prodShort}
            </text>
          </g>
        </g>

        {/* Forklift Heavy Counterweight Body */}
        <path
          d="M3 10 L58 10 L76 18 L76 34 L3 34 Z"
          fill="#EAB308"
          stroke="#A16207"
          strokeWidth="1.5"
        />
        {/* Counterweight Rear Dark Bumper */}
        <rect x="64" y="16" width="13" height="18" rx="3" fill="#1E293B" />

        {/* Overhead Safety Roll Cage */}
        <path
          d="M8 10 L16 -24 L58 -24 L64 10"
          fill="none"
          stroke="#1E293B"
          strokeWidth="4"
          strokeLinejoin="round"
        />

        {/* Operator Driver Inside Cab (Kostum & Topi Sesuai 10 Tema!) */}
        <circle cx="38" cy="-10" r="6" fill="#FDE68A" />
        {christmasMode ? (
          <>
            <path d="M31 -12 Q38 -25 47 -15 L45 -12 Z" fill="#DC2626" />
            <rect x="30" y="-14" width="16" height="3.2" rx="1.5" fill="#FDFDFD" />
            <circle cx="48" cy="-15" r="2.3" fill="#FDFDFD" />
            <rect x="32" y="-3" width="12" height="13" rx="3" fill="#DC2626" />
            <rect x="36.5" y="-3" width="3" height="13" fill="#FDFDFD" />
          </>
        ) : activeTheme === 'ramadhan' ? (
          <>
            <rect x="32" y="-19" width="12" height="6" rx="1.5" fill="#111827" stroke="#FACC15" strokeWidth="0.9" />
            <rect x="32" y="-3" width="12" height="13" rx="3" fill="#059669" />
          </>
        ) : activeTheme === 'halloween' ? (
          <>
            <polygon points="38,-26 30,-13 46,-13" fill="#581C87" />
            <ellipse cx="38" cy="-13" rx="10" ry="2" fill="#EA580C" />
            <rect x="32" y="-3" width="12" height="13" rx="3" fill="#EA580C" />
          </>
        ) : activeTheme === 'batik' ? (
          <>
            <path d="M31 -12 Q38 -21 45 -12 Z" fill="#451A03" stroke="#D97706" strokeWidth="1.2" />
            <rect x="32" y="-3" width="12" height="13" rx="3" fill="#92400E" stroke="#FDE68A" strokeWidth="0.8" />
          </>
        ) : activeTheme === 'independence' ? (
          <>
            <rect x="32" y="-14.5" width="12" height="2" fill="#DC2626" />
            <rect x="32" y="-12.5" width="12" height="1.8" fill="#FFFFFF" />
            <rect x="32" y="-3" width="12" height="13" rx="3" fill="#DC2626" />
          </>
        ) : activeTheme === 'newyear' ? (
          <>
            <polygon points="38,-25 32,-13 44,-13" fill="#38BDF8" stroke="#FACC15" strokeWidth="1" />
            <circle cx="38" cy="-25" r="1.8" fill="#FACC15" />
            <rect x="32" y="-3" width="12" height="13" rx="3" fill="#1D4ED8" />
          </>
        ) : (
          <>
            <path d="M31 -12 Q38 -19 45 -12 Z" fill={themeCfg.tvWorkerHat} />
            <rect x="32" y="-3" width="12" height="13" rx="3" fill={themeCfg.tvWorkerVest} />
          </>
        )}

        {/* Blinking Amber Roof Strobe Beacon */}
        <circle ref={beaconRef} cx="52" cy="-28" r="5" fill="#F59E0B" />

        {/* Spinning Front & Rear Tires */}
        <g ref={wheel1Ref}>
          <circle cx="14" cy="36" r="10" fill="#0F172A" stroke="#475569" strokeWidth="2" />
          <line x1="14" y1="28" x2="14" y2="44" stroke="#94A3B8" strokeWidth="1.8" />
          <line x1="6" y1="36" x2="22" y2="36" stroke="#94A3B8" strokeWidth="1.8" />
        </g>
        <g ref={wheel2Ref}>
          <circle cx="62" cy="36" r="8.5" fill="#0F172A" stroke="#475569" strokeWidth="2" />
          <line x1="62" y1="29" x2="62" y2="43" stroke="#94A3B8" strokeWidth="1.6" />
          <line x1="55" y1="36" x2="69" y2="36" stroke="#94A3B8" strokeWidth="1.6" />
        </g>
      </g>

      {/* Bottom Floor Legend Strip */}
      <text
        x="156"
        y="297"
        textAnchor="middle"
        fontSize="10"
        fontWeight="800"
        fill={isDark ? '#94A3B8' : '#475569'}
      >
        {`BATCH AKTIF: ${batchShort}`}
      </text>
      <text
        x="400"
        y="297"
        textAnchor="middle"
        fontSize="10"
        fontWeight="800"
        fill={isDark ? '#94A3B8' : '#475569'}
      >
        GANG FORKLIFT (DEPAN)
      </text>
    </svg>
  );
}

// ============================================================================
// RIGHT STAGE: ANIMATED WORKER LOADING PRODUCTS INTO BOX TRUCK (60 FPS RAF)
// ============================================================================

function LoadingWorkerTruckStage({
  dock,
  isDark,
  activeTheme = 'default',
}: {
  dock: LiveLoadingDockState;
  isDark: boolean;
  activeTheme?: AppThemeId;
}) {
  const christmasMode = activeTheme === 'christmas';
  const themeCfg = getThemeConfig(activeTheme);
  const workerRef = useRef<SVGGElement>(null);
  const legLRef = useRef<SVGLineElement>(null);
  const legRRef = useRef<SVGLineElement>(null);
  const workerBoxRef = useRef<SVGGElement>(null);
  const dockLightRef = useRef<SVGCircleElement>(null);
  const reindeerRef = useRef<SVGGElement>(null);
  const rudolphNoseRef = useRef<SVGCircleElement>(null);

  const isActive = dock.is_active;
  const fillPct =
    dock.total_ob_planned > 0
      ? Math.min(100, Math.round((dock.total_ob_loaded / dock.total_ob_planned) * 100))
      : 0;

  // How many cargo columns inside the truck (max 12 visual boxes in 4 cols x 3 rows)
  const totalVisualSlots = 12;
  const filledVisualSlots = isActive
    ? Math.max(
        dock.total_ob_loaded > 0 ? 1 : 0,
        Math.round((fillPct / 100) * totalVisualSlots)
      )
    : 0;

  useEffect(() => {
    let rafId = 0;
    const start = performance.now();

    const animate = (now: number) => {
      const elapsed = (now - start) / 1000;
      const cycle = (elapsed % 4.6) / 4.6;
      const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));

      let wx = 148;
      let carrying = false;
      let facing = 1;
      let stride = 0;

      if (isActive) {
        if (cycle < 0.48) {
          // Worker walks right carrying product box into truck cargo bay
          const t = cycle / 0.48;
          wx = lerp(115, 292, t);
          carrying = true;
          facing = 1;
          stride = Math.sin(elapsed * 11) * 9;
        } else if (cycle < 0.58) {
          // Places box inside truck
          wx = 292;
          carrying = false;
          facing = 1;
          stride = 0;
        } else if (cycle < 0.94) {
          // Walks back left to Staging stack for next box
          const t = (cycle - 0.58) / 0.36;
          wx = lerp(292, 115, t);
          carrying = false;
          facing = -1;
          stride = Math.sin(elapsed * 12) * 9;
        } else {
          wx = 115;
          carrying = true;
          facing = 1;
          stride = 0;
        }
      } else {
        wx = 152;
        carrying = false;
        facing = 1;
        stride = 0;
      }

      if (workerRef.current) {
        workerRef.current.setAttribute(
          'transform',
          `translate(${wx.toFixed(1)}, 196) scale(${facing}, 1)`
        );
      }
      if (legLRef.current) {
        legLRef.current.setAttribute('x2', (stride).toFixed(1));
      }
      if (legRRef.current) {
        legRRef.current.setAttribute('x2', (-stride).toFixed(1));
      }
      if (workerBoxRef.current) {
        workerBoxRef.current.style.opacity = carrying ? '1' : '0';
      }
      if (dockLightRef.current) {
        const pulse = isActive ? 0.45 + 0.55 * Math.abs(Math.sin(elapsed * 5)) : 0.3;
        dockLightRef.current.style.opacity = pulse.toFixed(2);
      }
      if (reindeerRef.current) {
        const bobY = isActive ? Math.sin(elapsed * 6.5) * 4.5 : Math.sin(elapsed * 1.8) * 1.6;
        const tilt = isActive ? Math.sin(elapsed * 6.5) * 2.5 : Math.sin(elapsed * 1.8) * 0.8;
        reindeerRef.current.setAttribute(
          'transform',
          `translate(534, ${(184 + bobY).toFixed(1)}) rotate(${tilt.toFixed(1)} 40 40)`
        );
      }
      if (rudolphNoseRef.current) {
        const glow = 0.55 + 0.45 * Math.abs(Math.sin(elapsed * 4.5));
        rudolphNoseRef.current.style.opacity = glow.toFixed(2);
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [isActive]);

  const prodCode = dock.current_product_code || 'PRODUK';
  const batchLabel = dock.current_batch_id || 'Menunggu batch...';

  return (
    <svg
      viewBox="0 0 640 310"
      className="h-full w-full select-none"
      aria-label={
        christmasMode
          ? 'Animasi live operator muat produk ke dalam Kereta Santa dan Rusa Kutub'
          : 'Animasi live operator muat barang ke dalam mobil truk'
      }
    >
      {/* Background Dock Panel (Menyesuaikan 10 Tema Global) */}
      <rect
        x="0"
        y="0"
        width="640"
        height="310"
        rx="14"
        fill={isDark ? themeCfg.tvSkyDark : themeCfg.tvSkyLight}
      />

      {/* Dekorasi Langit Khusus per Tema */}
      {activeTheme === 'ramadhan' && (
        <g>
          <path d="M578 24 A18 18 0 1 0 596 52 A14 14 0 1 1 578 24 Z" fill="#FACC15" />
          {[320, 390, 470, 530].map((lx, idx) => (
            <g key={lx} transform={`translate(${lx}, ${22 + (idx % 2) * 10})`}>
              <line x1="0" y1="-22" x2="0" y2="0" stroke="#F59E0B" strokeWidth="1" />
              <polygon points="0,0 7,8 0,16 -7,8" fill="#059669" stroke="#FACC15" strokeWidth="1.2" />
            </g>
          ))}
        </g>
      )}
      {activeTheme === 'halloween' && (
        <g>
          <circle cx="580" cy="40" r="18" fill="#FDBA74" opacity="0.3" />
          <circle cx="580" cy="40" r="12" fill="#FED7AA" />
          <g transform="translate(212, 240)">
            <ellipse cx="0" cy="0" rx="13" ry="10" fill="#EA580C" stroke="#9A3412" strokeWidth="1" />
            <rect x="-2" y="-14" width="4" height="5" rx="1" fill="#15803D" />
            <polygon points="-6,-2 -2,-2 -4,-5" fill="#FEF08A" />
            <polygon points="2,-2 6,-2 4,-5" fill="#FEF08A" />
            <path d="M-6 3 Q0 7 6 3" fill="none" stroke="#FEF08A" strokeWidth="1.5" />
          </g>
        </g>
      )}
      {activeTheme === 'rainy' && (
        <g stroke="#38BDF8" strokeWidth="1.5" opacity={isDark ? 0.5 : 0.65}>
          {[70, 140, 210, 285, 355, 425, 495, 565, 615].map((rx, i) => (
            <line key={rx} x1={rx} y1={16 + (i % 3) * 28} x2={rx - 18} y2={76 + (i % 3) * 28} />
          ))}
        </g>
      )}
      {activeTheme === 'summer' && (
        <g>
          <circle cx="585" cy="42" r="24" fill="#FACC15" opacity="0.25" />
          <circle cx="585" cy="42" r="14" fill="#F59E0B" />
        </g>
      )}
      {activeTheme === 'newyear' && (
        <g>
          {[
            [335, 36, '#FACC15'],
            [455, 28, '#38BDF8'],
            [575, 42, '#C084FC'],
          ].map(([fx, fy, col], i) => (
            <g key={i} stroke={String(col)} strokeWidth="1.8" opacity="0.9">
              <line x1={Number(fx) - 13} y1={Number(fy)} x2={Number(fx) + 13} y2={Number(fy)} />
              <line x1={Number(fx)} y1={Number(fy) - 13} x2={Number(fx)} y2={Number(fy) + 13} />
              <line x1={Number(fx) - 9} y1={Number(fy) - 9} x2={Number(fx) + 9} y2={Number(fy) + 9} />
              <line x1={Number(fx) + 9} y1={Number(fy) - 9} x2={Number(fx) - 9} y2={Number(fy) + 9} />
            </g>
          ))}
        </g>
      )}
      {activeTheme === 'imlek' && (
        <g>
          {[320, 420, 520, 595].map((lx) => (
            <g key={lx} transform={`translate(${lx}, 26)`}>
              <line x1="0" y1="-26" x2="0" y2="-10" stroke="#FACC15" strokeWidth="1.5" />
              <ellipse cx="0" cy="0" rx="10" ry="11" fill="#DC2626" stroke="#FACC15" strokeWidth="1.4" />
              <line x1="0" y1="11" x2="0" y2="19" stroke="#FACC15" strokeWidth="2" />
            </g>
          ))}
        </g>
      )}
      {activeTheme === 'independence' && (
        <g>
          <line x1="556" y1="150" x2="556" y2="112" stroke="#94A3B8" strokeWidth="2.5" />
          <rect x="557" y="113" width="32" height="10" fill="#DC2626" />
          <rect x="557" y="123" width="32" height="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="0.6" />
        </g>
      )}
      {activeTheme === 'batik' && (
        <g opacity="0.65">
          {[310, 355, 400, 445, 490, 535, 580].map((bx) => (
            <g key={bx} transform={`translate(${bx}, 26)`}>
              <ellipse cx="0" cy="-5" rx="3" ry="5" fill="#D97706" />
              <ellipse cx="0" cy="5" rx="3" ry="5" fill="#D97706" />
              <ellipse cx="-5" cy="0" rx="5" ry="3" fill="#D97706" />
              <ellipse cx="5" cy="0" rx="5" ry="3" fill="#D97706" />
              <circle cx="0" cy="0" r="2.2" fill="#FDE68A" />
            </g>
          ))}
        </g>
      )}

      {/* Bintang & Salju Halus di Langit Natal */}
      {christmasMode && (
        <g>
          {[
            [310, 26, 2.2],
            [368, 42, 1.8],
            [432, 22, 2.5],
            [505, 36, 2],
            [565, 24, 2.6],
            [612, 52, 2],
            [585, 86, 1.8],
            [528, 78, 2.2],
            [185, 98, 2],
            [236, 128, 1.8],
          ].map(([cx, cy, r], i) => (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={r}
              fill={i % 3 === 0 ? '#FEF08A' : isDark ? '#E0F2FE' : '#FFFFFF'}
              opacity={isDark ? 0.75 : 0.9}
            />
          ))}
        </g>
      )}

      {/* Warehouse Loading Dock Concrete Platform (Left x=0..280) */}
      <rect x="0" y="254" width="280" height="56" fill={isDark ? '#1E293B' : '#CBD5E1'} />
      <rect
        x="0"
        y="252"
        width="280"
        height="4"
        fill={themeCfg.tvDockLineColor}
      />
      {christmasMode && (
        <path
          d="M0 252 Q28 247 56 252 Q92 248 130 252 Q178 247 224 252 Q256 248 280 252 L280 256 L0 256 Z"
          fill="#FFFFFF"
          opacity="0.9"
        />
      )}
      {/* Dock Bumper & Steel Dock Leveler Bridge */}
      <rect x="272" y="248" width="44" height="7" rx="2" fill={christmasMode ? '#CA8A04' : '#64748B'} />
      {/* Snowy Yard / Asphalt Road (Right x=280..640) */}
      <rect
        x="280"
        y="280"
        width="360"
        height="30"
        fill={christmasMode ? (isDark ? '#1E3A5F' : '#DBEAFE') : isDark ? '#0B1118' : '#94A3B8'}
      />
      {christmasMode && (
        <path
          d="M280 282 Q340 273 410 281 Q485 272 560 280 Q605 275 640 281 L640 310 L280 310 Z"
          fill={isDark ? '#E2E8F0' : '#FFFFFF'}
          opacity={isDark ? 0.85 : 0.96}
        />
      )}

      {/* Dock Status Header Gate Light */}
      <rect
        x="248"
        y="26"
        width="26"
        height="58"
        rx="6"
        fill={christmasMode ? '#14532D' : isDark ? '#1E293B' : '#333333'}
        stroke={christmasMode ? '#FACC15' : 'none'}
        strokeWidth="1.2"
      />
      <circle
        ref={dockLightRef}
        cx="261"
        cy="44"
        r="7"
        fill={isActive ? '#25D366' : '#F59E0B'}
      />
      <circle cx="261" cy="68" r="6" fill={isActive ? '#1E293B' : '#EF4444'} />

      {/* Staging Pallet Source Stack on Dock Platform (x=28..106) */}
      <g>
        <rect
          x="26"
          y="246"
          width="82"
          height="7"
          rx="1.5"
          fill={isActive ? '#87BD40' : '#64748B'}
        />
        <rect x="30" y="218" width="34" height="28" rx="2" fill={christmasMode ? '#B91C1C' : '#D4A373'} stroke={christmasMode ? '#FACC15' : '#78350F'} />
        {christmasMode && <rect x="45" y="218" width="4" height="28" fill="#FACC15" />}
        <rect x="68" y="218" width="34" height="28" rx="2" fill={christmasMode ? '#15803D' : '#D4A373'} stroke={christmasMode ? '#FACC15' : '#78350F'} />
        {christmasMode && <rect x="83" y="218" width="4" height="28" fill="#EF4444" />}
        <rect x="46" y="190" width="36" height="28" rx="2" fill="#D4A373" stroke="#78350F" />
        {christmasMode && <rect x="62" y="190" width="4" height="28" fill="#DC2626" opacity="0.7" />}
        <rect x="49" y="198" width="30" height="11" rx="1.5" fill="#FDFDFD" />
        <text x="64" y="206" textAnchor="middle" fontSize="6.5" fontWeight="900" fill="#111827">
          {prodCode.slice(0, 6)}
        </text>
        <text
          x="67"
          y="272"
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="900"
          fill={isDark ? '#CBD5E1' : '#334155'}
        >
          {christmasMode ? 'KADO / PALET' : 'PALET MUAT'}
        </text>
      </g>

      {/* FLOATING LIVE PRODUCT BANNER ABOVE LOADING BRIDGE */}
      <g>
        <rect
          x="24"
          y="22"
          width="214"
          height="50"
          rx="10"
          fill={isDark ? '#142333' : '#FFFFFF'}
          stroke={isActive ? (christmasMode ? '#EF4444' : '#25D366') : '#94A3B8'}
          strokeWidth="1.6"
        />
        <text
          x="36"
          y="40"
          fontSize="8.8"
          fontWeight="800"
          fill={
            isActive
              ? christmasMode
                ? '#FACC15'
                : '#25D366'
              : isDark
              ? '#94A3B8'
              : '#64748B'
          }
        >
          {christmasMode
            ? isActive
              ? 'DIMUAT KE KERETA SANTA:'
              : 'STATUS KERETA SANTA:'
            : isActive
            ? 'SEDANG DIMUAT KE MOBIL:'
            : 'STATUS DOCK MUAT:'}
        </text>
        <text
          x="36"
          y="56"
          fontSize="12"
          fontWeight="900"
          fill={isDark ? '#F8FAFC' : '#111827'}
        >
          {isActive ? `${prodCode} · ${batchLabel.slice(0, 14)}` : 'Standby / Belum Muat'}
        </text>
        {isActive && dock.current_pallet_no && (
          <text
            x="226"
            y="40"
            textAnchor="end"
            fontSize="9.5"
            fontWeight="900"
            fill="#FACC15"
          >
            {`PLT #${dock.current_pallet_no}`}
          </text>
        )}
      </g>

      {/* ==================== KENDARAAN: KERETA SANTA + RUSA (NATAL) ATAU TRUK ==================== */}
      {christmasMode ? (
        <g>
          {/* Capacity Callout Pill Above Santa's Sleigh */}
          <rect
            x="304"
            y="62"
            width="206"
            height="26"
            rx="13"
            fill={isActive ? '#991B1B' : isDark ? '#1E293B' : '#FFFFFF'}
            stroke="#FACC15"
            strokeWidth="1.6"
          />
          <text
            x="407"
            y="79"
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="900"
            fill={isActive ? '#FEF9C3' : isDark ? '#F8FAFC' : '#991B1B'}
          >
            {isActive
              ? `MUATAN ${fillPct}% · ${Number(dock.total_kubikasi || 0).toFixed(1)} m³`
              : 'KERETA SANTA SIAP MUAT'}
          </text>

          {/* Golden Curved Sleigh Runners (Rel Luncur Emas) */}
          <path
            d="M286 276 Q298 282 320 282 L494 282 Q522 282 532 258 Q535 248 524 246 Q516 246 516 254"
            fill="none"
            stroke="#FACC15"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M286 276 Q298 282 320 282 L494 282 Q522 282 532 258"
            fill="none"
            stroke="#A16207"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {/* Golden Sleigh Support Struts */}
          {[336, 408, 476].map((sx) => (
            <line
              key={sx}
              x1={sx}
              y1="252"
              x2={sx + 4}
              y2="280"
              stroke="#EAB308"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          ))}

          {/* Cutaway Santa Sleigh Cargo Frame (Open Interior so 12 Gift Pallets Fill Visibly!) */}
          <path
            d="M294 114 Q282 104 294 96 Q306 94 310 108 L494 108 Q502 108 504 120 L512 186 Q526 196 522 232 Q518 254 494 254 L314 254 Q296 254 294 232 Z"
            fill={isDark ? '#1B1118' : '#FFF7F7'}
            stroke="#B91C1C"
            strokeWidth="3.5"
          />

          {/* Crimson Lower Sleigh Side Hull + Gold Decorative Trim */}
          <path
            d="M294 232 L520 232 Q516 255 494 255 L314 255 Q296 255 294 232 Z"
            fill="#B91C1C"
          />
          <path d="M296 232 L519 232" stroke="#FACC15" strokeWidth="3" />
          <circle cx="297" cy="103" r="5" fill="#FACC15" stroke="#B91C1C" strokeWidth="1.5" />
          <rect x="292" y="114" width="7" height="134" rx="2" fill="#DC2626" />
          <rect x="294" y="114" width="3" height="134" fill="#FACC15" opacity="0.85" />

          {/* Festive Header Stencil Inside Sleigh */}
          <rect x="304" y="114" width="194" height="21" rx="4" fill="#14532D" stroke="#FACC15" strokeWidth="1" />
          <text x="312" y="128" fontSize="9.5" fontWeight="900" fill="#FFFFFF">
            {`KERETA SANTA · ${dock.destination}`}
          </text>
          <text x="492" y="128" textAnchor="end" fontSize="8.8" fontWeight="800" fill="#FEF08A">
            {dock.no_kendaraan || 'NOEL-01'}
          </text>

          {/* Visual Gift/Pallet Cargo Grid Inside Sleigh (4 cols x 3 rows) */}
          {Array.from({ length: totalVisualSlots }, (_, idx) => {
            const col = Math.floor(idx / 3);
            const row = idx % 3;
            const bx = 446 - col * 44;
            const by = 202 - row * 22;
            const isFilled = idx < filledVisualSlots;
            const giftColors = ['#DC2626', '#15803D', '#D4A373', '#B91C1C'];
            const ribbonColors = ['#FACC15', '#EF4444', '#DC2626', '#FEF08A'];

            return (
              <g key={idx}>
                {isFilled ? (
                  <>
                    <rect
                      x={bx}
                      y={by}
                      width="38"
                      height="19"
                      rx="2"
                      fill={giftColors[idx % giftColors.length]}
                      stroke="#78350F"
                      strokeWidth="0.9"
                    />
                    <rect
                      x={bx + 17}
                      y={by}
                      width="4"
                      height="19"
                      fill={ribbonColors[idx % ribbonColors.length]}
                    />
                    <rect x={bx} y={by + 15.5} width="38" height="3.5" rx="1" fill="#87BD40" />
                    <rect x={bx + 10} y={by + 4} width="18" height="7" rx="1.2" fill="#FDFDFD" />
                  </>
                ) : (
                  <rect
                    x={bx}
                    y={by}
                    width="38"
                    height="19"
                    rx="2"
                    fill="none"
                    stroke={isDark ? '#475569' : '#FCA5A5'}
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                )}
              </g>
            );
          })}

          {/* Santa Claus Seated at Front Bow of Sleigh */}
          <g transform="translate(499, 178)">
            <rect x="-8" y="4" width="18" height="22" rx="6" fill="#DC2626" />
            <rect x="-8" y="16" width="18" height="4" fill="#111827" />
            <rect x="0" y="15.5" width="5" height="5" rx="0.8" fill="#FACC15" />
            <circle cx="2" cy="-5" r="7.5" fill="#FDE68A" />
            <path d="M-4 -3 Q2 10 10 -2 Q6 5 1 5 Q-3 5 -4 -3 Z" fill="#FFFFFF" />
            <circle cx="5" cy="-6.5" r="1.1" fill="#111827" />
            <path d="M-6 -9 Q2 -23 11 -11 Z" fill="#DC2626" />
            <rect x="-7" y="-11" width="17" height="3.5" rx="1.5" fill="#FFFFFF" />
            <circle cx="-8" cy="-16" r="2.5" fill="#FFFFFF" />
            <line x1="6" y1="10" x2="22" y2="12" stroke="#DC2626" strokeWidth="4.5" strokeLinecap="round" />
            <circle cx="23" cy="12" r="2.5" fill="#FFFFFF" />
          </g>

          {/* Golden Reins Harness Connecting Sleigh & Santa to Rudolph */}
          <path d="M522 190 Q542 198 566 196" fill="none" stroke="#FACC15" strokeWidth="2.2" />
          <path d="M520 236 Q542 238 564 226" fill="none" stroke="#CA8A04" strokeWidth="2.5" />

          {/* ANIMATED RUSA KUTUB / RUDOLPH THE RED-NOSED REINDEER */}
          <g ref={reindeerRef} transform="translate(534, 184)">
            <line x1="22" y1="54" x2="16" y2="84" stroke="#78350F" strokeWidth="4.5" strokeLinecap="round" />
            <line x1="30" y1="54" x2="32" y2="84" stroke="#92400E" strokeWidth="4.5" strokeLinecap="round" />
            <line x1="56" y1="52" x2="54" y2="84" stroke="#78350F" strokeWidth="4.5" strokeLinecap="round" />
            <line x1="64" y1="50" x2="72" y2="82" stroke="#92400E" strokeWidth="4.5" strokeLinecap="round" />
            <circle cx="16" cy="85" r="2.6" fill="#1F2937" />
            <circle cx="32" cy="85" r="2.6" fill="#1F2937" />
            <circle cx="54" cy="85" r="2.6" fill="#1F2937" />
            <circle cx="72" cy="83" r="2.6" fill="#1F2937" />
            <ellipse cx="14" cy="40" rx="5" ry="3.5" fill="#FEF3C7" />
            <ellipse cx="43" cy="44" rx="26" ry="14" fill="#92400E" />
            <ellipse cx="43" cy="50" rx="18" ry="6.5" fill="#D97706" opacity="0.55" />
            <path d="M29 31 Q43 27 56 32 L54 44 Q43 47 31 44 Z" fill="#DC2626" stroke="#FACC15" strokeWidth="1.2" />
            <path d="M58 38 L68 18 L78 22 L68 44 Z" fill="#92400E" />
            <path d="M58 34 L72 38" stroke="#15803D" strokeWidth="4" strokeLinecap="round" />
            <circle cx="66" cy="39" r="3" fill="#FACC15" />
            <path
              d="M70 12 L64 -4 M67 3 L60 1 M65 -1 L68 -7 M75 11 L78 -5 M76 3 L84 0"
              fill="none"
              stroke="#78350F"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <ellipse cx="67" cy="14" rx="4.5" ry="2.2" transform="rotate(-25 67 14)" fill="#78350F" />
            <ellipse cx="78" cy="18" rx="11" ry="7.5" fill="#B45309" />
            <circle cx="78" cy="15.5" r="1.6" fill="#111827" />
            <circle ref={rudolphNoseRef} cx="89" cy="17" r="7" fill="#EF4444" opacity="0.45" />
            <circle cx="89" cy="17" r="3.6" fill="#EF4444" stroke="#FCA5A5" strokeWidth="0.8" />
          </g>
        </g>
      ) : (
        <g>
          {/* ORNAMEN ATAP KENDARAAN KHUSUS PER TEMA */}
          {activeTheme === 'ramadhan' && (
            <g>
              <path d="M342 108 Q413 78 484 108 Z" fill="#D97706" stroke="#FEF08A" strokeWidth="1.8" />
              <path d="M412 80 A7 7 0 1 0 420 91 A5.5 5.5 0 1 1 412 80 Z" fill="#FEF08A" />
            </g>
          )}
          {activeTheme === 'halloween' && (
            <g>
              <ellipse cx="413" cy="106" rx="88" ry="14" fill="#EA580C" stroke="#9A3412" strokeWidth="1.5" />
              <path d="M413 92 Q418 82 426 86" fill="none" stroke="#15803D" strokeWidth="3.5" strokeLinecap="round" />
            </g>
          )}
          {activeTheme === 'rainy' && (
            <g>
              {/* Payung Raksasa Melindungi Area Muat + Gelombang Air */}
              <path d="M300 108 Q413 62 526 108 Z" fill="#0284C7" stroke="#BAE6FD" strokeWidth="2" />
              <path d="M356 108 Q413 74 470 108 Z" fill="#38BDF8" opacity="0.6" />
              <path
                d="M294 286 Q326 278 358 286 Q390 278 422 286 Q454 278 486 286 Q518 278 550 286 Q582 278 614 286 Q632 280 640 286"
                fill="none"
                stroke="#38BDF8"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            </g>
          )}
          {activeTheme === 'summer' && (
            <g>
              {/* Papan Selancar Warna-Warni di Atap Mobil Pantai */}
              <ellipse cx="412" cy="100" rx="92" ry="9" fill="#FACC15" stroke="#EF4444" strokeWidth="2" />
              <line x1="336" y1="100" x2="488" y2="100" stroke="#06B6D4" strokeWidth="3" />
            </g>
          )}
          {activeTheme === 'newyear' && (
            <g>
              {/* Roket Kembang Api Kembar di Atap */}
              <polygon points="340,76 350,96 330,96" fill="#FACC15" />
              <rect x="333" y="96" width="14" height="12" fill="#38BDF8" />
              <polygon points="486,76 496,96 476,96" fill="#FACC15" />
              <rect x="479" y="96" width="14" height="12" fill="#C084FC" />
            </g>
          )}
          {activeTheme === 'imlek' && (
            <g>
              {/* Kanopi Pagoda Merah-Emas */}
              <path d="M296 108 Q304 94 322 98 H504 Q522 94 530 108 Z" fill="#B91C1C" stroke="#FACC15" strokeWidth="2" />
            </g>
          )}
          {activeTheme === 'independence' && (
            <g>
              {/* Bendera Merah Putih Raksasa Berkibar di Belakang Truk */}
              <line x1="316" y1="108" x2="316" y2="62" stroke="#FACC15" strokeWidth="3" />
              <rect x="318" y="64" width="44" height="13" fill="#DC2626" />
              <rect x="318" y="77" width="44" height="13" fill="#FFFFFF" stroke="#E5E7EB" strokeWidth="0.6" />
            </g>
          )}
          {activeTheme === 'batik' && (
            <g>
              {/* Kanopi Kereta Kencana Emas-Sogan */}
              <path d="M300 108 Q413 80 526 108 Z" fill="#78350F" stroke="#FACC15" strokeWidth="2.2" />
              {[335, 375, 415, 455, 495].map((kx) => (
                <circle key={kx} cx={kx} cy="104" r="3" fill="#FDE68A" />
              ))}
            </g>
          )}

          {/* BADAN KARGO KENDARAAN (OPEN CUTAWAY 12 SLOT) */}
          <rect
            x="306"
            y="108"
            width="214"
            height="142"
            rx={activeTheme === 'halloween' || activeTheme === 'batik' ? '14' : '6'}
            fill={isDark ? '#15202E' : '#FFFFFF'}
            stroke={activeTheme !== 'default' ? themeCfg.tvVehicleStripe : isDark ? '#475569' : '#334155'}
            strokeWidth="3.2"
          />
          <rect x="304" y="106" width="8" height="146" fill={themeCfg.tvVehicleStripe} />
          <rect x="314" y="114" width="198" height="22" rx="4" fill={themeCfg.tvTruckHeaderBg} />
          <text x="322" y="129" fontSize="8.5" fontWeight="900" fill="#FFFFFF">
            {`${themeCfg.tvVehicleTitle} · ${dock.destination.slice(0, 3)}`}
          </text>
          <text x="506" y="129" textAnchor="end" fontSize="8.5" fontWeight="800" fill={themeCfg.tvTruckHeaderText}>
            {dock.no_kendaraan || 'SIAP'}
          </text>

          {Array.from({ length: totalVisualSlots }, (_, idx) => {
            const col = Math.floor(idx / 3);
            const row = idx % 3;
            const bx = 468 - col * 46;
            const by = 216 - row * 28;
            const isFilled = idx < filledVisualSlots;
            const boxFill =
              activeTheme === 'imlek'
                ? idx % 2 === 0
                  ? '#DC2626'
                  : '#D97706'
                : activeTheme === 'independence'
                ? idx % 2 === 0
                  ? '#DC2626'
                  : '#F8FAFC'
                : activeTheme === 'halloween'
                ? idx % 2 === 0
                  ? '#EA580C'
                  : '#6D28D9'
                : activeTheme === 'ramadhan'
                ? idx % 2 === 0
                  ? '#059669'
                  : '#D97706'
                : '#D4A373';

            return (
              <g key={idx}>
                {isFilled ? (
                  <>
                    <rect
                      x={bx}
                      y={by}
                      width="40"
                      height="24"
                      rx="2.5"
                      fill={boxFill}
                      stroke="#78350F"
                      strokeWidth="1"
                    />
                    <rect x={bx} y={by + 20} width="40" height="4" rx="1" fill="#87BD40" />
                    <rect x={bx + 9} y={by + 5} width="22" height="9" rx="1.5" fill="#FDFDFD" />
                  </>
                ) : (
                  <rect
                    x={bx}
                    y={by}
                    width="40"
                    height="24"
                    rx="2.5"
                    fill="none"
                    stroke={isDark ? '#334155' : '#CBD5E1'}
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                )}
              </g>
            );
          })}

          <rect
            x="326"
            y="50"
            width="174"
            height="24"
            rx="12"
            fill={isActive ? themeCfg.tvTruckHeaderBg : isDark ? '#1E293B' : '#E2E8F0'}
            stroke={isActive ? themeCfg.tvVehicleStripe : '#64748B'}
            strokeWidth="1.5"
          />
          <text
            x="413"
            y="66"
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="900"
            fill={isActive ? '#F8FAFC' : isDark ? '#CBD5E1' : '#334155'}
          >
            {isActive
              ? `TERISI ${fillPct}% · ${Number(dock.total_kubikasi || 0).toFixed(1)} m³`
              : `${themeCfg.tvVehicleTitle} SIAP MUAT`}
          </text>

          {/* DEPAN KENDARAAN: KARAKTER PENARIK ANIMASI (UNTA / HANTU / BEBEK / BARONGSAI / KUDA) ATAU KABIN TRUK */}
          {activeTheme === 'ramadhan' ? (
            <>
              <path d="M520 226 Q538 228 552 218" fill="none" stroke="#FACC15" strokeWidth="2.5" />
              <g ref={reindeerRef} transform="translate(534, 184)">
                {/* Unta Lucu Ramadhan */}
                <line x1="20" y1="56" x2="18" y2="86" stroke="#B45309" strokeWidth="5" strokeLinecap="round" />
                <line x1="30" y1="56" x2="32" y2="86" stroke="#92400E" strokeWidth="5" strokeLinecap="round" />
                <line x1="56" y1="56" x2="54" y2="86" stroke="#B45309" strokeWidth="5" strokeLinecap="round" />
                <line x1="66" y1="56" x2="70" y2="86" stroke="#92400E" strokeWidth="5" strokeLinecap="round" />
                <ellipse cx="44" cy="48" rx="28" ry="15" fill="#D97706" />
                <ellipse cx="42" cy="32" rx="13" ry="11" fill="#B45309" />
                <path d="M30 33 Q42 26 55 34 L53 48 Q42 52 31 48 Z" fill="#059669" stroke="#FACC15" strokeWidth="1.5" />
                <path d="M62 42 Q76 34 78 18 L86 20 Q84 42 66 52 Z" fill="#D97706" />
                <ellipse cx="83" cy="18" rx="11" ry="7" fill="#F59E0B" />
                <circle cx="84" cy="16" r="1.6" fill="#111827" />
                <path d="M84 21 Q88 23 91 20" fill="none" stroke="#78350F" strokeWidth="1.4" />
              </g>
            </>
          ) : activeTheme === 'halloween' ? (
            <>
              <path d="M520 220 Q538 214 556 218" fill="none" stroke="#A855F7" strokeWidth="2.5" />
              <g ref={reindeerRef} transform="translate(534, 184)">
                {/* Hantu Lucu Penarik Kereta Labu */}
                <path
                  d="M22 36 A22 22 0 0 1 66 36 V70 L57 62 L48 70 L39 62 L30 70 L22 62 Z"
                  fill="#FFFFFF"
                  stroke="#C084FC"
                  strokeWidth="2"
                />
                <polygon points="44,-4 26,18 62,18" fill="#581C87" />
                <ellipse cx="44" cy="18" rx="22" ry="4" fill="#EA580C" />
                <circle cx="37" cy="35" r="3.2" fill="#1E1B4B" />
                <circle cx="51" cy="35" r="3.2" fill="#1E1B4B" />
                <ellipse cx="44" cy="44" rx="4" ry="3" fill="#EA580C" />
              </g>
            </>
          ) : activeTheme === 'batik' ? (
            <>
              <path d="M520 222 Q540 224 556 216" fill="none" stroke="#FACC15" strokeWidth="2.5" />
              <g ref={reindeerRef} transform="translate(534, 184)">
                {/* Kuda Kereta Kencana Batik */}
                <line x1="20" y1="56" x2="17" y2="86" stroke="#451A03" strokeWidth="4.8" strokeLinecap="round" />
                <line x1="29" y1="56" x2="31" y2="86" stroke="#78350F" strokeWidth="4.8" strokeLinecap="round" />
                <line x1="56" y1="54" x2="54" y2="86" stroke="#451A03" strokeWidth="4.8" strokeLinecap="round" />
                <line x1="65" y1="54" x2="71" y2="84" stroke="#78350F" strokeWidth="4.8" strokeLinecap="round" />
                <path d="M10 42 Q4 52 10 62" fill="none" stroke="#1F2937" strokeWidth="4" strokeLinecap="round" />
                <ellipse cx="43" cy="46" rx="26" ry="14" fill="#78350F" />
                <path d="M28 33 Q43 29 56 34 L54 48 Q43 52 30 48 Z" fill="#451A03" stroke="#FACC15" strokeWidth="1.5" />
                <path d="M58 38 L68 16 L80 20 L68 46 Z" fill="#78350F" />
                <ellipse cx="80" cy="19" rx="11" ry="7" fill="#92400E" />
                <circle cx="80" cy="16.5" r="1.6" fill="#111827" />
                <polygon points="72,12 76,2 80,12" fill="#FACC15" />
              </g>
            </>
          ) : (
            <>
              <path
                d="M524 150 L578 150 L608 188 L614 246 L524 246 Z"
                fill={activeTheme !== 'default' ? themeCfg.tvVehicleCab : isDark ? '#334155' : '#475569'}
                stroke="#1E293B"
                strokeWidth="2"
              />
              <path
                d="M552 158 L576 158 L598 188 L552 188 Z"
                fill={isDark ? '#38BDF8' : '#BAE6FD'}
                opacity="0.88"
              />
              <rect x="524" y="212" width="88" height="10" fill={themeCfg.tvVehicleStripe} />
              <rect x="606" y="224" width="8" height="10" rx="2" fill="#FEF08A" />
              {activeTheme === 'rainy' && (
                <>
                  <polygon points="614,224 640,210 640,252 614,234" fill="#FEF08A" opacity="0.34" />
                  {/* Bebek Karet Kuning Mengapung di Depan Kabin */}
                  <g ref={reindeerRef} transform="translate(534, 184)">
                    <ellipse cx="48" cy="84" rx="14" ry="8" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
                    <circle cx="56" cy="74" r="7.5" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
                    <ellipse cx="64" cy="75" rx="4" ry="2.2" fill="#F97316" />
                    <circle cx="58" cy="72" r="1.4" fill="#111827" />
                  </g>
                </>
              )}
              {activeTheme === 'imlek' && (
                <g ref={reindeerRef} transform="translate(534, 184)">
                  {/* Kepala Barongsai Lucu Mengangguk di Depan Truk */}
                  <circle cx="48" cy="14" r="18" fill="#DC2626" stroke="#FACC15" strokeWidth="2.5" />
                  <circle cx="35" cy="0" r="5" fill="#FACC15" />
                  <circle cx="61" cy="0" r="5" fill="#FACC15" />
                  <circle cx="42" cy="12" r="4.5" fill="#FFFFFF" />
                  <circle cx="54" cy="12" r="4.5" fill="#FFFFFF" />
                  <circle cx="43" cy="12" r="2.2" fill="#111827" />
                  <circle cx="55" cy="12" r="2.2" fill="#111827" />
                  <path d="M38 22 Q48 28 58 22" fill="none" stroke="#FEF08A" strokeWidth="2.2" strokeLinecap="round" />
                </g>
              )}
              {(activeTheme === 'newyear' || activeTheme === 'independence') && (
                <g ref={reindeerRef} transform="translate(534, 184)">
                  {/* Rangkaian Balon Mengambang di Atas Kabin */}
                  <line x1="44" y1="6" x2="48" y2="-22" stroke="#CBD5E1" strokeWidth="1.3" />
                  <line x1="48" y1="6" x2="62" y2="-16" stroke="#CBD5E1" strokeWidth="1.3" />
                  <ellipse
                    cx="46"
                    cy="-28"
                    rx="9"
                    ry="11"
                    fill={activeTheme === 'independence' ? '#DC2626' : '#FACC15'}
                  />
                  <ellipse
                    cx="62"
                    cy="-22"
                    rx="9"
                    ry="11"
                    fill={activeTheme === 'independence' ? '#FFFFFF' : '#38BDF8'}
                    stroke="#DC2626"
                    strokeWidth={activeTheme === 'independence' ? '1' : '0'}
                  />
                </g>
              )}
            </>
          )}

          {/* CHASSIS & RODA (Klasik Jari-Jari Emas untuk Batik/Halloween/Ramadhan, Ban Truk untuk Lainnya) */}
          <rect
            x="314"
            y="250"
            width={activeTheme === 'ramadhan' || activeTheme === 'halloween' || activeTheme === 'batik' ? '204' : '292'}
            height="12"
            rx="3"
            fill={activeTheme === 'batik' ? '#78350F' : '#1E293B'}
          />
          {(activeTheme === 'ramadhan' || activeTheme === 'halloween' || activeTheme === 'batik'
            ? [356, 476]
            : [358, 402, 568]
          ).map((wx) => (
            <g key={wx}>
              <circle
                cx={wx}
                cy="272"
                r="18"
                fill="#0F172A"
                stroke={activeTheme === 'batik' || activeTheme === 'ramadhan' ? '#FACC15' : '#475569'}
                strokeWidth="3"
              />
              <circle cx={wx} cy="272" r="7" fill={activeTheme === 'batik' ? '#D97706' : '#94A3B8'} />
            </g>
          ))}
        </g>
      )}

      {/* ANIMATED WAREHOUSE LOADER WORKER (KOSTUM & TOPI PER TEMA) */}
      <g ref={workerRef} transform="translate(152, 196)">
        <line
          ref={legLRef}
          x1="0"
          y1="30"
          x2="0"
          y2="54"
          stroke={isDark ? '#CBD5E1' : '#1E293B'}
          strokeWidth="6"
          strokeLinecap="round"
        />
        <line
          ref={legRRef}
          x1="0"
          y1="30"
          x2="0"
          y2="54"
          stroke={isDark ? '#94A3B8' : '#334155'}
          strokeWidth="6"
          strokeLinecap="round"
        />
        <rect x="-10" y="0" width="20" height="32" rx="6" fill={themeCfg.tvWorkerVest} />
        <rect x="-10" y="10" width="20" height="3.5" fill="#FEF08A" />
        <rect x="-10" y="20" width="20" height="3.5" fill={christmasMode || activeTheme === 'independence' ? '#FFFFFF' : '#FEF08A'} />
        <circle cx="0" cy="-10" r="8.5" fill="#FDE68A" />
        {christmasMode ? (
          <>
            <path d="M-10 -12 Q-2 -27 12 -15 L10 -12 Z" fill="#DC2626" />
            <rect x="-11" y="-14.5" width="22" height="3.8" rx="1.8" fill="#FFFFFF" />
            <circle cx="13" cy="-15" r="2.8" fill="#FFFFFF" />
          </>
        ) : activeTheme === 'ramadhan' ? (
          <rect x="-8.5" y="-21" width="17" height="8" rx="2" fill="#111827" stroke="#FACC15" strokeWidth="1" />
        ) : activeTheme === 'halloween' ? (
          <>
            <polygon points="0,-30 -10,-14 10,-14" fill="#581C87" />
            <ellipse cx="0" cy="-14" rx="13" ry="2.6" fill="#EA580C" />
          </>
        ) : activeTheme === 'summer' ? (
          <>
            <ellipse cx="0" cy="-14" rx="14" ry="3.2" fill="#FDE68A" stroke="#D97706" strokeWidth="1" />
            <path d="M-8 -14 Q0 -24 8 -14 Z" fill="#F59E0B" />
          </>
        ) : activeTheme === 'newyear' ? (
          <>
            <polygon points="0,-29 -8,-14 8,-14" fill="#38BDF8" stroke="#FACC15" strokeWidth="1" />
            <circle cx="0" cy="-29" r="2.2" fill="#FACC15" />
          </>
        ) : activeTheme === 'independence' ? (
          <>
            <rect x="-9" y="-15.5" width="18" height="2.8" fill="#DC2626" />
            <rect x="-9" y="-12.7" width="18" height="2.4" fill="#FFFFFF" />
          </>
        ) : activeTheme === 'batik' ? (
          <path d="M-10 -12 Q0 -24 10 -12 Z" fill="#451A03" stroke="#D97706" strokeWidth="1.5" />
        ) : (
          <path d="M-10 -12 Q0 -23 11 -12 Z" fill={themeCfg.tvWorkerHat} />
        )}
        <line
          x1="6"
          y1="8"
          x2="24"
          y2="14"
          stroke="#FDE68A"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <g ref={workerBoxRef} style={{ opacity: 0 }}>
          <rect
            x="16"
            y="-4"
            width="28"
            height="24"
            rx="2.5"
            fill={christmasMode ? '#B91C1C' : '#D4A373'}
            stroke={christmasMode ? '#FACC15' : '#78350F'}
            strokeWidth="1.2"
          />
          {christmasMode && <rect x="28" y="-4" width="4" height="24" fill="#FACC15" />}
          <rect x="19" y="2" width="22" height="10" rx="1.5" fill="#FDFDFD" />
          <text x="30" y="9.5" textAnchor="middle" fontSize="6" fontWeight="900" fill="#111827">
            {prodCode.slice(0, 5)}
          </text>
        </g>
      </g>

      {/* Bottom Dock Label */}
      <text
        x="194"
        y="297"
        textAnchor="middle"
        fontSize="10"
        fontWeight="800"
        fill={isDark ? '#94A3B8' : '#334155'}
      >
        {christmasMode ? 'DOCK MUAT KERETA SANTA' : 'DOCK LOADING DEPAN'}
      </text>
    </svg>
  );
}

// ============================================================================
// MAIN BIG-SCREEN TV LIVE OPERATIONS BOARD
// ============================================================================

export default function LiveOperationsBoard({
  stagingGroups,
  totalRackFilled,
  totalRackCapacity = 700,
  realtimeConnected,
  activeTheme,
  christmasMode = false,
}: LiveOperationsBoardProps) {
  const effectiveTheme: AppThemeId = activeTheme || (christmasMode ? 'christmas' : 'default');
  const themeCfg = getThemeConfig(effectiveTheme);
  const isChristmas = effectiveTheme === 'christmas';
  const containerRef = useRef<HTMLDivElement>(null);
  const [darkTv, setDarkTv] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [demoTick, setDemoTick] = useState(0);
  const [clockText, setClockText] = useState('');

  // Live Supabase feeds
  const [opsFeed, setOpsFeed] = useState<LiveOperationEvent[]>([]);
  const [loadingDocks, setLoadingDocks] = useState<Record<string, LiveLoadingDockState>>({});
  const [selectedDockDest, setSelectedDockDest] = useState<string>('JAKARTA');
  const [manualDockPick, setManualDockPick] = useState(false);

  // Live digital wall clock (1s tick)
  useEffect(() => {
    const updateClock = () => {
      setClockText(
        new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    };
    updateClock();
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, []);

  // Track Fullscreen API state
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Demo mode ticker (only when user clicks Simulasi Demo)
  useEffect(() => {
    if (!demoMode) return;
    const id = setInterval(() => {
      setDemoTick((t) => t + 1);
    }, 5500);
    return () => clearInterval(id);
  }, [demoMode]);

  // Initial fetch + Supabase Realtime for live_operations_feed & live_loading_state
  const fetchLiveSnapshot = useCallback(async () => {
    try {
      const [{ data: ops }, { data: docks }] = await Promise.all([
        supabase
          .from('live_operations_feed')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(12),
        supabase.from('live_loading_state').select('*'),
      ]);

      if (ops) {
        setOpsFeed(ops as LiveOperationEvent[]);
      }
      if (docks) {
        const map: Record<string, LiveLoadingDockState> = {};
        (docks as LiveLoadingDockState[]).forEach((row) => {
          map[row.destination] = {
            ...row,
            items_summary: Array.isArray(row.items_summary) ? row.items_summary : [],
          };
        });
        setLoadingDocks(map);
      }
    } catch {
      // ignore initial fetch error
    }
  }, []);

  useEffect(() => {
    fetchLiveSnapshot();

    const ch = supabase
      .channel('tv_live_operations_board_v1')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'live_operations_feed' },
        (payload: any) => {
          const row = payload.new as LiveOperationEvent;
          if (!row?.id) return;
          setDemoMode(false);
          setOpsFeed((prev) => [row, ...prev.filter((x) => x.id !== row.id)].slice(0, 15));
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'live_loading_state' },
        (payload: any) => {
          const row = payload.new as LiveLoadingDockState;
          if (!row?.destination) return;
          setDemoMode(false);
          setLoadingDocks((prev) => ({
            ...prev,
            [row.destination]: {
              ...row,
              items_summary: Array.isArray(row.items_summary) ? row.items_summary : [],
            },
          }));
          if (row.is_active) {
            setManualDockPick(false);
            setSelectedDockDest(row.destination);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [fetchLiveSnapshot]);

  // Auto-focus active loading dock if not manually overridden
  useEffect(() => {
    if (manualDockPick) return;
    const activeDocks = Object.values(loadingDocks)
      .filter((d) => d.is_active)
      .sort(
        (a, b) =>
          new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime()
      );
    if (activeDocks.length > 0) {
      setSelectedDockDest(activeDocks[0].destination);
    }
  }, [loadingDocks, manualDockPick]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if fullscreen denied
    }
  };

  // Effective displayed Forklift event (Real Live vs Demo Preview)
  const latestForkliftEvent: LiveOperationEvent | null = useMemo(() => {
    if (demoMode) {
      return DEMO_FORKLIFT_EVENTS[demoTick % DEMO_FORKLIFT_EVENTS.length];
    }
    return opsFeed[0] || null;
  }, [demoMode, demoTick, opsFeed]);

  // Effective displayed Loading Dock state
  const activeDockState: LiveLoadingDockState = useMemo(() => {
    if (demoMode) {
      return createDemoDockState(demoTick);
    }
    return (
      loadingDocks[selectedDockDest] || {
        destination: selectedDockDest,
        is_active: false,
        operator_name: '-',
        no_kendaraan: '',
        vehicle_type: 'CDD',
        current_batch_id: null,
        current_product_code: null,
        current_product_name: null,
        current_pallet_no: null,
        total_batches: 0,
        total_ob_planned: 0,
        total_ob_loaded: 0,
        total_ob_remaining: 0,
        total_pallets_planned: 0,
        total_pallets_loaded: 0,
        total_kubikasi: 0,
        ppic_target_ob: 0,
        items_summary: [],
        last_action_text: `Menunggu proses muat (${selectedDockDest})`,
        updated_at: '',
      }
    );
  }, [demoMode, demoTick, loadingDocks, selectedDockDest]);

  const totalStagingPallets = useMemo(
    () => stagingGroups.reduce((acc, g) => acc + g.count, 0),
    [stagingGroups]
  );

  const forkliftBadge = getEventBadgeStyle(latestForkliftEvent?.event_type || 'STANDBY');
  const vehicleCap = getLiveVehicleCap(activeDockState.vehicle_type);
  const loadedKubikasiM3 = Math.max(0, Number(activeDockState.total_kubikasi || 0));
  const remainingKubikasiM3 = Math.max(0, Number((vehicleCap.max - loadedKubikasiM3).toFixed(2)));
  const isOverKubikasi = loadedKubikasiM3 > vehicleCap.max;
  const dockFillPct =
    loadedKubikasiM3 > 0
      ? Math.min(100, Math.round((loadedKubikasiM3 / vehicleCap.max) * 100))
      : activeDockState.total_ob_planned > 0
      ? Math.min(
          100,
          Math.round(
            (activeDockState.total_ob_loaded / activeDockState.total_ob_planned) * 100
          )
        )
      : 0;

  const shellBg = darkTv
    ? 'bg-[#081018] text-[#F1F5F9]'
    : 'bg-[#F7F8FA] text-[#101828]';
  const panelBg = darkTv
    ? 'border-[#1E2E3E] bg-[#0D1620]'
    : 'border-[#E4E7EC] bg-[#FFFFFF]';
  const subCardBg = darkTv
    ? 'border-[#1E2E3E] bg-[#131F2D]'
    : 'border-[#E4E7EC] bg-[#F9FAFB]';
  const mutedTxt = darkTv ? 'text-[#94A3B8]' : 'text-[#667085]';

  return (
    <main
      ref={containerRef}
      className={`flex h-full w-full flex-col overflow-hidden transition-colors ${shellBg}`}
    >
      {/* ==================== TV CONTROL TOP STRIP ==================== */}
      <div
        className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 ${
          darkTv ? 'border-[#1E2E3E] bg-[#0B131C]' : 'border-[#E4E7EC] bg-white'
        }`}
      >
        {/* Left: Live On-Air Status & Warehouse Occupancy */}
        <div className="flex items-center gap-3">
          <div
            className="flex items-center gap-2 rounded-lg px-2.5 py-1 ring-1"
            style={{
              backgroundColor: themeCfg.tvBadgeBg,
              boxShadow: `inset 0 0 0 1px ${themeCfg.tvBadgeRing}`,
            }}
          >
            <span
              className="h-2.5 w-2.5 animate-pulse rounded-full"
              style={{ backgroundColor: themeCfg.tvBadgeText }}
            />
            <span
              className="text-xs font-black tracking-wider uppercase"
              style={{ color: themeCfg.tvBadgeText }}
            >
              {demoMode
                ? `SIMULASI · ${themeCfg.shortLabel.toUpperCase()}`
                : realtimeConnected
                ? themeCfg.tvEditionLabel
                : 'LIVE BOARD'}
            </span>
          </div>
          <div className={`hidden text-xs font-bold sm:block ${mutedTxt}`}>
            Okupansi Rak:{' '}
            <span className={darkTv ? 'font-black text-white' : 'font-black text-[#111827]'}>
              {totalRackFilled}/{totalRackCapacity}
            </span>{' '}
            · Staging:{' '}
            <span className="font-black text-[#EAB308]">{totalStagingPallets} Plt</span>
          </div>
        </div>

        {/* Right: Digital Clock + Demo + Theme + TV Fullscreen */}
        <div className="flex items-center gap-2">
          <div
            className={`rounded-lg border px-3 py-1 font-mono text-sm font-black tracking-wider ${
              darkTv
                ? 'border-[#1E2E3E] bg-[#131F2D] text-[#38BDF8]'
                : 'border-[#D1D5DB] bg-[#F3F4F6] text-[#111827]'
            }`}
          >
            {clockText || '--:--:--'} WIB
          </div>

          <button
            type="button"
            aria-pressed={demoMode}
            onClick={() => setDemoMode((v) => !v)}
            className={`min-h-[32px] rounded-lg border px-2.5 text-xs font-bold transition ${
              demoMode
                ? 'border-[#EAB308] bg-[#EAB308] text-[#111827]'
                : darkTv
                ? 'border-[#334155] bg-[#131F2D] text-[#E2E8F0] hover:border-[#87BD40]'
                : 'border-[#D1D5DB] bg-white text-[#333333] hover:bg-gray-100'
            }`}
          >
            {demoMode ? 'Stop Demo' : 'Simulasi Demo'}
          </button>

          <button
            type="button"
            onClick={() => setDarkTv((v) => !v)}
            className={`min-h-[32px] rounded-lg border px-2.5 text-xs font-bold transition ${
              darkTv
                ? 'border-[#334155] bg-[#131F2D] text-[#E2E8F0] hover:border-[#38BDF8]'
                : 'border-[#D1D5DB] bg-white text-[#333333] hover:bg-gray-100'
            }`}
          >
            {darkTv ? 'Terang' : 'TV Gelap'}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="min-h-[34px] cursor-pointer rounded-xl bg-[#15803D] px-3.5 text-xs font-semibold text-white transition hover:bg-[#166534]"
          >
            {isFullscreen ? 'Keluar TV' : 'Layar Penuh TV'}
          </button>
        </div>
      </div>

      {/* ==================== MAIN SPLIT TV STAGE (50% FORKLIFT | 50% MUAT) ==================== */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-2 lg:overflow-hidden">
        {/* ==================== PANEL KIRI: AKTIVITAS FORKLIFT & RADIO SHUTTLE ==================== */}
        <section
          aria-label="Monitor Live Forklift dan Radio Shuttle"
          className={`flex min-h-0 flex-col rounded-2xl border p-3 shadow-sm ${panelBg}`}
        >
          {/* Header Banner (Dibaca dari jauh oleh Tim Muat) */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span
                className="inline-block rounded-md px-2.5 py-0.5 text-[11px] font-black tracking-wider uppercase"
                style={{
                  backgroundColor: forkliftBadge.bg,
                  color: forkliftBadge.text,
                }}
              >
                {forkliftBadge.label}
              </span>
              <h2 className="mt-1 text-lg leading-tight font-black tracking-tight xl:text-2xl">
                {latestForkliftEvent
                  ? `${latestForkliftEvent.batch_id}${
                      latestForkliftEvent.product_code
                        ? ` (${latestForkliftEvent.product_code})`
                        : ''
                    }`
                  : 'Menunggu Aktivitas Forklift / Shuttle'}
              </h2>
            </div>

            {latestForkliftEvent && (
              <div className={`rounded-xl border px-3 py-1.5 text-right ${subCardBg}`}>
                <div className="text-[10px] font-bold uppercase opacity-70">
                  Rute & Jumlah
                </div>
                <div className="text-sm font-black text-[#87BD40] xl:text-base">
                  {latestForkliftEvent.from_loc} -&gt; {latestForkliftEvent.to_loc}
                </div>
                <div className={`text-[11px] font-bold ${mutedTxt}`}>
                  {latestForkliftEvent.qty_pallets} Palet · PIC {latestForkliftEvent.operator_name}
                </div>
              </div>
            )}
          </div>

          {/* Live Animated Forklift + 5-Level Shuttle Rack Stage */}
          <div className="min-h-[210px] flex-1 overflow-hidden rounded-xl">
            <ForkliftShuttleStage
              event={latestForkliftEvent}
              isDark={darkTv}
              stagingCount={totalStagingPallets}
              activeTheme={effectiveTheme}
            />
          </div>

          {/* Bottom Strip: Antrean Staging + Log Pergerakan Forklift Terbaru */}
          <div className="mt-2.5 grid shrink-0 grid-cols-1 gap-2 sm:grid-cols-2">
            {/* Staging Ready Card */}
            <div className={`rounded-xl border p-2.5 ${subCardBg}`}>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11px] font-black tracking-wide text-[#EAB308] uppercase">
                  Siap di Area Staging
                </span>
                <span className="rounded bg-[#EAB308]/20 px-1.5 py-0.5 text-[10px] font-black text-[#EAB308]">
                  {stagingGroups.length} Batch · {totalStagingPallets} Plt
                </span>
              </div>
              {stagingGroups.length === 0 ? (
                <p className={`text-xs font-semibold ${mutedTxt}`}>
                  Area staging sedang kosong.
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  {stagingGroups.slice(0, 3).map((sg) => (
                    <div
                      key={sg.batch_id}
                      className="flex items-center justify-between text-xs font-bold"
                    >
                      <span className="truncate">{sg.batch_id}</span>
                      <span className="ml-2 shrink-0 text-[11px] text-[#87BD40]">
                        {sg.count} Plt ({sg.destination || '-'})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Latest Forklift Activity Feed */}
            <div className={`rounded-xl border p-2.5 ${subCardBg}`}>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11px] font-black tracking-wide uppercase">
                  Pergerakan Terakhir
                </span>
                <span className={`text-[10px] font-bold ${mutedTxt}`}>Realtime</span>
              </div>
              {opsFeed.length === 0 && !demoMode ? (
                <p className={`text-xs font-semibold ${mutedTxt}`}>
                  Belum ada pergerakan tercatat sesi ini.
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  {(demoMode ? DEMO_FORKLIFT_EVENTS.slice(0, 3) : opsFeed.slice(0, 3)).map(
                    (ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between gap-2 text-[11px] font-bold"
                      >
                        <span className="truncate">
                          <span className="font-black text-[#87BD40]">{ev.event_type}</span>{' '}
                          {ev.batch_id} ({ev.from_loc}-&gt;{ev.to_loc})
                        </span>
                        <span className={`shrink-0 font-mono text-[10px] ${mutedTxt}`}>
                          {formatTimeShort(ev.created_at)}
                        </span>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ==================== PANEL KANAN: AKTIVITAS ORANG MUAT KE MOBIL ==================== */}
        <section
          aria-label="Monitor Live Muat Produk ke Mobil"
          className={`flex min-h-0 flex-col rounded-2xl border p-3 shadow-sm ${panelBg}`}
        >
          {/* Header Banner + Switch Destinasi Mobil */}
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-block rounded-md px-2.5 py-0.5 text-[11px] font-black tracking-wider uppercase ${
                    activeDockState.is_active
                      ? 'bg-[#25D366] text-[#081018]'
                      : 'bg-[#334155] text-[#E2E8F0]'
                  }`}
                >
                  {activeDockState.is_active
                    ? `SEDANG MUAT: ${activeDockState.destination}`
                    : `DOCK ${activeDockState.destination} STANDBY`}
                </span>
                {activeDockState.no_kendaraan && (
                  <span className="rounded-md bg-[#EAB308] px-2 py-0.5 text-[11px] font-black text-[#111827] uppercase">
                    {activeDockState.no_kendaraan}
                  </span>
                )}
              </div>
              <h2 className="mt-1 truncate text-lg leading-tight font-black tracking-tight xl:text-2xl">
                {activeDockState.is_active && activeDockState.current_product_code
                  ? `${activeDockState.current_product_code} · ${
                      activeDockState.current_batch_id || ''
                    }`
                  : activeDockState.last_action_text || 'Belum ada mobil dimuat'}
              </h2>
            </div>

            {/* Destination Tabs (4 Docks: JAK, SUR, CIK, EXP) */}
            <div className="flex items-center gap-1" role="group" aria-label="Pilih Dock Tujuan">
              {DEST_ORDER.map((dest) => {
                const st = loadingDocks[dest];
                const isSelected = activeDockState.destination === dest;
                const isLiveDock = demoMode ? dest === 'JAKARTA' : Boolean(st?.is_active);
                return (
                  <button
                    key={dest}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setManualDockPick(true);
                      setSelectedDockDest(dest);
                    }}
                    className={`relative min-h-[28px] rounded-lg px-2 py-1 text-[10px] font-black transition ${
                      isSelected
                        ? 'bg-[#6E9E31] text-white'
                        : darkTv
                        ? 'bg-[#131F2D] text-[#94A3B8] hover:text-white'
                        : 'bg-[#F3F4F6] text-[#525252] hover:bg-gray-200'
                    }`}
                  >
                    {dest.slice(0, 3)}
                    {isLiveDock && (
                      <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#25D366]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Animated Loading Worker + Kereta Santa / Cutaway Truck Stage */}
          <div className="min-h-[210px] flex-1 overflow-hidden rounded-xl">
            <LoadingWorkerTruckStage
              dock={activeDockState}
              isDark={darkTv}
              activeTheme={effectiveTheme}
            />
          </div>

          {/* Giant Forklift-Readable Capacity & Remaining Quota Panel */}
          <div className="mt-2.5 flex shrink-0 flex-col gap-2">
            {/* Wide Capacity Bar */}
            <div className={`rounded-xl border p-2.5 ${subCardBg}`}>
              <div className="mb-1.5 flex items-center justify-between text-xs font-black">
                <span>
                  {activeDockState.is_active
                    ? activeDockState.last_action_text
                    : isChristmas
                    ? 'Progress Muatan Kereta Santa'
                    : 'Progress Kapasitas Muat Mobil'}
                </span>
                <span className="text-sm text-[#25D366]">{dockFillPct}%</span>
              </div>
              <div
                className={`h-3.5 w-full overflow-hidden rounded-full ${
                  darkTv ? 'bg-[#1E2E3E]' : 'bg-[#E5E7EB]'
                }`}
              >
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${dockFillPct}%`,
                    background: themeCfg.tvProgressGradient,
                  }}
                />
              </div>

              {/* 3 Big KPI Numbers for Forklift Operator to Read From Afar (Kubikasi m3) */}
              <div className="mt-2 grid grid-cols-3 gap-2">
                <div
                  className={`rounded-lg border px-2.5 py-1.5 ${
                    darkTv ? 'border-[#1E2E3E] bg-[#0D1620]' : 'border-[#E4E7EC] bg-white'
                  }`}
                >
                  <div className={`text-[10px] font-bold uppercase ${mutedTxt}`}>
                    Sudah Masuk
                  </div>
                  <div className="text-base font-black text-[#87BD40] tabular-nums xl:text-lg">
                    {loadedKubikasiM3.toFixed(2)} m³
                  </div>
                  <div className={`text-[10px] font-bold ${mutedTxt}`}>
                    {vehicleCap.label} · {dockFillPct}% terisi
                  </div>
                </div>

                <div
                  className={`rounded-lg border px-2.5 py-1.5 ${
                    isOverKubikasi
                      ? 'border-[#DC2626] bg-[#DC2626]/15'
                      : remainingKubikasiM3 > 0
                      ? 'border-[#EAB308] bg-[#EAB308]/12'
                      : darkTv
                      ? 'border-[#1E2E3E] bg-[#0D1620]'
                      : 'border-[#E4E7EC] bg-white'
                  }`}
                >
                  <div
                    className={`text-[10px] font-black uppercase ${
                      isOverKubikasi ? 'text-[#EF4444]' : 'text-[#EAB308]'
                    }`}
                  >
                    Sisa Kapasitas
                  </div>
                  <div
                    className={`text-base font-black tabular-nums xl:text-lg ${
                      isOverKubikasi ? 'text-[#EF4444]' : 'text-[#EAB308]'
                    }`}
                  >
                    {remainingKubikasiM3.toFixed(2)} m³
                  </div>
                  <div className={`text-[10px] font-bold ${mutedTxt}`}>
                    {isOverKubikasi
                      ? `Over ${(loadedKubikasiM3 - vehicleCap.max).toFixed(2)} m³`
                      : `Maks ${vehicleCap.max} m³ (${vehicleCap.label})`}
                  </div>
                </div>

                <div
                  className={`rounded-lg border px-2.5 py-1.5 ${
                    darkTv ? 'border-[#1E2E3E] bg-[#0D1620]' : 'border-[#E5E7EB] bg-white'
                  }`}
                >
                  <div className={`text-[10px] font-bold uppercase ${mutedTxt}`}>
                    Target PPIC / PIC
                  </div>
                  <div className="text-base font-black xl:text-lg">
                    {activeDockState.ppic_target_ob > 0
                      ? `${activeDockState.ppic_target_ob} OB`
                      : `${activeDockState.total_ob_planned} OB`}
                  </div>
                  <div className={`truncate text-[10px] font-bold ${mutedTxt}`}>
                    PIC: {activeDockState.operator_name || '-'}
                  </div>
                </div>
              </div>
            </div>

            {/* Active Batches Being Loaded Strip */}
            {activeDockState.items_summary.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {activeDockState.items_summary.slice(0, 4).map((it) => {
                  const done = it.ob_loaded >= it.ob_planned && it.ob_planned > 0;
                  return (
                    <span
                      key={it.batch_id}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                        done
                          ? 'border-[#6E9E31] bg-[#6E9E31]/20 text-[#87BD40]'
                          : subCardBg
                      }`}
                    >
                      <span className="font-black">{it.product_code}</span>
                      <span className={mutedTxt}>{it.batch_id}</span>
                      <span className="font-black text-[#EAB308]">
                        {it.ob_loaded}/{it.ob_planned} OB
                      </span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
