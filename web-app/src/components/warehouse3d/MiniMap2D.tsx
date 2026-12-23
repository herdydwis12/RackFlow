'use client';

import React, { useMemo } from 'react';
import {
  ALL_LANES,
  DEST_HEX_COLORS,
  MAX_DEEP,
  type AtmosphereMode,
  type CameraTelemetry,
  type ColorDisplayMode,
  type InventoryPallet,
  type LaneId,
  LANE_X_POS,
  getDeepZ,
  isStagingRecord,
  normalizeDestinationKey,
} from './types';

interface MiniMap2DProps {
  pallets: InventoryPallet[];
  activeLevel: number | 'ALL';
  colorMode: ColorDisplayMode;
  atmosphere: AtmosphereMode;
  highlightedBatch3D: string | null;
  selectedBatchId: string | null;
  cameraTelemetry: CameraTelemetry;
  sliceMinDeep: number;
  sliceMaxDeep: number;
  onTeleport: (lane: LaneId, deep: number) => void;
}

export default function MiniMap2D({
  pallets,
  activeLevel,
  colorMode,
  atmosphere,
  highlightedBatch3D,
  selectedBatchId,
  cameraTelemetry,
  sliceMinDeep,
  sliceMaxDeep,
  onTeleport,
}: MiniMap2DProps) {
  const isDark = atmosphere === 'DARK_CONTROL';

  // Aggregate per (lane, deep) cell for top-down radar
  const cellMap = useMemo(() => {
    const map = new Map<
      string,
      { count: number; hasQuarantine: boolean; isFocus: boolean; destKey: string }
    >();

    for (const p of pallets) {
      if (isStagingRecord(p)) continue;
      const lvl = Number(p.level);
      if (activeLevel !== 'ALL' && lvl !== activeLevel) continue;
      const lane = String(p.lane).toUpperCase() as LaneId;
      const deep = Number(p.deep);
      if (!ALL_LANES.includes(lane) || deep < 1 || deep > MAX_DEEP) continue;

      const key = `${lane}-${deep}`;
      const existing = map.get(key) || {
        count: 0,
        hasQuarantine: false,
        isFocus: false,
        destKey: '-',
      };
      existing.count += 1;
      if (String(p.status).toLowerCase() === 'quarantine') {
        existing.hasQuarantine = true;
      }
      const bUp = p.batch_id.toUpperCase();
      if (
        (highlightedBatch3D && bUp === highlightedBatch3D.toUpperCase()) ||
        (selectedBatchId && bUp === selectedBatchId.toUpperCase())
      ) {
        existing.isFocus = true;
      }
      if (existing.destKey === '-') {
        existing.destKey = normalizeDestinationKey(p.destination);
      }
      map.set(key, existing);
    }
    return map;
  }, [pallets, activeLevel, highlightedBatch3D, selectedBatchId]);

  // Convert 3D world coords (x in [-8..8.5], z in [-24..30]) to SVG space (138 x 192)
  const worldToSvg = (wx: number, wz: number) => {
    const sx = ((wx + 8.5) / 17.5) * 124 + 7;
    const sy = ((wz + 25) / 56) * 168 + 10;
    return {
      x: Math.max(4, Math.min(134, sx)),
      y: Math.max(4, Math.min(184, sy)),
    };
  };

  const camPt = worldToSvg(cameraTelemetry.x, cameraTelemetry.z);
  const tgtPt = worldToSvg(cameraTelemetry.targetX, cameraTelemetry.targetZ);

  return (
    <div
      className={`pointer-events-auto flex flex-col rounded-xl border p-2 shadow-md ${
        isDark
          ? 'border-[#334155] bg-[#111A24]/92 text-[#E2E8F0]'
          : 'border-[#D1D5DB] bg-[#FDFDFD]/95 text-[#333333]'
      }`}
    >
      <div className="mb-1 flex items-center justify-between gap-2 px-0.5">
        <span className="text-[10px] font-black tracking-wider uppercase">
          Radar 2D
        </span>
        <span
          className={`text-[9px] font-bold ${
            isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
          }`}
        >
          Klik rak
        </span>
      </div>

      <svg
        viewBox="0 0 138 190"
        className={`h-[178px] w-[130px] rounded-lg border ${
          isDark
            ? 'border-[#253244] bg-[#0B1118]'
            : 'border-[#E2E8F0] bg-[#F4F6F8]'
        }`}
        aria-label="Mini-map radar 2D gudang"
      >
        {/* Zona 25C & 30C Backdrop Strips */}
        <rect
          x="14"
          y="16"
          width="42"
          height="140"
          rx="4"
          fill={isDark ? '#0C4A6E' : '#DBEAFE'}
          opacity={isDark ? 0.35 : 0.6}
        />
        <rect
          x="64"
          y="16"
          width="62"
          height="140"
          rx="4"
          fill={isDark ? '#14532D' : '#DCFCE7'}
          opacity={isDark ? 0.35 : 0.6}
        />

        {/* Lane Headers (E, D | C, B, A) */}
        {ALL_LANES.map((lane) => {
          const p = worldToSvg(LANE_X_POS[lane], -24);
          return (
            <text
              key={`mm-lbl-${lane}`}
              x={p.x}
              y="12"
              textAnchor="middle"
              fontSize="7.5"
              fontWeight="800"
              fill={isDark ? '#CBD5E1' : '#334155'}
            >
              {lane}
            </text>
          );
        })}

        {/* 5 Lanes x 28 Deep Interactive Cells */}
        {ALL_LANES.map((lane) => {
          const xCenter = worldToSvg(LANE_X_POS[lane], 0).x;
          return Array.from({ length: MAX_DEEP }, (_, idx) => {
            const deep = MAX_DEEP - idx; // Deep 28 top, Deep 1 bottom
            const cell = cellMap.get(`${lane}-${deep}`);
            const yPos = worldToSvg(0, getDeepZ(deep)).y;
            const outsideSlice = deep < sliceMinDeep || deep > sliceMaxDeep;

            let fill = isDark ? '#1E293B' : '#E2E8F0';
            if (cell) {
              if (cell.isFocus) {
                fill = '#FACC15';
              } else if (colorMode === 'DESTINATION') {
                fill = (DEST_HEX_COLORS[cell.destKey] || DEST_HEX_COLORS['-']).hex;
              } else {
                fill = cell.hasQuarantine ? '#C25722' : '#6E9E31';
              }
            }

            return (
              <rect
                key={`mm-${lane}-${deep}`}
                x={xCenter - 7}
                y={yPos - 2}
                width="14"
                height="4"
                rx="1"
                fill={fill}
                opacity={outsideSlice ? 0.16 : cell ? 0.95 : 0.4}
                className="cursor-pointer transition-opacity hover:opacity-100"
                onClick={() => onTeleport(lane, deep)}
              >
                <title>{`Lane ${lane}, Deep #${deep} (${cell ? `${cell.count} palet` : 'Kosong'})`}</title>
              </rect>
            );
          });
        })}

        {/* Staging Strip at Bottom (Front +Z) */}
        <rect
          x="18"
          y="163"
          width="102"
          height="13"
          rx="3"
          fill={isDark ? '#422006' : '#FEF08A'}
          stroke="#EAB308"
          strokeWidth="1"
        />
        <text
          x="69"
          y="172"
          textAnchor="middle"
          fontSize="6.5"
          fontWeight="800"
          fill={isDark ? '#FDE047' : '#713F12'}
        >
          STAGING / DEPAN (D1)
        </text>

        {/* Camera Sightline + Position Dot */}
        <line
          x1={camPt.x}
          y1={camPt.y}
          x2={tgtPt.x}
          y2={tgtPt.y}
          stroke={isDark ? '#38BDF8' : '#2563EB'}
          strokeWidth="1.4"
          strokeDasharray="2 2"
        />
        <circle
          cx={tgtPt.x}
          cy={tgtPt.y}
          r="2.4"
          fill={isDark ? '#38BDF8' : '#2563EB'}
        />
        <circle
          cx={camPt.x}
          cy={camPt.y}
          r="4"
          fill="#EAB308"
          stroke="#111827"
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
}
