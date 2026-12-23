export type LaneId = 'A' | 'B' | 'C' | 'D' | 'E';
export type QCStatus = 'Release' | 'Quarantine';
export type DestinationType = 'DC1' | 'DC2' | 'DC3' | 'DD' | 'STUFFING' | '-';
export type SuhuZone = 'ALL' | '25' | '30';
export type StatusFilter = 'ALL' | 'RELEASE' | 'QUARANTINE';
export type DestFilter = 'ALL' | 'DC1' | 'DC2' | 'DC3' | 'DD' | 'STUFFING';
export type CameraPreset = 'ISO' | 'FRONT' | 'BACK' | 'TOP' | 'TUNNEL' | 'POV' | 'FOCUS';
export type ColorDisplayMode = 'BASE_AND_LABEL' | 'FULL_STATUS' | 'DESTINATION';
export type AtmosphereMode = 'DAYLIGHT' | 'DARK_CONTROL';

export interface InventoryPallet {
  id?: string | number;
  batch_id: string;
  level: number | string;
  lane: string;
  deep: number;
  status: QCStatus | string;
  destination: DestinationType | string;
  is_hold?: boolean;
  hold_reason?: string | null;
  hold_by?: string | null;
  created_at?: string;
}

export interface PalletDesign {
  design_code: string;
  design_name: string;
  file_name: string;
}

export interface ProductPalletMapping {
  product_code: string;
  product_name?: string;
  design_code: string;
}

export interface StagingGroup3D {
  batch_id: string;
  count: number;
  status: string;
  destination: string;
  samplePallet: InventoryPallet;
}

export interface LaneLevelOccupancy {
  key: string; // e.g. "1-A"
  lane: LaneId;
  level: number;
  count: number;
  pct: number;
  maxDeep: number;
}

export interface CameraTelemetry {
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
}

export const LANES_25: LaneId[] = ['D', 'E'];
export const LANES_30: LaneId[] = ['A', 'B', 'C'];
export const ALL_LANES: LaneId[] = ['E', 'D', 'C', 'B', 'A'];
export const LEVELS = [1, 2, 3, 4, 5];
export const MAX_DEEP = 28;
export const TOTAL_RACK_SLOTS = ALL_LANES.length * LEVELS.length * MAX_DEEP; // 700

// Dimensi slot proporsional terhadap rasio model Blender asli (4.8 x 3.98 x 4.0)
export const DEEP_STEP = 1.56;
export const LEVEL_HEIGHT = 1.82;
export const EXPLODE_LEVEL_GAP = 1.25;
export const RACK_LENGTH = MAX_DEEP * DEEP_STEP + 0.8; // ~44.48
export const RACK_HEIGHT = LEVELS.length * LEVEL_HEIGHT + 0.5; // ~9.6

export const SLOT_TARGET_SIZE = {
  width: 1.82,
  height: 1.52,
  depth: 1.44,
};

// Zona Suhu 25 (Lane E, D) di SEBELAH KIRI, Zona Suhu 30 (Lane C, B, A) di SEBELAH KANAN
export const LANE_X_POS: Record<LaneId, number> = {
  E: -5.3,
  D: -2.85,
  C: 0.75,
  B: 3.2,
  A: 5.65,
};

export function getLevelY(level: number, explodeProgress = 0): number {
  return (level - 1) * (LEVEL_HEIGHT + EXPLODE_LEVEL_GAP * explodeProgress) + 0.92;
}

export function getDeepZ(deep: number): number {
  // Deep 1 = Pintu Depan (+Z), Deep 28 = Pintu Belakang (-Z)
  return (14.5 - deep) * DEEP_STEP;
}

export function isStagingRecord(p: InventoryPallet): boolean {
  const lvl = String(p.level ?? '').toUpperCase().trim();
  const ln = String(p.lane ?? '').toUpperCase().trim();
  return (
    lvl === 'STAGING' ||
    lvl === 'LUAR RAK' ||
    lvl === '0' ||
    lvl === '' ||
    ln === 'STAGING' ||
    ln === 'LUAR RAK' ||
    Number(p.deep) === 0
  );
}

export function extractProductCode5(batchId: string): string {
  const clean = String(batchId || '').trim().toUpperCase();
  if (clean.length >= 6) {
    return clean.substring(1, 6).trim();
  }
  return clean.substring(0, 5).trim();
}

export function normalizeDestinationKey(dest?: string): DestFilter | '-' {
  const d = String(dest || '-').toUpperCase().trim();
  if (d.includes('DC1')) return 'DC1';
  if (d.includes('DC2')) return 'DC2';
  if (d.includes('DC3')) return 'DC3';
  if (d.includes('DD')) return 'DD';
  if (d.includes('STUFFING')) return 'STUFFING';
  return '-';
}

export const DEST_HEX_COLORS: Record<string, { hex: string; badgeBg: string; badgeFg: string }> = {
  DC1: { hex: '#2563EB', badgeBg: '#DBEAFE', badgeFg: '#1E40AF' },
  DC2: { hex: '#D97706', badgeBg: '#FEF3C7', badgeFg: '#92400E' },
  DC3: { hex: '#16A34A', badgeBg: '#DCFCE7', badgeFg: '#166534' },
  DD: { hex: '#7C3AED', badgeBg: '#F3E8FF', badgeFg: '#6B21A8' },
  STUFFING: { hex: '#DB2777', badgeBg: '#FCE7F3', badgeFg: '#9D174D' },
  '-': { hex: '#64748B', badgeBg: '#F3F4F6', badgeFg: '#333333' },
};

export function getOccupancyColorHex(pct: number): string {
  if (pct >= 100) return '#EF4444';
  if (pct >= 75) return '#F59E0B';
  if (pct > 0) return '#6E9E31';
  return '#94A3B8';
}
