'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import {
  ALL_MENU_OPTIONS,
  MENU_BY_ID,
  MENU_GROUP_ORDER,
  getMenuLabel,
  getMenuShortLabel,
  getRoleDisplayLabel,
  normalizeAppRole,
  resolveUserMenus,
  resolveUserPermissions,
  type ActiveViewId,
  type AppRole,
  type TabId,
} from '@/lib/rbac';
import AdminAccessPanel from '@/components/AdminAccessPanel';
import HomeDashboard from '@/components/HomeDashboard';
import {
  APP_THEMES,
  getThemeConfig,
  normalizeAppTheme,
  type AppThemeId,
} from '@/lib/themes';
import {
  InteractiveThemeBuddy,
  ThemeAmbientOverlay,
  ThemedVehicleIcon,
  ThemeHeaderAccent,
  ThemeIcon,
} from '@/components/SeasonalThemeOverlay';
import { SantaHatIcon } from '@/components/ChristmasDecor';
import StagingClearPanel from '@/components/StagingClearPanel';
import DatabaseExportHub from '@/components/DatabaseExportHub';
import DataHub from '@/components/DataHub';
import FleetOrderPanel from '@/components/FleetOrderPanel';
import KeepMobilPanel from '@/components/KeepMobilPanel';
import LiveOperationsBoard, { type LiveEventType } from '@/components/LiveOperationsBoard';
import {
  getPullRequestRoleKind,
  getPullRequestTheme,
  PULL_REQUEST_THEMES,
} from '@/lib/pullRequestStyle';
import MonitorMuatAdmin from '@/components/MonitorMuatAdmin';
import MuatModule, { type PullRequestItem } from '@/components/MuatModule';
import PpicAllocationPanel from '@/components/PpicAllocationPanel';
import PullRequestModal, {
  type PullRequestTargetInfo,
  type SpvDept,
} from '@/components/PullRequestModal';
import SpvReadyShipPanel from '@/components/SpvReadyShipPanel';
import TeamChat, {
  type ChatMessage,
  type SendMessagePayload,
} from '@/components/TeamChat';
import Warehouse3D, {
  type PalletDesign,
  type ProductPalletMapping,
} from '@/components/Warehouse3D';

// ============================================================================
// TYPES & CONSTANTS (Sesuai BLUEPRINT.md & Legacy Index.html)
// ============================================================================

export type LaneId = 'A' | 'B' | 'C' | 'D' | 'E';
export type QCStatus = 'Release' | 'Quarantine';
export type DestinationType = 'DC1' | 'DC2' | 'DC3' | 'DD' | 'STUFFING' | '-';
export type { AppRole, TabId };
export type DoorMode = 'front' | 'back';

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

export interface MasterCode {
  code: string;
  default_qty: number;
  product_name?: string;
}

export interface ReleaseReference {
  batch_id: string;
  status?: string;
  destination?: string;
  product_name?: string;
}

export interface RackLaneSummary {
  key: string;
  level: number;
  lane: LaneId;
  filledCount: number;
  pallets: InventoryPallet[];
  frontBatch: InventoryPallet | null;
  backBatch: InventoryPallet | null;
}

interface ShuffleMoveHistoryItem {
  id: string;
  batchId: string;
  qty: number;
  originKey: string;
  originLabel: string;
  targetKey: string;
  targetLabel: string;
  mode: DoorMode;
  undoMode: DoorMode;
  timeStr: string;
  createdAtMs: number;
  undone: boolean;
  fulfilledPullReqSnapshot?: PullRequestItem | null;
}

const SHUFFLE_HISTORY_TTL_MS = 10 * 60 * 1000;

function formatShortRackLabel(key: string): string {
  if (!key || key === 'staging') return 'STAGING';
  const [lvl, ln] = key.split('-');
  if (lvl && ln) return `${ln.toUpperCase()}-${lvl}`;
  return key.toUpperCase();
}

type RpcMode = 'full' | 'minimal' | 'direct';

const ALL_LANES: LaneId[] = ['E', 'D', 'C', 'B', 'A'];
const LEVELS = [1, 2, 3, 4, 5];
const MAX_DEEP = 28;

function isStagingRecord(p: InventoryPallet): boolean {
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

// Badge destinasi dengan kontras WCAG AA (>= 5.89:1) di atas kartu hijau, oranye, maupun putih
function getDestBadgeClasses(dest?: string): string {
  const d = String(dest || '-').toUpperCase();
  if (d.includes('DC1')) return 'bg-white text-[#1D4ED8] border-[#BFDBFE]';
  if (d.includes('DC2')) return 'bg-[#FEF08A] text-[#854D0E] border-[#FDE047]';
  if (d.includes('DC3')) return 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]';
  if (d.includes('DD')) return 'bg-[#F3E8FF] text-[#6B21A8] border-[#D8B4FE]';
  if (d.includes('STUFFING')) return 'bg-[#FCE7F3] text-[#9D174D] border-[#F9A8D4]';
  return 'bg-[#F3F4F6] text-[#333333] border-[#D1D5DB]';
}

// ============================================================================
// PURE OPTIMISTIC PHYSICS HELPERS (0ms INSTANT LIVE UI STATE)
// ============================================================================

function compactLaneInList(
  list: InventoryPallet[],
  level: number,
  lane: string
): InventoryPallet[] {
  const normLane = lane.toUpperCase();
  const inLane = list
    .filter(
      (p) =>
        !isStagingRecord(p) &&
        Number(p.level) === level &&
        String(p.lane).toUpperCase() === normLane
    )
    .sort((a, b) => Number(a.deep) - Number(b.deep));

  const deepMap = new Map<InventoryPallet, number>();
  inLane.forEach((p, idx) => deepMap.set(p, idx + 1));

  return list.map((p) => {
    const newDeep = deepMap.get(p);
    return newDeep !== undefined ? { ...p, deep: newDeep } : p;
  });
}

function applyOptimisticInbound(
  prev: InventoryPallet[],
  params: {
    batchId: string;
    level: number;
    lane: LaneId;
    qty: number;
    mode: DoorMode;
    status: string;
    destination: string;
  }
): InventoryPallet[] {
  const { batchId, level, lane, qty, mode, status, destination } = params;
  const inLane = prev.filter(
    (p) =>
      !isStagingRecord(p) &&
      Number(p.level) === level &&
      String(p.lane).toUpperCase() === lane
  );

  let nextList = prev;
  let startDeep = 1;

  if (mode === 'front' && inLane.length > 0) {
    nextList = prev.map((p) => {
      if (
        !isStagingRecord(p) &&
        Number(p.level) === level &&
        String(p.lane).toUpperCase() === lane
      ) {
        return { ...p, deep: Number(p.deep) + qty };
      }
      return p;
    });
    startDeep = 1;
  } else {
    const maxDeep =
      inLane.length > 0 ? Math.max(...inLane.map((p) => Number(p.deep))) : 0;
    startDeep = maxDeep + 1;
  }

  const stamp = Date.now();
  const created: InventoryPallet[] = Array.from({ length: qty }, (_, idx) => ({
    id: `opt-${stamp}-${idx}`,
    batch_id: batchId,
    level,
    lane,
    deep: startDeep + idx,
    status,
    destination,
  }));

  return [...nextList, ...created];
}

function applyOptimisticMove(
  prev: InventoryPallet[],
  params: {
    batchId: string;
    originKey: string;
    targetKey: string;
    mode: DoorMode;
  }
): InventoryPallet[] {
  const { batchId, originKey, targetKey, mode } = params;
  const upperBatch = batchId.toUpperCase();
  const moving = prev.filter((p) => p.batch_id.toUpperCase() === upperBatch);
  if (moving.length === 0) return prev;

  const qtyMove = moving.length;
  const movingSet = new Set(moving);

  let updated: InventoryPallet[];

  if (targetKey === 'staging') {
    updated = prev.map((p) =>
      movingSet.has(p) ? { ...p, level: 0, lane: 'STAGING', deep: 0 } : p
    );
  } else {
    const [tLvlStr, tLaneRaw] = targetKey.split('-');
    const tLvl = Number(tLvlStr);
    const tLane = tLaneRaw.toUpperCase();

    const existingTarget = prev.filter(
      (p) =>
        !movingSet.has(p) &&
        !isStagingRecord(p) &&
        Number(p.level) === tLvl &&
        String(p.lane).toUpperCase() === tLane
    );

    let startDeep = 1;
    let shiftedPrev = prev;

    if (mode === 'front' && existingTarget.length > 0) {
      const targetSet = new Set(existingTarget);
      shiftedPrev = prev.map((p) =>
        targetSet.has(p) ? { ...p, deep: Number(p.deep) + qtyMove } : p
      );
      startDeep = 1;
    } else {
      const maxDeep =
        existingTarget.length > 0
          ? Math.max(...existingTarget.map((e) => Number(e.deep)))
          : 0;
      startDeep = maxDeep + 1;
    }

    let moveCounter = 0;
    updated = shiftedPrev.map((p) => {
      if (p.batch_id.toUpperCase() === upperBatch) {
        const assignedDeep = startDeep + moveCounter;
        moveCounter += 1;
        return { ...p, level: tLvl, lane: tLane, deep: assignedDeep };
      }
      return p;
    });
  }

  // Auto-Compact Origin agar rak asal tidak berlubang
  if (originKey !== 'staging' && originKey !== targetKey) {
    const [oLvlStr, oLane] = originKey.split('-');
    updated = compactLaneInList(updated, Number(oLvlStr), oLane);
  }

  return updated;
}

function applyOptimisticUndo(
  prev: InventoryPallet[],
  batchId: string
): InventoryPallet[] {
  const upperBatch = batchId.toUpperCase();
  const removed = prev.filter((p) => p.batch_id.toUpperCase() === upperBatch);
  let remaining = prev.filter((p) => p.batch_id.toUpperCase() !== upperBatch);

  const affectedLanes = new Set<string>();
  removed.forEach((p) => {
    if (!isStagingRecord(p)) {
      affectedLanes.add(`${Number(p.level)}-${String(p.lane).toUpperCase()}`);
    }
  });
  affectedLanes.forEach((key) => {
    const [lvlStr, ln] = key.split('-');
    remaining = compactLaneInList(remaining, Number(lvlStr), ln);
  });

  return remaining;
}

function cleanBatchCode(val: unknown): string {
  return String(val ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim();
}

function normalizePalletRow(row: any): InventoryPallet {
  return {
    id: row.id,
    batch_id: cleanBatchCode(row.batch_id ?? row.batch ?? ''),
    level: row.level ?? 1,
    lane: String(row.lane ?? 'A').trim(),
    deep: Number(row.deep ?? 0),
    status: row.status || 'Quarantine',
    destination: row.destination || '-',
    is_hold: Boolean(row.is_hold),
    hold_reason: row.hold_reason ? String(row.hold_reason) : null,
    hold_by: row.hold_by ? String(row.hold_by) : null,
    created_at: row.created_at,
  };
}

// ============================================================================
// KOMPONEN SWITCH SUHU LEGACY (BULAN-BINTANG 25 <-> MATAHARI-AWAN 30)
// ============================================================================

const LEGACY_STAR_PATH =
  'M 0 10 C 10 10,10 10 ,0 10 C 10 10 , 10 10 , 10 20 C 10 10 , 10 10 , 20 10 C 10 10 , 10 10 , 10 0 C 10 10,10 10 ,0 10 Z';

function SuhuSwitch({
  value,
  onChange,
  showLabelPrefix = false,
  compact = false,
}: {
  value: '25' | '30';
  onChange: (next: '25' | '30') => void;
  showLabelPrefix?: boolean;
  compact?: boolean;
}) {
  const is30 = value === '30';
  return (
    <div
      className="inline-flex shrink-0 items-center select-none"
      style={{ gap: compact ? 4 : 5 }}
      aria-label="Pilih Zona Suhu"
    >
      <button
        type="button"
        onClick={() => onChange('25')}
        className={`cursor-pointer border-0 bg-transparent p-0 font-bold text-[#111827] transition ${
          compact ? 'text-[11px]' : 'text-[11.5px] sm:text-[13px]'
        } ${!is30 ? 'opacity-100' : 'opacity-65 hover:opacity-100'}`}
      >
        {showLabelPrefix ? 'Suhu 25' : '25'}
      </button>

      <label
        className={`legacy-suhu-switch ${
          compact
            ? 'mx-[-16px] scale-[0.58] sm:mx-[-13px] sm:scale-[0.65]'
            : 'mx-[-12px] scale-[0.66] sm:mx-[-11px] sm:scale-[0.7]'
        }`}
        title={`Zona Suhu ${value}°C, klik untuk ganti ke ${is30 ? '25°C' : '30°C'}`}
      >
        <input
          type="checkbox"
          checked={is30}
          onChange={(e) => onChange(e.target.checked ? '30' : '25')}
          aria-label={`Zona Suhu ${value}°C, aktifkan untuk Suhu 30°C`}
        />
        <span className="legacy-suhu-slider" aria-hidden="true">
          <span className="legacy-moons-hole">
            <span className="legacy-moon-hole" />
            <span className="legacy-moon-hole" />
            <span className="legacy-moon-hole" />
          </span>
          <span className="legacy-suhu-black-clouds">
            <span className="legacy-suhu-black-cloud" />
            <span className="legacy-suhu-black-cloud" />
            <span className="legacy-suhu-black-cloud" />
          </span>
          <span className="legacy-suhu-clouds">
            <span className="legacy-suhu-cloud" />
            <span className="legacy-suhu-cloud" />
            <span className="legacy-suhu-cloud" />
            <span className="legacy-suhu-cloud" />
            <span className="legacy-suhu-cloud" />
            <span className="legacy-suhu-cloud" />
            <span className="legacy-suhu-cloud" />
          </span>
          <span className="legacy-suhu-stars">
            {[0, 1, 2, 3, 4].map((idx) => (
              <svg key={idx} className="legacy-suhu-star" viewBox="0 0 20 20">
                <path d={LEGACY_STAR_PATH} />
              </svg>
            ))}
          </span>
        </span>
      </label>

      <button
        type="button"
        onClick={() => onChange('30')}
        className={`cursor-pointer border-0 bg-transparent p-0 font-bold text-[#111827] transition ${
          compact ? 'text-[11px]' : 'text-[11.5px] sm:text-[13px]'
        } ${is30 ? 'opacity-100' : 'opacity-65 hover:opacity-100'}`}
      >
        {showLabelPrefix ? 'Suhu 30' : '30'}
      </button>
    </div>
  );
}

// ============================================================================
// HALAMAN UTAMA RACKRADAR V2 (web-app/src/app/page.tsx)
// ============================================================================

export default function RackRadarPage() {
  // --- AUTH STATE ---
  const [session, setSession] = useState<any>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string>('operator');
  const [userActive, setUserActive] = useState<boolean>(true);
  const [userCustomMenus, setUserCustomMenus] = useState<string[] | null>(null);
  const [userCustomPermissions, setUserCustomPermissions] = useState<string[] | null>(null);
  const [adminRolePreview, setAdminRolePreview] = useState<AppRole | null>(null);
  const [userDisplayName, setUserDisplayName] = useState<string>('');

  const realRole: AppRole = normalizeAppRole(userRole);
  const isPreviewingRole = realRole === 'admin' && adminRolePreview !== null;
  const effectiveRole: AppRole = isPreviewingRole ? adminRolePreview : realRole;

  const allowedTabIds = useMemo<TabId[]>(() => {
    if (isPreviewingRole) {
      return resolveUserMenus(effectiveRole, null);
    }
    return resolveUserMenus(realRole, userCustomMenus);
  }, [isPreviewingRole, effectiveRole, realRole, userCustomMenus]);

  const activePermissions = useMemo(() => {
    if (isPreviewingRole) {
      return resolveUserPermissions(effectiveRole, null, true);
    }
    return resolveUserPermissions(realRole, userCustomPermissions);
  }, [isPreviewingRole, effectiveRole, realRole, userCustomPermissions]);

  const canInbound = activePermissions.has('can_inbound');
  const canShuffle = activePermissions.has('can_shuffle');
  const canClearStaging =
    activePermissions.has('can_clear_staging') ||
    effectiveRole === 'admin' ||
    effectiveRole === 'operator';
  const canCompact = activePermissions.has('can_compact');
  const canRequestPullSpv = activePermissions.has('can_request_pull_spv');
  const canRequestPullMuat = activePermissions.has('can_request_pull_muat');
  const canMuatWrite = activePermissions.has('can_muat_write');
  const canSpvReadyShip = activePermissions.has('can_spv_ready_ship');
  const canPpicAllocate = activePermissions.has('can_ppic_allocate');
  const canFleetPlan =
    activePermissions.has('can_fleet_plan') ||
    effectiveRole === 'admin' ||
    effectiveRole === 'spv_qa_prod';
  // Role guard konsisten: akun SPV / QA / PROD hanya bisa Request Turun (tidak boleh ubah DC / Hold)
  const canEditBatchDc =
    effectiveRole !== 'spv_qa_prod' && (effectiveRole === 'admin' || canShuffle);
  const canHoldBatch = effectiveRole === 'admin';
  const canOpenBatchModal = canRequestPullSpv || canEditBatchDc || canHoldBatch;

  // --- NAVIGATION (ADAPTIVE SIDEBAR + MOBILE BOTTOM BAR) & LIVE SYNC STATUS ---
  const [activeTab, setActiveTab] = useState<ActiveViewId>('HOME');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const guideMenuRef = useRef<HTMLDivElement>(null);
  const [activeTheme, setActiveTheme] = useState<AppThemeId>('default');
  const themeCfg = useMemo(() => getThemeConfig(activeTheme), [activeTheme]);
  const christmasMode = activeTheme === 'christmas';
  const [latestLiveOp, setLatestLiveOp] = useState<{
    id: string;
    event_type: string;
    batch_id: string;
    from_loc: string;
    to_loc: string;
    operator_name: string;
    qty_pallets: number;
    created_at: string;
  } | null>(null);
  const activeTabRef = useRef<ActiveViewId>('HOME');
  activeTabRef.current = activeTab;

  // Muat & sinkronkan Tema Global (10 tema) dari Supabase app_settings (hanya Admin yang boleh ubah)
  useEffect(() => {
    let active = true;
    supabase
      .from('app_settings')
      .select('key, value')
      .in('key', ['app_theme', 'christmas_theme'])
      .then(({ data }) => {
        if (!active || !data) return;
        const appRow = data.find((r: any) => r.key === 'app_theme');
        if (appRow?.value && typeof (appRow.value as any).theme === 'string') {
          setActiveTheme(normalizeAppTheme((appRow.value as any).theme));
          return;
        }
        const xmasRow = data.find((r: any) => r.key === 'christmas_theme');
        if (xmasRow?.value && typeof (xmasRow.value as any).enabled === 'boolean') {
          setActiveTheme((xmasRow.value as any).enabled ? 'christmas' : 'default');
        }
      });

    const settingsChannel = supabase
      .channel('realtime_global_app_settings_v2')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
        },
        (payload: any) => {
          const k = payload?.new?.key;
          const val = payload?.new?.value;
          if (k === 'app_theme' && val && typeof val.theme === 'string') {
            setActiveTheme(normalizeAppTheme(val.theme));
          } else if (k === 'christmas_theme' && val && typeof val.enabled === 'boolean') {
            setActiveTheme((prev) =>
              val.enabled ? 'christmas' : prev === 'christmas' ? 'default' : prev
            );
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(settingsChannel);
    };
  }, []);

  const changeAppTheme = useCallback(
    (nextTheme: AppThemeId) => {
      if (realRole !== 'admin') return;
      const normalized = normalizeAppTheme(nextTheme);
      const prevTheme = activeTheme;
      setActiveTheme(normalized);
      const nowIso = new Date().toISOString();
      supabase
        .from('app_settings')
        .upsert(
          [
            {
              key: 'app_theme',
              value: { theme: normalized },
              updated_by: session?.user?.id || null,
              updated_at: nowIso,
            },
            {
              key: 'christmas_theme',
              value: { enabled: normalized === 'christmas' },
              updated_by: session?.user?.id || null,
              updated_at: nowIso,
            },
          ],
          { onConflict: 'key' }
        )
        .then(({ error }) => {
          if (error) {
            setActiveTheme(prevTheme);
            setToast({
              type: 'error',
              title: 'Gagal Ubah Tema',
              message: error.message || 'Hanya Admin yang dapat mengubah tema global.',
            });
          } else {
            const cfg = getThemeConfig(normalized);
            setToast({
              type: 'ok',
              title: 'Tema Global Aktif',
              message: `Tema ${cfg.label} diterapkan ke semua perangkat.`,
            });
          }
        });
    },
    [realRole, activeTheme, session?.user?.id]
  );

  const [initialLoading, setInitialLoading] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [toast, setToast] = useState<{
    type: 'error' | 'info' | 'ok';
    title: string;
    message: string;
  } | null>(null);

  // --- TEAM CHAT STATE ---
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [chatDraftBatch, setChatDraftBatch] = useState<string | null>(null);

  // --- REQUEST TURUN BATCH (MUAT -> SHUFFLE & EYE, PLUS SPV/QA/PROD FORM) ---
  const [pullRequests, setPullRequests] = useState<Record<string, PullRequestItem>>({});
  const [pullReqDropdown, setPullReqDropdown] = useState<'SHUFFLE' | 'EYE' | null>(null);
  const [spvModalTarget, setSpvModalTarget] = useState<PullRequestTargetInfo | null>(null);
  const pullReqMenuRef = useRef<HTMLDivElement>(null);

  // --- WAREHOUSE DATA STATE ---
  const [pallets, setPallets] = useState<InventoryPallet[]>([]);
  const [masterCodes, setMasterCodes] = useState<MasterCode[]>([]);
  const [releaseRefs, setReleaseRefs] = useState<ReleaseReference[]>([]);
  const [palletDesigns, setPalletDesigns] = useState<PalletDesign[]>([]);
  const [productMappings, setProductMappings] = useState<ProductPalletMapping[]>([]);

  // --- ALOKASI HARIAN PPIC (CARRY-OVER: IB & BATCH) & FILTER MOBIL DC + EDIT DC BEBAS ---
  const [ppicAllocationByDcProd, setPpicAllocationByDcProd] = useState<
    Record<string, Record<string, { batches: number; ib: number }>>
  >({});
  const [truckDcFilter, setTruckDcFilter] = useState<
    'ALL' | 'DC1' | 'DC2' | 'DC3' | 'DD' | 'STUFFING'
  >('ALL');
  const [dcFilterMenuOpen, setDcFilterMenuOpen] = useState<'SHUFFLE' | 'EYE' | null>(null);
  const dcFilterMenuRef = useRef<HTMLDivElement>(null);
  const shuffleLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shuffleLongPressFiredRef = useRef<boolean>(false);
  const shuffleTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  // --- LIVE ENGINE REFS (Serial Mutation Queue + Adaptive RPC Variant Cache) ---
  const palletsRef = useRef<InventoryPallet[]>([]);
  palletsRef.current = pallets;

  const mutationQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingMutationsRef = useRef<number>(0);
  const reconcileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rpcModeCacheRef = useRef<{
    inbound: RpcMode | null;
    move: RpcMode | null;
    compact: RpcMode | null;
  }>({ inbound: null, move: null, compact: null });

  // --- TAB 1: INBOUND STATE ---
  const [inboundMode, setInboundMode] = useState<DoorMode>('back');
  const [inboundBatch, setInboundBatch] = useState('');
  const [inboundQty, setInboundQty] = useState<number>(1);
  const [inboundLevel, setInboundLevel] = useState<number>(1);
  const [inboundLane, setInboundLane] = useState<LaneId>('A');
  const [inboundSuggestionsOpen, setInboundSuggestionsOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const inboundAutocompleteRef = useRef<HTMLDivElement>(null);

  // --- TAB 2: SHUFFLE STATE ---
  const [shuffleMode, setShuffleMode] = useState<DoorMode>('front');
  const [shuffleSuhu, setShuffleSuhu] = useState<'25' | '30'>('30');
  const [selectedShuffleOrigin, setSelectedShuffleOrigin] = useState<{
    key: string;
    batch_id: string;
  } | null>(null);
  const [stageIdx, setStageIdx] = useState(0);
  const [shuffleMoveHistory, setShuffleMoveHistory] = useState<ShuffleMoveHistoryItem[]>([]);
  const [shuffleHistoryOpen, setShuffleHistoryOpen] = useState(false);
  const [lastMoveBanner, setLastMoveBanner] = useState<ShuffleMoveHistoryItem | null>(null);
  const [recentlyMovedKey, setRecentlyMovedKey] = useState<string | null>(null);
  const shuffleHistoryMenuRef = useRef<HTMLDivElement>(null);
  const lastMoveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recentHighlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (lastMoveTimerRef.current) clearTimeout(lastMoveTimerRef.current);
      if (recentHighlightTimerRef.current) clearTimeout(recentHighlightTimerRef.current);
      if (shuffleLongPressTimerRef.current) clearTimeout(shuffleLongPressTimerRef.current);
    };
  }, []);

  // Bersihkan item riwayat SHUFFLE otomatis setelah 10 menit
  useEffect(() => {
    if (shuffleMoveHistory.length === 0) return;
    const interval = setInterval(() => {
      const cutoff = Date.now() - SHUFFLE_HISTORY_TTL_MS;
      setShuffleMoveHistory((prev) => {
        const next = prev.filter((item) => item.createdAtMs > cutoff);
        return next.length === prev.length ? prev : next;
      });
    }, 15000);
    return () => clearInterval(interval);
  }, [shuffleMoveHistory.length]);

  // --- TAB 3: EYE (2D DEEP-LANE) STATE ---
  const [eyeSuhu, setEyeSuhu] = useState<'25' | '30'>('30');
  const [eyeLevel, setEyeLevel] = useState<number>(1);
  const [eyeSearchQuery, setEyeSearchQuery] = useState('');
  const [eyeSearchOpen, setEyeSearchOpen] = useState(false);
  const [eyeSearchExpanded, setEyeSearchExpanded] = useState(false);
  const [highlightedEyeSlots, setHighlightedEyeSlots] = useState<Set<string>>(new Set());
  const eyeSearchContainerRef = useRef<HTMLDivElement>(null);
  const eyeSearchInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback(
    (title: string, message: string, type: 'error' | 'info' | 'ok' = 'error') => {
      setToast({ type, title, message });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Tutup dropdown autocomplete saat klik di luar atau tekan Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        inboundAutocompleteRef.current &&
        !inboundAutocompleteRef.current.contains(e.target as Node)
      ) {
        setInboundSuggestionsOpen(false);
      }
      if (
        eyeSearchContainerRef.current &&
        !eyeSearchContainerRef.current.contains(e.target as Node)
      ) {
        setEyeSearchOpen(false);
        setEyeSearchExpanded(false);
      }
      if (
        pullReqMenuRef.current &&
        !pullReqMenuRef.current.contains(e.target as Node)
      ) {
        setPullReqDropdown(null);
      }
      if (
        shuffleHistoryMenuRef.current &&
        !shuffleHistoryMenuRef.current.contains(e.target as Node)
      ) {
        setShuffleHistoryOpen(false);
      }
      if (
        dcFilterMenuRef.current &&
        !dcFilterMenuRef.current.contains(e.target as Node)
      ) {
        setDcFilterMenuOpen(null);
      }
      if (
        guideMenuRef.current &&
        !guideMenuRef.current.contains(e.target as Node)
      ) {
        setGuideOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInboundSuggestionsOpen(false);
        setEyeSearchOpen(false);
        setEyeSearchExpanded(false);
        setPullReqDropdown(null);
        setShuffleHistoryOpen(false);
        setDcFilterMenuOpen(null);
        setGuideOpen(false);
        setSidebarOpen(false);
        setSelectedShuffleOrigin(null);
        setToast(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, []);

  // ============================================================================
  // SUPABASE AUTH & SPLIT DATA FETCHING (RINGAN & NON-BLOCKING)
  // ============================================================================

  useEffect(() => {
    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) {
          setSession(data.session);
          setAuthChecking(false);
        }
      })
      .catch(() => {
        if (mounted) setAuthChecking(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (mounted) {
        setSession(newSession);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // 1. Fetch khusus inventory_pallets (ringan, tanpa ikut men-download tabel referensi)
  const fetchInventoryOnly = useCallback(
    async (silent = true) => {
      if (!silent) setInitialLoading(true);
      try {
        const { data: invData, error: invError } = await supabase
          .from('inventory_pallets')
          .select('id, batch_id, level, lane, deep, status, destination, is_hold, hold_reason, hold_by, created_at')
          .order('deep', { ascending: true });

        if (invError) throw invError;
        if (invData) {
          const normalized = invData
            .map(normalizePalletRow)
            .filter((r) => r.batch_id !== '');
          setPallets(normalized);
        }
      } catch (err: any) {
        if (!silent) {
          showToast('Gagal Memuat Stok', err?.message || 'Periksa koneksi internet.');
        }
      } finally {
        if (!silent) setInitialLoading(false);
      }
    },
    [showToast]
  );

  // 2. Fetch tabel referensi & model 3D (dipanggil sekali saat login & setelah DataHub import)
  const fetchReferenceData = useCallback(async () => {
    try {
      const [
        { data: mcData },
        { data: sugData },
        { data: designsData },
        { data: mappingsData },
      ] = await Promise.all([
        supabase
          .from('master_codes')
          .select('unique_code, default_pallet_qty, product_name')
          .limit(1000),
        supabase
          .from('release_suggestions')
          .select('batch_id, default_status, default_destination, product_name')
          .limit(2000),
        supabase.from('pallet_designs').select('*').order('design_code'),
        supabase.from('product_pallet_mappings').select('*').order('product_code'),
      ]);

      if (mcData) {
        setMasterCodes(
          mcData.map((r: any) => ({
            code: String(r.unique_code ?? r.code ?? r.kode ?? '').trim(),
            default_qty: Number(
              r.default_pallet_qty ?? r.default_qty ?? r.qty_pallet ?? r.qty ?? 1
            ),
            product_name: String(r.product_name || '').trim(),
          }))
        );
      }

      if (sugData && sugData.length > 0) {
        setReleaseRefs(
          sugData.map((r: any) => ({
            batch_id: cleanBatchCode(r.batch_id ?? r.no_batch ?? r.batch ?? ''),
            status: r.default_status ?? r.status ?? 'Quarantine',
            destination: r.default_destination ?? r.destination ?? '-',
            product_name: String(r.product_name || '').trim(),
          }))
        );
      }

      if (designsData) {
        setPalletDesigns(
          designsData.map((d: any) => ({
            design_code: String(d.design_code || '').trim(),
            design_name: String(d.design_name || d.design_code || '').trim(),
            file_name: String(d.file_name || '').trim(),
          }))
        );
      }

      if (mappingsData) {
        setProductMappings(
          mappingsData.map((m: any) => ({
            product_code: String(m.product_code || '').trim().toUpperCase(),
            product_name: String(m.product_name || '').trim(),
            design_code: String(m.design_code || '').trim(),
          }))
        );
      }
    } catch {
      // Referensi opsional; jangan ganggu operasi utama
    }
  }, []);

  const refreshAllData = useCallback(async () => {
    await Promise.all([fetchInventoryOnly(true), fetchReferenceData()]);
  }, [fetchInventoryOnly, fetchReferenceData]);

  // Debounced silent reconcile agar Realtime WebSocket tidak memicu badai fetch
  const scheduleSilentReconcile = useCallback(
    (delayMs = 300) => {
      if (reconcileTimerRef.current) {
        clearTimeout(reconcileTimerRef.current);
      }
      reconcileTimerRef.current = setTimeout(() => {
        if (pendingMutationsRef.current === 0) {
          fetchInventoryOnly(true);
        }
      }, delayMs);
    },
    [fetchInventoryOnly]
  );

  // Fetch pesan chat tim terbaru (multi-room: grup, DM, catatan pribadi, lampiran, reply)
  const fetchChatMessages = useCallback(async () => {
    setChatLoading(true);
    try {
      const { data, error } = await supabase
        .from('warehouse_messages')
        .select(
          'id, room_id, user_id, sender_name, sender_role, message, batch_ref, reply_to_id, reply_to_sender, reply_to_preview, attachment_url, attachment_name, attachment_type, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(300);

      if (!error && data) {
        setChatMessages((data as ChatMessage[]).reverse());
      }
    } catch {
      // Abaikan jika tabel belum tersedia
    } finally {
      setChatLoading(false);
    }
  }, []);

  // Fetch daftar request turun batch aktif (status = PENDING)
  const fetchPullRequests = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('pallet_pull_requests')
        .select(
          'id, batch_id, product_code, destination, requested_by, requester_name, requester_dept, request_source_role, reason_category, reason_detail, rack_location, status, created_at'
        )
        .eq('status', 'PENDING')
        .order('created_at', { ascending: false });

      if (!error && data) {
        const next: Record<string, PullRequestItem> = {};
        (data as PullRequestItem[]).forEach((row) => {
          const key = String(row.batch_id || '').trim().toUpperCase();
          if (key) next[key] = row;
        });
        setPullRequests(next);
      }
    } catch {
      // Abaikan jika tabel belum siap
    }
  }, []);

  // Fetch saldo alokasi harian PPIC (akumulasi carry-over IB & batch) untuk highlight DC di SHUFFLE & EYE
  const fetchPpicAllocations = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('ppic_allocation_ledger')
        .select('destination, product_code, delta_batches, delta_ib')
        .limit(3000);
      if (error || !data) return;

      const rawMap: Record<string, Record<string, { batches: number; ib: number }>> = {};
      (data as any[]).forEach((row) => {
        const dc = cleanBatchCode(row.destination).toUpperCase();
        const code = cleanBatchCode(row.product_code).toUpperCase();
        if (!dc || !code) return;
        if (!rawMap[dc]) rawMap[dc] = {};
        if (!rawMap[dc][code]) rawMap[dc][code] = { batches: 0, ib: 0 };
        rawMap[dc][code].batches += Number(row.delta_batches || 0);
        rawMap[dc][code].ib += Number(row.delta_ib || 0);
      });

      const cleanMap: Record<string, Record<string, { batches: number; ib: number }>> = {};
      Object.entries(rawMap).forEach(([dc, prods]) => {
        Object.entries(prods).forEach(([code, val]) => {
          if (val.batches > 0 || val.ib > 0) {
            if (!cleanMap[dc]) cleanMap[dc] = {};
            cleanMap[dc][code] = {
              batches: Math.max(0, val.batches),
              ib: Math.max(0, val.ib),
            };
          }
        });
      });
      setPpicAllocationByDcProd(cleanMap);
    } catch {
      // Opsional
    }
  }, []);

  // Fetch profil, role, & hak akses granular dari tabel user_profiles (plus live update)
  const loadUserProfile = useCallback(async () => {
    if (!session?.user?.id) return;
    const fallbackName =
      String(session.user.email || 'USER').split('@')[0] || 'USER';
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('role, full_name, is_active, allowed_menus, allowed_permissions')
        .eq('id', session.user.id)
        .maybeSingle();

      if (!error && data) {
        setUserRole(String(data.role || 'operator').toLowerCase());
        setUserDisplayName(String(data.full_name || '').trim() || fallbackName);
        setUserActive(data.is_active !== false);
        setUserCustomMenus(Array.isArray(data.allowed_menus) ? data.allowed_menus : null);
        setUserCustomPermissions(
          Array.isArray(data.allowed_permissions) ? data.allowed_permissions : null
        );
      } else {
        setUserRole(
          String(session.user.user_metadata?.role || 'operator').toLowerCase()
        );
        setUserDisplayName(fallbackName);
        setUserActive(true);
        setUserCustomMenus(null);
        setUserCustomPermissions(null);
      }
    } catch {
      setUserRole('operator');
      setUserDisplayName(fallbackName);
      setUserActive(true);
      setUserCustomMenus(null);
      setUserCustomPermissions(null);
    }
  }, [session]);

  useEffect(() => {
    loadUserProfile();
  }, [loadUserProfile]);

  // Reset unread counter saat membuka tab CHAT & pastikan stok segar saat pindah ke 3D/EYE/SHUFFLE/MUAT
  useEffect(() => {
    if (activeTab === 'CHAT') {
      setUnreadChatCount(0);
    }
    if (
      session &&
      pendingMutationsRef.current === 0 &&
      (activeTab === '3D' || activeTab === 'EYE' || activeTab === 'SHUFFLE' || activeTab === 'MUAT')
    ) {
      fetchInventoryOnly(true);
    }
  }, [activeTab, session, fetchInventoryOnly]);

  // Auto-sync stok saat layar kembali fokus atau polling ringan saat berada di 3D
  useEffect(() => {
    if (!session) return;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && pendingMutationsRef.current === 0) {
        fetchInventoryOnly(true);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const intervalMs = activeTab === '3D' ? 6000 : realtimeConnected ? 0 : 12000;
    const timer =
      intervalMs > 0
        ? setInterval(() => {
            if (document.visibilityState === 'visible' && pendingMutationsRef.current === 0) {
              fetchInventoryOnly(true);
            }
          }, intervalMs)
        : null;

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (timer) clearInterval(timer);
    };
  }, [session, activeTab, realtimeConnected, fetchInventoryOnly]);

  // Pastikan tab aktif selalu sesuai hak akses 4 jenis akun (admin, operator, spv_qa_prod, ppic)
  useEffect(() => {
    if (activeTab !== 'HOME' && !allowedTabIds.includes(activeTab)) {
      setActiveTab('HOME');
    }
    setGuideOpen(false);
  }, [allowedTabIds, activeTab]);

  // Initial Load + Incremental Live Realtime WebSocket Patching (Inventory + Chat)
  useEffect(() => {
    if (!session) return;

    fetchInventoryOnly(false);
    fetchReferenceData();
    fetchChatMessages();
    fetchPullRequests();
    fetchPpicAllocations();

    const channel = supabase
      .channel('realtime_inventory_and_chat_v3')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'inventory_pallets' },
        (payload: any) => {
          // Saat mutasi lokal masih berjalan, tunda patch agar tidak bentrok dengan state optimistik
          if (pendingMutationsRef.current > 0) return;

          if (payload.eventType === 'INSERT' && payload.new) {
            const row = normalizePalletRow(payload.new);
            if (!row.batch_id) return;
            setPallets((prev) => {
              if (row.id !== undefined && prev.some((p) => p.id === row.id)) {
                return prev;
              }
              return [...prev, row];
            });
          } else if (payload.eventType === 'UPDATE' && payload.new) {
            const row = normalizePalletRow(payload.new);
            setPallets((prev) =>
              prev.map((p) => (p.id === row.id ? row : p))
            );
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const deletedId = payload.old.id;
            if (deletedId !== undefined) {
              setPallets((prev) => prev.filter((p) => p.id !== deletedId));
            }
          }
          scheduleSilentReconcile(600);
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'warehouse_messages' },
        (payload: any) => {
          const incoming = payload.new as ChatMessage | undefined;
          if (!incoming?.id) return;
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            // Ganti pesan optimistik jika datang dari pengirim sendiri
            const incomingRoom = incoming.room_id || 'global_gudang';
            const optIdx = prev.findIndex(
              (m) =>
                m.pending &&
                (m.room_id || 'global_gudang') === incomingRoom &&
                m.user_id === incoming.user_id &&
                m.message === incoming.message &&
                (m.attachment_url || null) === (incoming.attachment_url || null)
            );
            if (optIdx !== -1) {
              const next = [...prev];
              next[optIdx] = incoming;
              return next;
            }
            return [...prev, incoming];
          });
          if (
            incoming.user_id !== session.user.id &&
            activeTabRef.current !== 'CHAT'
          ) {
            setUnreadChatCount((c) => c + 1);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'warehouse_messages' },
        (payload: any) => {
          const deletedId = payload.old?.id;
          if (!deletedId) return;
          setChatMessages((prev) => prev.filter((m) => m.id !== deletedId));
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pallet_designs' },
        () => fetchReferenceData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'product_pallet_mappings' },
        () => fetchReferenceData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pallet_pull_requests' },
        (payload: any) => {
          if (payload.eventType === 'DELETE' && payload.old?.batch_id) {
            const key = String(payload.old.batch_id).trim().toUpperCase();
            setPullRequests((prev) => {
              if (!prev[key]) return prev;
              const next = { ...prev };
              delete next[key];
              return next;
            });
          } else if (payload.new?.batch_id) {
            const row = payload.new as PullRequestItem;
            const key = String(row.batch_id).trim().toUpperCase();
            if (String(row.status).toUpperCase() === 'PENDING') {
              setPullRequests((prev) => ({ ...prev, [key]: row }));
            } else {
              setPullRequests((prev) => {
                if (!prev[key]) return prev;
                const next = { ...prev };
                delete next[key];
                return next;
              });
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ppic_allocation_ledger' },
        () => fetchPpicAllocations()
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'live_operations_feed',
        },
        (payload: any) => {
          const op = payload?.new;
          if (op?.id) {
            setLatestLiveOp({
              id: String(op.id),
              event_type: String(op.event_type || 'MOVE'),
              batch_id: cleanBatchCode(op.batch_id || ''),
              from_loc: String(op.from_loc || '-'),
              to_loc: String(op.to_loc || '-'),
              operator_name: String(op.operator_name || 'Operator'),
              qty_pallets: Number(op.qty_pallets || 1),
              created_at: String(op.created_at || new Date().toISOString()),
            });
          }
          if (pendingMutationsRef.current === 0) {
            scheduleSilentReconcile(200);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'user_profiles',
          filter: `id=eq.${session.user.id}`,
        },
        () => loadUserProfile()
      )
      .subscribe((status) => {
        setRealtimeConnected(status === 'SUBSCRIBED');
      });

    return () => {
      if (reconcileTimerRef.current) clearTimeout(reconcileTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [
    session,
    fetchInventoryOnly,
    fetchReferenceData,
    fetchChatMessages,
    fetchPullRequests,
    fetchPpicAllocations,
    scheduleSilentReconcile,
    loadUserProfile,
  ]);

  // Helper antrean mutasi serial non-blocking agar klik cepat operator selalu konsisten
  const enqueueMutation = useCallback(
    (task: () => Promise<void>, onRollbackError: (msg: string) => void) => {
      pendingMutationsRef.current += 1;
      setPendingSyncCount(pendingMutationsRef.current);

      mutationQueueRef.current = mutationQueueRef.current
        .then(async () => {
          try {
            await task();
          } catch (err: any) {
            onRollbackError(err?.message || 'Gagal sinkronisasi ke server.');
            await fetchInventoryOnly(true);
          }
        })
        .finally(() => {
          pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
          setPendingSyncCount(pendingMutationsRef.current);
          if (pendingMutationsRef.current === 0) {
            scheduleSilentReconcile(250);
          }
        });
    },
    [fetchInventoryOnly, scheduleSilentReconcile]
  );

  // ============================================================================
  // COMPUTED DATA STRUCTURES (RACK MAP, STAGING LIST, DUPLICATE CHECK, 3D NAMES)
  // ============================================================================

  const { rackMap, stagingGroups, allActiveBatches } = useMemo(() => {
    const map: Record<string, RackLaneSummary> = {};
    for (const lvl of LEVELS) {
      for (const ln of ALL_LANES) {
        const key = `${lvl}-${ln}`;
        map[key] = {
          key,
          level: lvl,
          lane: ln,
          filledCount: 0,
          pallets: [],
          frontBatch: null,
          backBatch: null,
        };
      }
    }

    const stagingByBatch: Record<
      string,
      { batch_id: string; count: number; status: string; destination: string }
    > = {};
    const batchLocations: Record<string, string> = {};

    for (const p of pallets) {
      if (!p.batch_id) continue;
      if (isStagingRecord(p)) {
        if (!stagingByBatch[p.batch_id]) {
          stagingByBatch[p.batch_id] = {
            batch_id: p.batch_id,
            count: 0,
            status: p.status || 'Release',
            destination: p.destination || '-',
          };
        }
        stagingByBatch[p.batch_id].count += 1;
        batchLocations[p.batch_id.toUpperCase()] = 'STAGING';
      } else {
        const lvl = Number(p.level);
        const ln = String(p.lane).toUpperCase() as LaneId;
        const key = `${lvl}-${ln}`;
        if (map[key]) {
          map[key].pallets.push(p);
          map[key].filledCount += 1;
          batchLocations[p.batch_id.toUpperCase()] = `Rak ${ln}-${lvl}`;
        }
      }
    }

    for (const key of Object.keys(map)) {
      const item = map[key];
      item.pallets.sort((a, b) => Number(a.deep) - Number(b.deep));
      if (item.pallets.length > 0) {
        item.frontBatch = item.pallets[0];
        item.backBatch = item.pallets[item.pallets.length - 1];
      }
    }

    return {
      rackMap: map,
      stagingGroups: Object.values(stagingByBatch),
      allActiveBatches: batchLocations,
    };
  }, [pallets]);

  const releaseProductNamesMap = useMemo(() => {
    const map: Record<string, string> = {};
    releaseRefs.forEach((r) => {
      if (r.batch_id && r.product_name) {
        map[r.batch_id.toUpperCase()] = r.product_name;
      }
    });
    return map;
  }, [releaseRefs]);

  const masterCodeNamesMap = useMemo(() => {
    const map: Record<string, string> = {};
    masterCodes.forEach((m) => {
      if (m.code && m.product_name) {
        map[m.code.toUpperCase()] = m.product_name;
      }
    });
    return map;
  }, [masterCodes]);

  // ============================================================================
  // HANDLERS: AUTHENTICATION
  // ============================================================================

  const [demoLoadingEmail, setDemoLoadingEmail] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!email.trim() || !password.trim()) {
      setAuthError('Email dan Password wajib diisi.');
      return;
    }

    setAuthLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: password.trim(),
      });
      if (error) throw error;
    } catch (err: any) {
      setAuthError(err?.message || 'Email atau Password tidak sesuai.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleDemoQuickLogin = async (demoEmail: string) => {
    setAuthError(null);
    setEmail(demoEmail);
    setPassword('123456');
    setDemoLoadingEmail(demoEmail);
    setAuthLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: demoEmail,
        password: '123456',
      });
      if (error) throw error;
    } catch (err: any) {
      setAuthError(err?.message || 'Gagal masuk akun demo. Pastikan akun sudah dibuat di Supabase.');
    } finally {
      setDemoLoadingEmail(null);
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setSession(null);
  };

  const handleCancelPullRequest = useCallback(
    (batchId: string) => {
      const key = batchId.trim().toUpperCase();
      if (!key) return;
      const snapshot = pullRequests[key];
      if (!snapshot) return;

      setPullRequests((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      showToast(
        'Request Dibatalkan',
        `Permintaan turun batch ${key} dibatalkan.`,
        'info'
      );

      supabase
        .from('pallet_pull_requests')
        .update({ status: 'CANCELLED' })
        .eq('batch_id', key)
        .eq('status', 'PENDING')
        .then(({ error }) => {
          if (error) {
            setPullRequests((prev) => ({ ...prev, [key]: snapshot }));
            showToast('Gagal Batal Request', error.message);
          }
        });
    },
    [pullRequests, showToast]
  );

  const handleTogglePullRequest = useCallback(
    (params: {
      batch_id: string;
      product_code: string;
      destination: string;
      rack_location: string;
    }) => {
      const key = params.batch_id.trim().toUpperCase();
      if (!key) return;
      if (pullRequests[key]) {
        handleCancelPullRequest(key);
        return;
      }

      const reqBy =
        userDisplayName || session?.user?.email?.split('@')[0] || 'Operator';
      const optimistic: PullRequestItem = {
        batch_id: key,
        product_code: params.product_code,
        destination: params.destination,
        requested_by: reqBy,
        requester_name: reqBy,
        requester_dept: 'MUAT',
        request_source_role: 'operator',
        reason_category: 'Muat Pengiriman',
        reason_detail: `Persiapan muat tujuan ${params.destination}`,
        rack_location: params.rack_location,
        status: 'PENDING',
        created_at: new Date().toISOString(),
      };
      setPullRequests((prev) => ({ ...prev, [key]: optimistic }));
      showToast(
        'Request Turun Terkirim',
        `Batch ${key} ditandai bintang ungu (Operator) di Pindah Rak & Peta 2D untuk ${params.destination}.`,
        'ok'
      );
      supabase
        .from('pallet_pull_requests')
        .insert({
          batch_id: key,
          product_code: params.product_code,
          destination: params.destination,
          requested_by: reqBy,
          requested_by_id: session?.user?.id || null,
          requester_name: reqBy,
          requester_dept: 'MUAT',
          request_source_role: 'operator',
          reason_category: 'Muat Pengiriman',
          reason_detail: `Persiapan muat tujuan ${params.destination}`,
          rack_location: params.rack_location,
          status: 'PENDING',
        })
        .then(({ error }) => {
          if (error) {
            setPullRequests((prev) => {
              const next = { ...prev };
              delete next[key];
              return next;
            });
            showToast('Gagal Request Turun', error.message);
          }
        });
    },
    [pullRequests, handleCancelPullRequest, userDisplayName, session, showToast]
  );

  const handleSubmitSpvPullRequest = useCallback(
    (payload: {
      batch_id: string;
      product_code: string;
      rack_location: string;
      destination: string;
      requester_name: string;
      requester_dept: SpvDept;
      request_source_role: 'admin' | 'spv_qa_prod';
      reason_category: string;
      reason_detail: string;
    }) => {
      const key = payload.batch_id.trim().toUpperCase();
      if (!key) return;
      const isAdminReq =
        payload.request_source_role === 'admin' || payload.requester_dept === 'ADMIN';
      const sourceRole = isAdminReq ? 'admin' : 'spv_qa_prod';
      const accountName =
        userDisplayName || session?.user?.email?.split('@')[0] || (isAdminReq ? 'Admin' : 'SPV');

      const optimistic: PullRequestItem = {
        batch_id: key,
        product_code: payload.product_code,
        destination: payload.destination || '-',
        requested_by: accountName,
        requester_name: payload.requester_name,
        requester_dept: payload.requester_dept,
        request_source_role: sourceRole,
        reason_category: payload.reason_category,
        reason_detail: payload.reason_detail || null,
        rack_location: payload.rack_location,
        status: 'PENDING',
        created_at: new Date().toISOString(),
      };

      setPullRequests((prev) => ({ ...prev, [key]: optimistic }));
      showToast(
        isAdminReq ? 'Request Admin Terkirim' : 'Request SPV/QA/PROD Terkirim',
        `Batch ${key} ditandai bintang ${isAdminReq ? 'emas' : 'biru'} atas nama ${payload.requester_name} (${payload.requester_dept}).`,
        'ok'
      );

      supabase
        .from('pallet_pull_requests')
        .insert({
          batch_id: key,
          product_code: payload.product_code,
          destination: payload.destination || '-',
          requested_by: accountName,
          requested_by_id: session?.user?.id || null,
          requester_name: payload.requester_name,
          requester_dept: payload.requester_dept,
          request_source_role: sourceRole,
          reason_category: payload.reason_category,
          reason_detail: payload.reason_detail || null,
          rack_location: payload.rack_location,
          status: 'PENDING',
        })
        .then(({ error }) => {
          if (error) {
            setPullRequests((prev) => {
              const next = { ...prev };
              delete next[key];
              return next;
            });
            showToast('Gagal Simpan Request', error.message);
          }
        });
    },
    [userDisplayName, session, showToast]
  );

  const pendingPullRequestList = useMemo(
    () => Object.values(pullRequests),
    [pullRequests]
  );

  const { pendingAdminReqCount, pendingSpvReqCount, pendingOpReqCount } = useMemo(() => {
    let adm = 0;
    let spv = 0;
    let op = 0;
    for (const r of pendingPullRequestList) {
      const kind = getPullRequestRoleKind(r);
      if (kind === 'admin') adm += 1;
      else if (kind === 'spv_qa_prod') spv += 1;
      else op += 1;
    }
    return { pendingAdminReqCount: adm, pendingSpvReqCount: spv, pendingOpReqCount: op };
  }, [pendingPullRequestList]);

  // ============================================================================
  // HANDLERS: 0ms OPTIMISTIC LIVE OPERATIONS (INBOUND, UNDO, MOVE, COMPACT)
  // ============================================================================

  // Hitung total batch Release aktif (tidak di-HOLD) per kode produk 5 huruf untuk info kuota "Minta 2/3"
  const releaseBatchCountByProduct = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    pallets.forEach((p) => {
      if (p.is_hold) return;
      if (String(p.status || '').trim().toLowerCase() !== 'release') return;
      const b = cleanBatchCode(p.batch_id).toUpperCase();
      if (!b) return;
      const code = b.length >= 6 ? b.substring(1, 6) : b.slice(0, 5);
      if (!sets.has(code)) sets.set(code, new Set());
      sets.get(code)!.add(b);
    });
    const out: Record<string, number> = {};
    sets.forEach((s, k) => {
      out[k] = s.size;
    });
    return out;
  }, [pallets]);

  // Hold / Lepas Hold barang di rak (khusus Admin, 0ms Optimistik + RPC SECURITY DEFINER)
  const handleToggleBatchHold = useCallback(
    (batchId: string, nextHold: boolean, reasonText?: string) => {
      if (effectiveRole !== 'admin' || realRole !== 'admin') {
        showToast('Akses Dibatasi', 'Hanya akun Admin yang bisa Hold / Lepas Hold barang.');
        return;
      }
      const cleanB = cleanBatchCode(batchId).toUpperCase();
      if (!cleanB) return;
      const cleanReason = nextHold ? String(reasonText || '').trim() || null : null;
      const actor = userDisplayName || session?.user?.email || 'Admin';

      setSpvModalTarget(null);
      setPallets((prev) =>
        prev.map((p) =>
          cleanBatchCode(p.batch_id).toUpperCase() === cleanB
            ? {
                ...p,
                is_hold: nextHold,
                hold_reason: cleanReason,
                hold_by: nextHold ? actor : null,
              }
            : p
        )
      );

      showToast(
        nextHold ? 'Batch Di-HOLD' : 'Hold Dilepas',
        nextHold
          ? `${cleanB} ditahan oleh Admin (tidak masuk rekomendasi DC).`
          : `${cleanB} kembali aktif dan bisa masuk rekomendasi DC.`,
        'ok'
      );

      enqueueMutation(
        async () => {
          const { error } = await supabase.rpc('rpc_set_batch_hold', {
            p_batch_id: cleanB,
            p_is_hold: nextHold,
            p_reason: cleanReason,
            p_user_name: actor,
          });
          if (error) throw error;
        },
        (errMsg) => showToast('Gagal Ubah Status Hold', errMsg)
      );
    },
    [effectiveRole, enqueueMutation, realRole, session?.user?.email, showToast, userDisplayName]
  );

  // Edit bebas tag DC suatu batch langsung dari SHUFFLE / EYE (0ms Optimistik + RPC)
  const handleSaveBatchDestination = useCallback(
    (batchId: string, nextDest: DestinationType) => {
      if (!canEditBatchDc) {
        showToast('Akses Dibatasi', 'Akun Anda tidak memiliki izin mengubah tujuan DC.');
        return;
      }
      const cleanB = cleanBatchCode(batchId).toUpperCase();
      if (!cleanB) return;

      setSpvModalTarget(null);
      setPallets((prev) =>
        prev.map((p) =>
          cleanBatchCode(p.batch_id).toUpperCase() === cleanB
            ? { ...p, destination: nextDest }
            : p
        )
      );
      setReleaseRefs((prev) =>
        prev.map((r) =>
          cleanBatchCode(r.batch_id).toUpperCase() === cleanB
            ? { ...r, destination: nextDest }
            : r
        )
      );

      showToast(
        'Tujuan DC Diperbarui',
        `Batch ${cleanB} diubah ke ${nextDest === '-' ? 'Kosong (-)' : nextDest}.`,
        'ok'
      );

      enqueueMutation(
        async () => {
          const { error } = await supabase.rpc('rpc_update_batch_destination', {
            p_batch_id: cleanB,
            p_destination: nextDest,
            p_user_name: userDisplayName || session?.user?.email || 'Operator',
          });
          if (error) throw error;
        },
        (errMsg) => showToast('Gagal Ubah DC', errMsg)
      );
    },
    [canEditBatchDc, enqueueMutation, session?.user?.email, showToast, userDisplayName]
  );

  const openUnifiedBatchModal = useCallback(
    (
      batchId: string,
      rackLocation: string,
      initialTab?: 'dc_hold' | 'request',
      fallback?: { destination?: string; status?: string; isHold?: boolean; holdReason?: string }
    ) => {
      if (!canOpenBatchModal) return;
      const cleanB = cleanBatchCode(batchId).toUpperCase();
      if (!cleanB) return;
      const sample = palletsRef.current.find(
        (p) => cleanBatchCode(p.batch_id).toUpperCase() === cleanB
      );
      const prodCode5 = cleanB.length >= 6 ? cleanB.substring(1, 6) : cleanB.slice(0, 5);
      setSpvModalTarget({
        batch_id: sample?.batch_id || batchId,
        product_code: prodCode5,
        rack_location: rackLocation,
        destination: String(sample?.destination || fallback?.destination || '-'),
        status: String(sample?.status || fallback?.status || 'Quarantine'),
        isHold: sample ? Boolean(sample.is_hold) : Boolean(fallback?.isHold),
        holdReason: String(sample?.hold_reason || fallback?.holdReason || ''),
        initialTab,
      });
    },
    [canOpenBatchModal]
  );

  const formatLocLabel = (locKey: string) => {
    if (!locKey) return '-';
    if (locKey.toLowerCase() === 'staging') return 'STAGING';
    const parts = locKey.split('-');
    if (parts.length === 2) {
      return `${parts[1].toUpperCase()}-${parts[0]}`;
    }
    return locKey.toUpperCase();
  };

  // Kirim sinyal aktivitas Forklift / Radio Shuttle secara non-blocking ke layar TV LIVE
  const broadcastLiveOperation = useCallback(
    (payload: {
      event_type: LiveEventType;
      batch_id: string;
      qty_pallets: number;
      from_loc: string;
      to_loc: string;
      door_mode?: string;
      status?: string;
      destination?: string;
    }) => {
      const cleanBatch = cleanBatchCode(payload.batch_id || '').toUpperCase();
      const prodCode =
        cleanBatch.length >= 6 ? cleanBatch.substring(1, 6) : cleanBatch.slice(0, 5);
      const prodName =
        releaseProductNamesMap[cleanBatch] ||
        masterCodeNamesMap[prodCode] ||
        prodCode ||
        '';
      const opName =
        userDisplayName || session?.user?.email?.split('@')[0] || 'Operator';

      setLatestLiveOp({
        id: `local-${Date.now()}`,
        event_type: payload.event_type,
        batch_id: cleanBatch,
        from_loc: payload.from_loc,
        to_loc: payload.to_loc,
        operator_name: opName,
        qty_pallets: Math.max(1, Number(payload.qty_pallets) || 1),
        created_at: new Date().toISOString(),
      });

      supabase
        .from('live_operations_feed')
        .insert({
          event_type: payload.event_type,
          batch_id: cleanBatch,
          product_code: prodCode || null,
          product_name: prodName || null,
          qty_pallets: Math.max(1, Number(payload.qty_pallets) || 1),
          from_loc: payload.from_loc,
          to_loc: payload.to_loc,
          door_mode: payload.door_mode || 'front',
          status: payload.status || 'Quarantine',
          destination: payload.destination || '-',
          operator_name: opName,
        })
        .then(() => {});
    },
    [releaseProductNamesMap, masterCodeNamesMap, userDisplayName, session]
  );

  const handleInboundBatchChange = (val: string) => {
    setInboundBatch(val);
    setInboundSuggestionsOpen(val.trim().length > 0);

    const trimmed = val.trim();
    if (trimmed.length >= 6) {
      const unique5 = trimmed.substring(1, 6).toUpperCase();
      const matched = masterCodes.find((m) => m.code.toUpperCase() === unique5);
      if (matched && matched.default_qty > 0) {
        setInboundQty(Math.min(28, matched.default_qty));
      }
    }
  };

  const duplicateLocation = useMemo(() => {
    const key = inboundBatch.trim().toUpperCase();
    if (!key) return null;
    return allActiveBatches[key] || null;
  }, [inboundBatch, allActiveBatches]);

  const inboundSuggestions = useMemo(() => {
    const safeVal = inboundBatch.trim().toUpperCase();
    if (!safeVal) return [];
    const terms = safeVal.split(' ').filter((t) => t.length > 0);
    return releaseRefs
      .filter((r) =>
        terms.every((term) => r.batch_id.toUpperCase().includes(term))
      )
      .slice(0, 50);
  }, [inboundBatch, releaseRefs]);

  // 1. OPTIMISTIC + ADAPTIVE RPC_PROCESS_INBOUND
  const handleProcessInbound = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canInbound) {
      showToast('Akses Dibatasi', 'Akun Anda tidak memiliki izin fungsi Inbound.');
      return;
    }
    const batchId = cleanBatchCode(inboundBatch).toUpperCase();
    if (!batchId || duplicateLocation) return;

    const lvl = Number(inboundLevel);
    const lane = inboundLane;
    const qty = Number(inboundQty);
    const mode = inboundMode;
    const laneKey = `${lvl}-${lane}`;
    const currentLaneInfo = rackMap[laneKey];
    const currentFilled = currentLaneInfo ? currentLaneInfo.filledCount : 0;

    if (currentFilled + qty > MAX_DEEP) {
      showToast(
        'Rak Penuh',
        `Sisa slot di Rak ${lane}-${lvl} tidak cukup untuk ${qty} palet (terisi ${currentFilled}/28).`
      );
      return;
    }

    const refMatch = releaseRefs.find(
      (r) => cleanBatchCode(r.batch_id).toUpperCase() === batchId
    );
    const statusToSave = refMatch?.status || 'Quarantine';
    const destToSave = refMatch?.destination || '-';
    const userName = session?.user?.email || '-';

    // 0ms Instant UI Update!
    setPallets((prev) =>
      applyOptimisticInbound(prev, {
        batchId,
        level: lvl,
        lane,
        qty,
        mode,
        status: statusToSave,
        destination: destToSave,
      })
    );
    setUndoStack((prev) => [...prev, batchId]);
    setRedoStack([]);
    setInboundBatch('');
    setInboundSuggestionsOpen(false);

    broadcastLiveOperation({
      event_type: 'INBOUND',
      batch_id: batchId,
      qty_pallets: qty,
      from_loc: 'DOCK',
      to_loc: `${lane}-${lvl}`,
      door_mode: mode,
      status: statusToSave,
      destination: destToSave,
    });

    // Background Serialized RPC Commit (Adaptive 1-Roundtrip Cache)
    enqueueMutation(
      async () => {
        const cached = rpcModeCacheRef.current.inbound;

        const runFull = () =>
          supabase.rpc('rpc_process_inbound', {
            p_batch_id: batchId,
            p_level: lvl,
            p_lane: lane,
            p_qty_pallet: qty,
            p_mode: mode,
            p_status: statusToSave,
            p_destination: destToSave,
            p_user_name: userName,
          });

        const runMinimal = () =>
          supabase.rpc('rpc_process_inbound', {
            p_batch_id: batchId,
            p_level: lvl,
            p_lane: lane,
            p_qty_pallet: qty,
            p_mode: mode,
          });

        const runDirect = async () => {
          const zoneTemp = ['A', 'B', 'C'].includes(lane) ? '30' : '25';
          const { data: existingRows } = await supabase
            .from('inventory_pallets')
            .select('id, deep')
            .eq('level', lvl)
            .eq('lane', lane)
            .neq('zone_temp', 'STAGING')
            .order('deep', { ascending: true });

          const existing = existingRows || [];
          let startDeep = 1;

          if (mode === 'front' && existing.length > 0) {
            const ids = existing.map((item) => item.id);
            await supabase
              .from('inventory_pallets')
              .update({ zone_temp: 'STAGING' })
              .in('id', ids);

            for (let idx = 0; idx < existing.length; idx++) {
              const { error: shiftErr } = await supabase
                .from('inventory_pallets')
                .update({ zone_temp: zoneTemp, deep: qty + idx + 1 })
                .eq('id', existing[idx].id);
              if (shiftErr) throw shiftErr;
            }
            startDeep = 1;
          } else {
            const maxDeep =
              existing.length > 0
                ? Math.max(...existing.map((p) => Number(p.deep)))
                : 0;
            startDeep = maxDeep + 1;
          }

          const rowsToInsert = Array.from({ length: qty }, (_, idx) => ({
            batch_id: batchId,
            zone_temp: zoneTemp,
            level: lvl,
            lane,
            deep: startDeep + idx,
            status: statusToSave,
            destination: destToSave,
          }));
          const { error: insertErr } = await supabase
            .from('inventory_pallets')
            .insert(rowsToInsert);
          if (insertErr) throw insertErr;
        };

        if (cached === 'full') {
          const { data, error } = await runFull();
          if (error) throw error;
          if (data && typeof data === 'object' && data.success === false) {
            throw new Error(data.message || 'Gagal menyimpan inbound.');
          }
          return;
        }
        if (cached === 'minimal') {
          const { data, error } = await runMinimal();
          if (error) throw error;
          if (data && typeof data === 'object' && data.success === false) {
            throw new Error(data.message || 'Gagal menyimpan inbound.');
          }
          return;
        }
        if (cached === 'direct') {
          await runDirect();
          return;
        }

        // First call discovery: coba full -> minimal -> direct, lalu cache yang berhasil
        const resFull = await runFull();
        if (!resFull.error) {
          rpcModeCacheRef.current.inbound = 'full';
          if (
            resFull.data &&
            typeof resFull.data === 'object' &&
            resFull.data.success === false
          ) {
            throw new Error(resFull.data.message || 'Gagal menyimpan inbound.');
          }
          return;
        }

        const resMin = await runMinimal();
        if (!resMin.error) {
          rpcModeCacheRef.current.inbound = 'minimal';
          if (
            resMin.data &&
            typeof resMin.data === 'object' &&
            resMin.data.success === false
          ) {
            throw new Error(resMin.data.message || 'Gagal menyimpan inbound.');
          }
          return;
        }

        rpcModeCacheRef.current.inbound = 'direct';
        await runDirect();
      },
      (errMsg) => {
        setUndoStack((prev) => prev.filter((b) => b !== batchId));
        showToast('Gagal Inbound', errMsg);
      }
    );
  };

  // UNDO INBOUND (0ms Optimistic)
  const handlePerformUndo = () => {
    if (!canInbound) {
      showToast('Akses Dibatasi', 'Akun Anda tidak memiliki izin Undo Inbound.');
      return;
    }
    if (undoStack.length === 0) return;
    const lastBatch = undoStack[undoStack.length - 1];

    setPallets((prev) => applyOptimisticUndo(prev, lastBatch));
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, lastBatch]);

    broadcastLiveOperation({
      event_type: 'UNDO',
      batch_id: lastBatch,
      qty_pallets: 1,
      from_loc: 'RAK',
      to_loc: 'BATAL',
    });

    enqueueMutation(
      async () => {
        const { error } = await supabase
          .from('inventory_pallets')
          .delete()
          .eq('batch_id', lastBatch);
        if (error) throw error;
      },
      (errMsg) => showToast('Gagal Undo Inbound', errMsg)
    );
  };

  const handlePerformRedo = () => {
    if (redoStack.length === 0) return;
    showToast(
      'Info Keamanan Data',
      'Fitur Redo untuk Inbound dimatikan sementara demi keamanan data.',
      'info'
    );
  };

  // Helper internal direct compact (bebas bentrok idx_unique_rack_slot & CHECK deep <= 28)
  const compactLaneDirectServer = async (level: number, lane: LaneId) => {
    const zoneTemp = ['A', 'B', 'C'].includes(lane) ? '30' : '25';
    const { data: laneRows } = await supabase
      .from('inventory_pallets')
      .select('id, deep')
      .eq('level', level)
      .eq('lane', lane)
      .neq('zone_temp', 'STAGING')
      .order('deep', { ascending: true });

    if (laneRows && laneRows.length > 0) {
      const needsCompact = laneRows.some((row, idx) => Number(row.deep) !== idx + 1);
      if (!needsCompact) return;

      const ids = laneRows.map((r) => r.id);
      await supabase
        .from('inventory_pallets')
        .update({ zone_temp: 'STAGING' })
        .in('id', ids);

      for (let idx = 0; idx < laneRows.length; idx++) {
        const { error } = await supabase
          .from('inventory_pallets')
          .update({ zone_temp: zoneTemp, deep: idx + 1 })
          .eq('id', laneRows[idx].id);
        if (error) throw error;
      }
    }
  };

  // 2. OPTIMISTIC + ADAPTIVE RPC_MOVE_PALLET
  const handleExecuteMove = (
    batchId: string,
    originKey: string,
    targetKey: string,
    overrideMode?: DoorMode,
    options?: {
      isUndo?: boolean;
      undoEntryId?: string;
      restorePullReq?: PullRequestItem | null;
    }
  ) => {
    if (!canShuffle) {
      setSelectedShuffleOrigin(null);
      showToast('Akses Dibatasi', 'Akun Anda tidak memiliki izin Pindah Batch.');
      return;
    }
    if (!batchId || originKey === targetKey) {
      setSelectedShuffleOrigin(null);
      return;
    }

    const mode = overrideMode ?? shuffleMode;
    const movingPallets = palletsRef.current.filter(
      (p) => p.batch_id.toUpperCase() === batchId.toUpperCase()
    );
    const movingCount = movingPallets.length;

    if (movingCount === 0) {
      setSelectedShuffleOrigin(null);
      return;
    }

    // Validasi kapasitas tujuan sebelum optimistik
    if (targetKey !== 'staging') {
      const targetInfo = rackMap[targetKey];
      const existingTargetCount = (targetInfo?.pallets || []).filter(
        (p) => p.batch_id.toUpperCase() !== batchId.toUpperCase()
      ).length;
      if (existingTargetCount + movingCount > MAX_DEEP) {
        showToast(
          'Rak Tujuan Penuh',
          `Rak tujuan tidak muat untuk ${movingCount} palet (maksimal 28 palet).`
        );
        setSelectedShuffleOrigin(null);
        return;
      }
    }

    const userName = session?.user?.email || '-';
    const sampleMoving = movingPallets[0];
    const minOriginDeep =
      originKey === 'staging'
        ? 1
        : Math.min(...movingPallets.map((p) => Number(p.deep) || 1));
    const computedUndoMode: DoorMode = minOriginDeep === 1 ? 'front' : 'back';
    const liveEventType: LiveEventType =
      targetKey === 'staging'
        ? 'UNLOAD'
        : originKey === 'staging'
        ? 'RESTOCK'
        : 'MOVE';

    const upperMoved = batchId.toUpperCase();
    const fulfilledPullReqSnapshot =
      !options?.isUndo && targetKey === 'staging' && pullRequests[upperMoved]
        ? pullRequests[upperMoved]
        : null;

    // 0ms Instant UI Update!
    setSelectedShuffleOrigin(null);
    setPallets((prev) =>
      applyOptimisticMove(prev, { batchId, originKey, targetKey, mode })
    );

    // Highlight rak tujuan selama 2.5 detik agar mata operator langsung melihat lokasi baru
    if (recentHighlightTimerRef.current) {
      clearTimeout(recentHighlightTimerRef.current);
    }
    setRecentlyMovedKey(targetKey);
    recentHighlightTimerRef.current = setTimeout(() => {
      setRecentlyMovedKey((cur) => (cur === targetKey ? null : cur));
    }, 2500);

    // Catat riwayat & tampilkan banner "Baru Dipindah + BATALKAN" selama 8 detik (khusus move normal)
    if (!options?.isUndo) {
      const nowMs = Date.now();
      const cutoffMs = nowMs - SHUFFLE_HISTORY_TTL_MS;
      const historyItem: ShuffleMoveHistoryItem = {
        id: `mv-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        batchId: upperMoved,
        qty: movingCount,
        originKey,
        originLabel: formatShortRackLabel(originKey),
        targetKey,
        targetLabel: formatShortRackLabel(targetKey),
        mode,
        undoMode: computedUndoMode,
        timeStr: new Date(nowMs).toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        createdAtMs: nowMs,
        undone: false,
        fulfilledPullReqSnapshot,
      };
      setShuffleMoveHistory((prev) =>
        [historyItem, ...prev.filter((item) => item.createdAtMs > cutoffMs)].slice(0, 10)
      );
      setLastMoveBanner(historyItem);
      if (lastMoveTimerRef.current) clearTimeout(lastMoveTimerRef.current);
      lastMoveTimerRef.current = setTimeout(() => {
        setLastMoveBanner((cur) => (cur?.id === historyItem.id ? null : cur));
      }, 8000);
    } else if (options.undoEntryId) {
      const undoId = options.undoEntryId;
      setShuffleMoveHistory((prev) =>
        prev.map((item) => (item.id === undoId ? { ...item, undone: true } : item))
      );
      setLastMoveBanner((cur) => (cur?.id === undoId ? null : cur));
      if (lastMoveTimerRef.current) clearTimeout(lastMoveTimerRef.current);

      // Jika perpindahan ke staging yang dibatalkan sempat menutup Pull Request, aktifkan lagi
      if (options.restorePullReq && options.restorePullReq.id) {
        const restored = { ...options.restorePullReq, status: 'PENDING' };
        setPullRequests((prev) => ({ ...prev, [upperMoved]: restored }));
        supabase
          .from('pallet_pull_requests')
          .update({
            status: 'PENDING',
            fulfilled_at: null,
            fulfilled_by: null,
            duration_seconds: null,
          })
          .eq('id', options.restorePullReq.id)
          .then(() => {});
      }

      showToast(
        'Perpindahan Dibatalkan',
        `${upperMoved} (${movingCount} plt) dikembalikan ke ${formatShortRackLabel(targetKey)}.`,
        'ok'
      );
    }

    broadcastLiveOperation({
      event_type: liveEventType,
      batch_id: batchId,
      qty_pallets: movingCount,
      from_loc: formatLocLabel(originKey),
      to_loc: formatLocLabel(targetKey),
      door_mode: mode,
      status: String(sampleMoving?.status || 'Release'),
      destination: String(sampleMoving?.destination || '-'),
    });

    // Auto-selesaikan request turun jika batch sudah diturunkan ke STAGING (durasi dihitung otomatis oleh trigger DB)
    if (!options?.isUndo && targetKey === 'staging' && pullRequests[upperMoved]) {
      const fulfilledBy =
        userDisplayName || session?.user?.email?.split('@')[0] || 'Operator';
      setPullRequests((prev) => {
        if (!prev[upperMoved]) return prev;
        const next = { ...prev };
        delete next[upperMoved];
        return next;
      });
      supabase
        .from('pallet_pull_requests')
        .update({
          status: 'FULFILLED',
          fulfilled_at: new Date().toISOString(),
          fulfilled_by: fulfilledBy,
        })
        .eq('batch_id', upperMoved)
        .eq('status', 'PENDING')
        .then(() => {});
      showToast(
        'Request Turun Selesai',
        `Batch ${upperMoved} telah turun ke Staging.`,
        'ok'
      );
    }

    enqueueMutation(
      async () => {
        const cached = rpcModeCacheRef.current.move;

        const runFull = () =>
          supabase.rpc('rpc_move_pallet', {
            p_batch_id: batchId,
            p_origin_key: originKey,
            p_target_key: targetKey,
            p_mode: mode,
            p_user_name: userName,
          });

        const runMinimal = () =>
          supabase.rpc('rpc_move_pallet', {
            p_batch_id: batchId,
            p_origin_key: originKey,
            p_target_key: targetKey,
            p_mode: mode,
          });

        const runDirect = async () => {
          const { data: movingRows } = await supabase
            .from('inventory_pallets')
            .select('id, deep')
            .ilike('batch_id', batchId)
            .order('deep', { ascending: true });

          const rows = movingRows || [];
          if (rows.length === 0) throw new Error('Batch tidak ditemukan.');
          const movingIds = rows.map((r) => r.id);

          if (targetKey === 'staging') {
            const { error: stgErr } = await supabase
              .from('inventory_pallets')
              .update({
                zone_temp: 'STAGING',
                level: 0,
                lane: 'STAGING',
                deep: 0,
              })
              .in('id', movingIds);
            if (stgErr) throw stgErr;
          } else {
            const [tLvlStr, tLaneRaw] = targetKey.split('-');
            const tLvl = Number(tLvlStr);
            const tLane = tLaneRaw.toUpperCase() as LaneId;
            const targetZone = ['A', 'B', 'C'].includes(tLane) ? '30' : '25';

            const { data: targetRows } = await supabase
              .from('inventory_pallets')
              .select('id, deep, batch_id')
              .eq('level', tLvl)
              .eq('lane', tLane)
              .neq('zone_temp', 'STAGING')
              .order('deep', { ascending: true });

            const existingTarget = (targetRows || []).filter(
              (r) => String(r.batch_id).toUpperCase() !== batchId.toUpperCase()
            );

            if (existingTarget.length + rows.length > MAX_DEEP) {
              throw new Error('Rak Tujuan Penuh (Max 28).');
            }

            // Parkir sementara semua palet batch ke STAGING agar bebas bentrok slot
            const { error: parkErr } = await supabase
              .from('inventory_pallets')
              .update({ zone_temp: 'STAGING', deep: 0 })
              .in('id', movingIds);
            if (parkErr) throw parkErr;

            let startDeep = 1;
            if (mode === 'front' && existingTarget.length > 0) {
              const existIds = existingTarget.map((e) => e.id);
              await supabase
                .from('inventory_pallets')
                .update({ zone_temp: 'STAGING' })
                .in('id', existIds);

              for (let idx = 0; idx < existingTarget.length; idx++) {
                const { error: shiftErr } = await supabase
                  .from('inventory_pallets')
                  .update({
                    zone_temp: targetZone,
                    deep: rows.length + idx + 1,
                  })
                  .eq('id', existingTarget[idx].id);
                if (shiftErr) throw shiftErr;
              }
              startDeep = 1;
            } else {
              const maxDeep =
                existingTarget.length > 0
                  ? Math.max(...existingTarget.map((e) => Number(e.deep)))
                  : 0;
              if (maxDeep + rows.length > MAX_DEEP) {
                await compactLaneDirectServer(tLvl, tLane);
                startDeep = existingTarget.length + 1;
              } else {
                startDeep = maxDeep + 1;
              }
            }

            // Pindahkan SELURUH palet dalam batch sekaligus ke rak tujuan
            for (let idx = 0; idx < rows.length; idx++) {
              const { error: moveErr } = await supabase
                .from('inventory_pallets')
                .update({
                  zone_temp: targetZone,
                  level: tLvl,
                  lane: tLane,
                  deep: startDeep + idx,
                })
                .eq('id', rows[idx].id);
              if (moveErr) throw moveErr;
            }
          }

          if (originKey !== 'staging') {
            const [oLvlStr, oLane] = originKey.split('-');
            await compactLaneDirectServer(Number(oLvlStr), oLane as LaneId);
          }
        };

        const checkRpcTextError = (data: any) => {
          if (typeof data === 'string' && data.toLowerCase().startsWith('error')) {
            throw new Error(data);
          }
          if (data && typeof data === 'object' && data.success === false) {
            throw new Error(data.message || 'Gagal memindahkan batch.');
          }
        };

        if (cached === 'full') {
          const { data, error } = await runFull();
          if (error) throw error;
          checkRpcTextError(data);
          return;
        }
        if (cached === 'minimal') {
          const { data, error } = await runMinimal();
          if (error) throw error;
          checkRpcTextError(data);
          return;
        }
        if (cached === 'direct') {
          await runDirect();
          return;
        }

        const resFull = await runFull();
        if (!resFull.error) {
          rpcModeCacheRef.current.move = 'full';
          checkRpcTextError(resFull.data);
          return;
        }

        const resMin = await runMinimal();
        if (!resMin.error) {
          rpcModeCacheRef.current.move = 'minimal';
          checkRpcTextError(resMin.data);
          return;
        }

        rpcModeCacheRef.current.move = 'direct';
        await runDirect();
      },
      (errMsg) => showToast('Gagal Pindah Rak', errMsg)
    );
  };

  // 2B. UNDO 1-KLIK PERPINDAHAN SHUFFLE
  const handleUndoShuffleMove = (item: ShuffleMoveHistoryItem) => {
    if (!canShuffle || item.undone) return;
    const upperBatch = item.batchId.toUpperCase();
    const currentRows = palletsRef.current.filter(
      (p) => p.batch_id.toUpperCase() === upperBatch
    );
    if (currentRows.length === 0) {
      showToast('Tidak Bisa Undo', `Batch ${upperBatch} tidak ditemukan di stok.`);
      return;
    }

    const stillAtTarget =
      item.targetKey === 'staging'
        ? currentRows.every((p) => isStagingRecord(p))
        : currentRows.every(
            (p) =>
              !isStagingRecord(p) &&
              `${Number(p.level)}-${String(p.lane).toUpperCase()}` ===
                item.targetKey.toUpperCase()
          );

    if (!stillAtTarget) {
      showToast(
        'Tidak Bisa Undo',
        `Batch ${upperBatch} sudah berpindah dari ${item.targetLabel}.`,
        'info'
      );
      return;
    }

    setShuffleHistoryOpen(false);
    handleExecuteMove(item.batchId, item.targetKey, item.originKey, item.undoMode, {
      isUndo: true,
      undoEntryId: item.id,
      restorePullReq: item.fulfilledPullReqSnapshot || null,
    });
  };

  // 3. OPTIMISTIC + ADAPTIVE RPC_COMPACT_LANE
  const handleCompactLane = (level: number, lane: LaneId) => {
    if (!canCompact) {
      showToast('Akses Dibatasi', 'Akun Anda tidak memiliki izin Padatkan Lorong.');
      return;
    }
    const userName = session?.user?.email || '-';

    // 0ms Instant UI Update!
    setPallets((prev) => compactLaneInList(prev, level, lane));

    broadcastLiveOperation({
      event_type: 'COMPACT',
      batch_id: `LORONG ${lane}-${level}`,
      qty_pallets: rackMap[`${level}-${lane}`]?.filledCount || 1,
      from_loc: `${lane}-${level}`,
      to_loc: `${lane}-${level}`,
      door_mode: 'front',
    });

    enqueueMutation(
      async () => {
        const cached = rpcModeCacheRef.current.compact;

        const runFull = () =>
          supabase.rpc('rpc_compact_lane', {
            p_level: Number(level),
            p_lane: lane,
            p_user_name: userName,
          });

        const runMinimal = () =>
          supabase.rpc('rpc_compact_lane', {
            p_level: Number(level),
            p_lane: lane,
          });

        if (cached === 'full') {
          const { error } = await runFull();
          if (error) throw error;
          return;
        }
        if (cached === 'minimal') {
          const { error } = await runMinimal();
          if (error) throw error;
          return;
        }
        if (cached === 'direct') {
          await compactLaneDirectServer(level, lane);
          return;
        }

        const resFull = await runFull();
        if (!resFull.error) {
          rpcModeCacheRef.current.compact = 'full';
          return;
        }
        const resMin = await runMinimal();
        if (!resMin.error) {
          rpcModeCacheRef.current.compact = 'minimal';
          return;
        }
        rpcModeCacheRef.current.compact = 'direct';
        await compactLaneDirectServer(level, lane);
      },
      (errMsg) => showToast('Gagal Padatkan Lorong', errMsg)
    );
  };

  // ============================================================================
  // HANDLERS: LIVE TEAM CHAT (0ms OPTIMISTIC SEND & DELETE)
  // ============================================================================

  const handleSendChatMessage = (payload: SendMessagePayload) => {
    const clean = (payload.message || '').trim();
    if ((!clean && !payload.attachment_url) || !session?.user?.id) return;

    const senderName =
      userDisplayName || session.user.email?.split('@')[0] || 'User';
    const roomId = payload.room_id || 'global_gudang';
    const tempId = `opt-chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimisticMsg: ChatMessage = {
      id: tempId,
      room_id: roomId,
      user_id: session.user.id,
      sender_name: senderName,
      sender_role: userRole || 'operator',
      message: clean,
      batch_ref: payload.batch_ref || null,
      reply_to_id: payload.reply_to_id || null,
      reply_to_sender: payload.reply_to_sender || null,
      reply_to_preview: payload.reply_to_preview || null,
      attachment_url: payload.attachment_url || null,
      attachment_name: payload.attachment_name || null,
      attachment_type: payload.attachment_type || null,
      created_at: new Date().toISOString(),
      pending: true,
    };

    setChatMessages((prev) => [...prev, optimisticMsg]);

    supabase
      .from('warehouse_messages')
      .insert({
        room_id: roomId,
        user_id: session.user.id,
        sender_name: senderName,
        sender_role: userRole || 'operator',
        message: clean,
        batch_ref: payload.batch_ref || null,
        reply_to_id: payload.reply_to_id || null,
        reply_to_sender: payload.reply_to_sender || null,
        reply_to_preview: payload.reply_to_preview || null,
        attachment_url: payload.attachment_url || null,
        attachment_name: payload.attachment_name || null,
        attachment_type: payload.attachment_type || null,
      })
      .select(
        'id, room_id, user_id, sender_name, sender_role, message, batch_ref, reply_to_id, reply_to_sender, reply_to_preview, attachment_url, attachment_name, attachment_type, created_at'
      )
      .single()
      .then(({ data, error }) => {
        if (error || !data) {
          setChatMessages((prev) => prev.filter((m) => m.id !== tempId));
          showToast(
            'Gagal Mengirim Pesan',
            error?.message || 'Periksa koneksi atau izin akses chat.'
          );
          return;
        }
        const saved = data as ChatMessage;
        setChatMessages((prev) => {
          const alreadyExists = prev.some((m) => m.id === saved.id);
          if (alreadyExists) {
            return prev.filter((m) => m.id !== tempId);
          }
          return prev.map((m) => (m.id === tempId ? saved : m));
        });
      });
  };

  const handleDeleteChatMessage = (messageId: string) => {
    const snapshot = chatMessages;
    setChatMessages((prev) => prev.filter((m) => m.id !== messageId));
    supabase
      .from('warehouse_messages')
      .delete()
      .eq('id', messageId)
      .then(({ error }) => {
        if (error) {
          setChatMessages(snapshot);
          showToast('Gagal Hapus Pesan', error.message);
        }
      });
  };

  const handleJumpToBatchFromChat = (batchId: string) => {
    setActiveTab('EYE');
    setTimeout(() => {
      locateBatchInEye2D(batchId);
    }, 60);
  };

  const handleSendBatchToChat = (batchId: string) => {
    setChatDraftBatch(batchId);
    setActiveTab('CHAT');
  };

  // ============================================================================
  // HANDLERS: EYE SEARCH (2D)
  // ============================================================================

  const activeBatchNames = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const p of pallets) {
      const b = p.batch_id.trim();
      if (b && !seen.has(b.toUpperCase())) {
        seen.add(b.toUpperCase());
        list.push(b);
      }
    }
    return list;
  }, [pallets]);

  const eyeSearchMatches = useMemo(() => {
    const term = eyeSearchQuery.trim().toUpperCase();
    if (!term) return [];
    return activeBatchNames
      .filter((b) => b.toUpperCase().includes(term))
      .slice(0, 30);
  }, [eyeSearchQuery, activeBatchNames]);

  const locateBatchInEye2D = (batchId: string) => {
    setEyeSearchOpen(false);
    setEyeSearchQuery('');

    let foundKey: string | null = null;
    let foundDeeps: number[] = [];

    for (const key of Object.keys(rackMap)) {
      const info = rackMap[key];
      const matches = info.pallets.filter(
        (p) => p.batch_id.toUpperCase() === batchId.toUpperCase()
      );
      if (matches.length > 0) {
        foundKey = key;
        foundDeeps = matches.map((p) => Number(p.deep)).sort((a, b) => a - b);
        break;
      }
    }

    if (!foundKey) {
      const inStaging = stagingGroups.find(
        (s) => s.batch_id.toUpperCase() === batchId.toUpperCase()
      );
      if (inStaging) {
        showToast(
          'Barang di Staging',
          `Batch ${batchId} berada di area transit, bukan di dalam rak.`,
          'info'
        );
      } else {
        showToast('Tidak Ditemukan', `Batch ${batchId} tidak ditemukan.`);
      }
      return;
    }

    const [lvlStr, lane] = foundKey.split('-');
    const level = Number(lvlStr);
    const needSuhu: '25' | '30' = ['A', 'B', 'C'].includes(lane) ? '30' : '25';

    setEyeSuhu(needSuhu);
    setEyeLevel(level);

    const slotIds = foundDeeps.map((d) => `eye-slot-${level}-${lane}-${d}`);
    setHighlightedEyeSlots(new Set(slotIds));

    setTimeout(() => {
      const middleSlotId = slotIds[Math.floor(slotIds.length / 2)];
      const el = document.getElementById(middleSlotId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);

    setTimeout(() => {
      setHighlightedEyeSlots(new Set());
    }, 3600);
  };

  // ============================================================================
  // RENDER: LOADING & LOGIN SCREEN
  // ============================================================================

  if (authChecking) {
    return (
      <div className="flex h-dvh w-screen flex-col items-center justify-center gap-3 bg-[#F7F8FA] text-[#101828]">
        <div
          aria-hidden="true"
          className="h-9 w-9 animate-spin rounded-full border-4 border-[#15803D] border-t-transparent"
        />
        <p className="text-sm font-medium text-[#475467]">Memeriksa sesi login...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <main
        className="fixed inset-0 z-50 flex items-center justify-center p-5"
        style={{ background: themeCfg.loginBgGradient }}
      >
        <ThemeAmbientOverlay theme={activeTheme} />
        <form
          onSubmit={handleLogin}
          className="relative z-10 flex max-h-[94dvh] w-full max-w-[420px] flex-col overflow-y-auto rounded-2xl border border-[#E4E7EC] bg-white px-6 py-6 shadow-lg sm:px-7 sm:py-7"
        >
          {activeTheme !== 'default' && (
            <div
              className="absolute top-0 right-0 left-0 h-1.5"
              style={{ background: themeCfg.loginStripeGradient }}
            />
          )}
          <div className="mb-4 flex items-center justify-center">
            <div
              className="relative flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-xs"
              style={{
                backgroundColor: themeCfg.brandBoxBg,
              }}
            >
              {christmasMode && (
                <SantaHatIcon className="absolute -top-3.5 -right-2.5 h-6 w-6 rotate-12" />
              )}
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-6 w-6 fill-current"
              >
                <path d="M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.18L18.74 8 12 11.82 5.26 8 12 4.18zM5 9.64l6 3.43v6.75l-6-3.33V9.64zm14 6.85l-6 3.33v-6.75l6-3.43v6.85z" />
              </svg>
            </div>
          </div>
          {activeTheme !== 'default' && themeCfg.badgeText && (
            <div className="mb-2 flex items-center justify-center gap-1.5">
              <ThemeIcon theme={activeTheme} className="h-4 w-4" />
              <span
                className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{
                  backgroundColor: themeCfg.badgeBg,
                  color: themeCfg.badgeTextColor,
                  boxShadow: `inset 0 0 0 1px ${themeCfg.badgeBorder}`,
                }}
              >
                {themeCfg.badgeText}
              </span>
            </div>
          )}
          <h1 className="m-0 text-center text-2xl font-bold tracking-tight text-[#101828]">
            RackFlow
          </h1>
          <p className="mt-1 mb-6 text-center text-sm text-[#475467]">
            {themeCfg.loginSubtitle}
          </p>

          {authError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-[#FDA29B] bg-[#FEF3F2] px-3.5 py-2.5 text-xs font-medium text-[#B42318]"
            >
              {authError}
            </div>
          )}

          <label
            htmlFor="login-email"
            className="mb-1.5 block text-sm font-medium text-[#344054]"
          >
            Email Akun
          </label>
          <input
            id="login-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@perusahaan.com"
            autoComplete="username"
            className="min-h-[44px] w-full rounded-xl border border-[#D0D5DD] bg-white px-3.5 py-2.5 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#15803D] focus:outline-none"
          />

          <label
            htmlFor="login-password"
            className="mt-4 mb-1.5 block text-sm font-medium text-[#344054]"
          >
            Kata Sandi
          </label>
          <div className="relative flex items-center">
            <input
              id="login-password"
              type={showLoginPassword ? 'text' : 'password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan kata sandi"
              autoComplete="current-password"
              className="min-h-[44px] w-full rounded-xl border border-[#D0D5DD] bg-white py-2.5 pr-16 pl-3.5 text-sm text-[#101828] placeholder:text-[#98A2B3] focus:border-[#15803D] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowLoginPassword((v) => !v)}
              className="absolute right-2.5 rounded-lg px-2 py-1 text-xs font-medium text-[#475467] hover:bg-[#F2F4F7] hover:text-[#101828]"
            >
              {showLoginPassword ? 'Sembunyi' : 'Lihat'}
            </button>
          </div>

          <button
            type="submit"
            disabled={authLoading}
            className="mt-5 min-h-[44px] cursor-pointer rounded-xl bg-[#15803D] py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#166534] active:scale-[0.99] disabled:opacity-50"
          >
            {authLoading && !demoLoadingEmail ? 'Memeriksa akun...' : 'Masuk'}
          </button>

          {/* Tombol Login Demo 1-Klik (4 Role) untuk Portofolio Publik */}
          <div className="mt-5 border-t border-[#EAECF0] pt-4">
            <div className="mb-2.5 text-center text-xs font-semibold text-[#475467]">
              Atau Coba Langsung (Demo 1-Klik)
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                {
                  email: 'admin@demo.rackradar.app',
                  label: 'Admin Logistik',
                  desc: 'Akses penuh semua menu',
                  badgeClass: 'bg-[#ECFDF3] text-[#15803D] border-[#A6F4C5]',
                },
                {
                  email: 'operator@demo.rackradar.app',
                  label: 'Operator Forklift',
                  desc: 'Inbound, Shuffle, Muat',
                  badgeClass: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
                },
                {
                  email: 'spv@demo.rackradar.app',
                  label: 'SPV / QA',
                  desc: 'Siap Kirim, Request, 3D',
                  badgeClass: 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]',
                },
                {
                  email: 'ppic@demo.rackradar.app',
                  label: 'Planner PPIC',
                  desc: 'Alokasi harian & batch',
                  badgeClass: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
                },
              ].map((acc) => {
                const isBusy = demoLoadingEmail === acc.email;
                return (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={authLoading}
                    onClick={() => handleDemoQuickLogin(acc.email)}
                    className="flex min-h-[56px] cursor-pointer flex-col items-start justify-center rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-2 text-left transition hover:border-[#15803D] hover:bg-[#ECFDF3] disabled:opacity-50"
                  >
                    <span className="text-xs font-bold text-[#101828]">
                      {isBusy ? 'Masuk...' : acc.label}
                    </span>
                    <span className="mt-0.5 text-[10.5px] leading-tight text-[#667085]">
                      {acc.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </main>
    );
  }

  if (!userActive) {
    return (
      <main className="flex h-dvh w-screen items-center justify-center bg-[#F7F8FA] p-4">
        <div className="w-full max-w-md rounded-2xl border border-[#E4E7EC] bg-white p-6 text-center shadow-sm">
          <span className="rounded-full bg-[#FEF3F2] px-3 py-1 text-xs font-semibold text-[#B42318]">
            Akun Nonaktif
          </span>
          <h1 className="mt-3 text-lg font-semibold text-[#101828]">
            Akses Akun Dinonaktifkan
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#475467]">
            Akun <b>{session.user.email}</b> sedang dinonaktifkan oleh Admin. Hubungi
            Admin gudang untuk mengaktifkan kembali akses Anda.
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-5 min-h-[44px] w-full cursor-pointer rounded-xl bg-[#101828] text-sm font-semibold text-white hover:bg-[#1F2937]"
          >
            Keluar Akun
          </button>
        </div>
      </main>
    );
  }

  // ============================================================================
  // RENDER: ADAPTIVE COGNITIVE APP SHELL (DESKTOP SIDEBAR + MOBILE BOTTOM BAR)
  // ============================================================================

  const formatTabLabel = (id: ActiveViewId): string => getMenuLabel(id);

  const groupedNavSections = MENU_GROUP_ORDER.map((group) => ({
    group,
    items: ALL_MENU_OPTIONS.filter(
      (m) => m.group === group && allowedTabIds.includes(m.id)
    ),
  })).filter((sec) => sec.items.length > 0);

  // Mobile bottom navigation: Beranda + 3 tugas utama peran + Menu (max 5 tombol)
  const mobileBottomPrimaryTabs: TabId[] = (() => {
    const priorityOrder: TabId[] =
      effectiveRole === 'operator'
        ? ['INBOUND', 'SHUFFLE', 'MUAT', 'EYE']
        : effectiveRole === 'spv_qa_prod'
        ? ['SIAP_KIRIM', 'ORDER_MOBIL', 'EYE', '3D']
        : effectiveRole === 'ppic'
        ? ['PPIC', 'EYE', '3D']
        : ['INBOUND', 'SHUFFLE', 'MUAT', 'ORDER_MOBIL'];
    const picked: TabId[] = [];
    for (const id of priorityOrder) {
      if (allowedTabIds.includes(id) && picked.length < 3) picked.push(id);
    }
    for (const id of allowedTabIds) {
      if (!picked.includes(id) && picked.length < 3) picked.push(id);
    }
    return picked;
  })();

  const rackOnlyPallets = pallets.filter((p) => !isStagingRecord(p));
  const releaseRackCount = rackOnlyPallets.filter(
    (p) => String(p.status || '').trim().toLowerCase() === 'release'
  ).length;
  const quarantineRackCount = rackOnlyPallets.length - releaseRackCount;
  const stagingPalletTotal = stagingGroups.reduce((s, g) => s + g.count, 0);

  const activeGuideInfo =
    activeTab === 'HOME'
      ? {
          title: 'Beranda RackFlow',
          hint: 'Pusat ringkasan gudang dan pintasan cepat ke semua tugas Anda.',
          steps: [
            'Lihat jumlah stok rak, area transit, dan permintaan turun secara langsung di 3 kartu atas.',
            'Ikuti urutan langkah 1 sampai 6 pada Alur Pengiriman untuk memahami alur kerja tim.',
            'Ketuk kartu tugas mana saja untuk langsung mulai bekerja.',
          ],
        }
      : {
          title: MENU_BY_ID[activeTab]?.label || activeTab,
          hint: MENU_BY_ID[activeTab]?.hint || '',
          steps: MENU_BY_ID[activeTab]?.guideSteps || [],
        };

  const handleSelectNavTab = (tab: ActiveViewId) => {
    setSelectedShuffleOrigin(null);
    setActiveTab(tab);
    setSidebarOpen(false);
    setGuideOpen(false);
  };

  const renderMenuIcon = (id: TabId) => {
    if (id === 'MONITOR_MUAT') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-6v2h3v2H7v-2h3v-2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 4v2h12V8H6Zm0 4v2h8v-2H6Z" />
        </svg>
      );
    }
    if (id === 'SIAP_KIRIM') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17Z" />
        </svg>
      );
    }
    if (id === 'PPIC') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 4v2h10V8H7Zm0 4v2h6v-2H7Zm0 4v2h8v-2H7Z" />
        </svg>
      );
    }
    if (id === 'ORDER_MOBIL') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M3 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2h2.38a2 2 0 0 1 1.79 1.1l1.55 3.1A2 2 0 0 1 22 13.1V17a2 2 0 0 1-2 2h-1a3 3 0 1 1-6 0h-3a3 3 0 1 1-6 0H3a1 1 0 0 1-1-1V6h1Zm13 4v3h4l-1.2-2.4A1 1 0 0 0 17.9 10H16ZM7 17.5A1.5 1.5 0 1 0 7 20.5a1.5 1.5 0 0 0 0-3Zm9 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z" />
        </svg>
      );
    }
    if (id === 'INBOUND') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Zm-6 10h3l-4 4-4-4h3V7h2v6Z" />
        </svg>
      );
    }
    if (id === 'STAGING') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Zm3-4h6l1 2h4v2H4V5h4l1-2Zm1 7v8h2v-8h-2Zm4 0v8h2v-8h-2Z" />
        </svg>
      );
    }
    if (id === 'KEEP_MOBIL') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm5.2 13.4 6.3-6.3-1.4-1.4-4.9 4.9-2.3-2.3-1.4 1.4 3.7 3.7Z" />
        </svg>
      );
    }
    if (id === 'SHUFFLE') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M3 3h8v8H3V3Zm10 0h8v8h-8V3ZM3 13h8v8H3v-8Zm10 0h8v8h-8v-8Z" />
        </svg>
      );
    }
    if (id === 'EYE') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M12 5C6.5 5 2 9.5 1 12c1 2.5 5.5 7 11 7s10-4.5 11-7c-1-2.5-5.5-7-11-7Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-6a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z" />
        </svg>
      );
    }
    if (id === '3D') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 2.18L18.74 8 12 11.82 5.26 8 12 4.18ZM5 9.64l6 3.43v6.75l-6-3.33V9.64Zm14 6.85-6 3.33v-6.75l6-3.43v6.85Z" />
        </svg>
      );
    }
    if (id === 'LIVE') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-5v2h3v2H7v-2h3v-2H5a2 2 0 0 1-2-2V5Zm2 0v11h14V5H5Zm5 2.5 6 3-6 3v-6Z" />
        </svg>
      );
    }
    if (id === 'MUAT') {
      if (activeTheme !== 'default') {
        return <ThemedVehicleIcon theme={activeTheme} className="h-5 w-6" />;
      }
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M3 4h11a1 1 0 0 1 1 1v3h3.58a1 1 0 0 1 .8.4l2.42 3.22a1 1 0 0 1 .2.6V17a1 1 0 0 1-1 1h-1.17a2.5 2.5 0 0 1-4.66 0H9.83a2.5 2.5 0 0 1-4.66 0H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm12 6v2h4.5l-1.5-2H15ZM7.5 18a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm10 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />
        </svg>
      );
    }
    if (id === 'CHAT') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2Zm2 4v2h12V8H6Zm0 4v2h8v-2H6Z" />
        </svg>
      );
    }
    if (id === 'DATABASE') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M12 3C7.03 3 3 4.79 3 7v10c0 2.21 4.03 4 9 4s9-1.79 9-4V7c0-2.21-4.03-4-9-4Zm0 2c4.14 0 7 1.12 7 2s-2.86 2-7 2-7-1.12-7-2 2.86-2 7-2Zm5 11.17-5 3.33-5-3.33V13.8l5 2.2 5-2.2v2.37Z" />
        </svg>
      );
    }
    if (id === 'ADMIN') {
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
          <path d="M12 2 4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3Zm0 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm0 13.5c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08s5.97 1.09 6 3.08c-1.29 1.94-3.5 3.22-6 3.22Z" />
        </svg>
      );
    }
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
        <path d="M12 3C7.03 3 3 4.79 3 7v10c0 2.21 4.03 4 9 4s9-1.79 9-4V7c0-2.21-4.03-4-9-4Zm0 2c4.14 0 7 1.12 7 2s-2.86 2-7 2-7-1.12-7-2 2.86-2 7-2Zm0 14c-4.14 0-7-1.12-7-2v-2.23c1.61.78 4.15 1.23 7 1.23s5.39-.45 7-1.23V17c0 .88-2.86 2-7 2Zm0-5c-4.14 0-7-1.12-7-2V9.77C6.61 10.55 9.15 11 12 11s5.39-.45 7-1.23V12c0 .88-2.86 2-7 2Z" />
      </svg>
    );
  };

  const safeStageIdx =
    stagingGroups.length > 0
      ? ((stageIdx % stagingGroups.length) + stagingGroups.length) %
        stagingGroups.length
      : 0;
  const currentStagingItem =
    stagingGroups.length > 0 ? stagingGroups[safeStageIdx] : null;

  const isLightHeader = activeTheme === 'default';

  const renderSidebarNavContent = (isDrawer: boolean) => (
    <>
      {/* Brand Strip */}
      <div
        className={`flex h-[52px] shrink-0 items-center justify-between border-b px-4 ${
          isLightHeader
            ? 'border-[#E4E7EC] bg-white text-[#101828]'
            : 'text-white'
        }`}
        style={
          !isLightHeader
            ? {
                backgroundColor: themeCfg.headerBg,
                borderBottomColor: themeCfg.headerBorder,
              }
            : undefined
        }
      >
        <button
          type="button"
          onClick={() => handleSelectNavTab('HOME')}
          className="flex cursor-pointer items-center gap-2.5 text-left"
        >
          <span
            className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white"
            style={{
              backgroundColor: themeCfg.brandBoxBg,
              color: activeTheme === 'independence' ? '#B91C1C' : '#FFFFFF',
            }}
          >
            {christmasMode && (
              <SantaHatIcon className="absolute -top-2 -right-1.5 h-4 w-4 rotate-12" />
            )}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-4.5 w-4.5 fill-current"
            >
              <path d="M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.18L18.74 8 12 11.82 5.26 8 12 4.18z" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm leading-tight font-bold">
              <span>RackFlow</span>
              {activeTheme !== 'default' && (
                <ThemeIcon theme={activeTheme} className="h-3.5 w-3.5" />
              )}
            </div>
            <div
              className={`text-[11px] font-medium ${
                isLightHeader ? 'text-[#667085]' : 'text-white/75'
              }`}
            >
              Sistem Gudang
            </div>
          </div>
        </button>

        {isDrawer && (
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={() => setSidebarOpen(false)}
            className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-sm font-semibold ${
              isLightHeader
                ? 'text-[#475467] hover:bg-[#F2F4F7] hover:text-[#101828]'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            ✕
          </button>
        )}
      </div>

      {/* Grouped Navigation List (4 Alur Kerja Alami) */}
      <nav aria-label="Navigasi utama" className="flex-1 overflow-y-auto px-3 py-3">
        {/* Tombol Beranda selalu di paling atas */}
        <button
          type="button"
          aria-current={activeTab === 'HOME' ? 'page' : undefined}
          onClick={() => handleSelectNavTab('HOME')}
          className={`mb-3 flex min-h-[40px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${
            activeTab === 'HOME'
              ? 'bg-[#ECFDF3] text-[#15803D] ring-1 ring-[#86EFAC]/80'
              : 'text-[#344054] hover:bg-[#F2F4F7]'
          }`}
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
              activeTab === 'HOME'
                ? 'bg-[#15803D] text-white'
                : 'bg-[#F2F4F7] text-[#475467]'
            }`}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
              <path d="M12 3.17 3 10.5V20a1 1 0 0 0 1 1h5v-6h6v6h5a1 1 0 0 0 1-1v-9.5L12 3.17Z" />
            </svg>
          </span>
          <span>Beranda</span>
        </button>

        <div className="space-y-4">
          {groupedNavSections.map(({ group, items }) => (
            <div key={group}>
              <div className="mb-1.5 px-2 text-[11px] font-semibold tracking-wide text-[#667085] uppercase">
                {group}
              </div>
              <div className="flex flex-col gap-0.5">
                {items.map((item) => {
                  const active = activeTab === item.id;
                  const showUnread = item.id === 'CHAT' && unreadChatCount > 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => handleSelectNavTab(item.id)}
                      className={`flex min-h-[40px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[13.5px] transition ${
                        active
                          ? 'bg-[#ECFDF3] font-semibold text-[#15803D] ring-1 ring-[#86EFAC]/80'
                          : 'font-medium text-[#344054] hover:bg-[#F2F4F7] hover:text-[#101828]'
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          active
                            ? 'bg-[#15803D] text-white'
                            : 'bg-[#F2F4F7] text-[#475467]'
                        }`}
                      >
                        {item.stepNo ? (
                          <span className="text-xs font-bold">{item.stepNo}</span>
                        ) : (
                          renderMenuIcon(item.id)
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>

                      {item.id === 'STAGING' && stagingGroups.length > 0 && (
                        <span className="rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-semibold text-[#C2410C] tabular-nums">
                          {stagingGroups.length}
                        </span>
                      )}
                      {item.id === 'LIVE' && (
                        <span className="flex items-center gap-1 rounded-full bg-[#ECFDF3] px-2 py-0.5 text-[10.5px] font-semibold text-[#15803D]">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#16A34A]" />
                          TV
                        </span>
                      )}
                      {(item.id === 'SHUFFLE' || item.id === 'EYE') &&
                        pendingPullRequestList.length > 0 && (
                          <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#B45309] tabular-nums">
                            {pendingPullRequestList.length}
                          </span>
                        )}
                      {showUnread && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#DC2626] px-1.5 text-[10.5px] font-semibold text-white tabular-nums">
                          {unreadChatCount > 99 ? '99+' : unreadChatCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </nav>

      {/* Sidebar Footer: Tema (Admin), Pratinjau Peran (Admin), & Akun */}
      <div className="shrink-0 space-y-2 border-t border-[#E4E7EC] bg-[#F9FAFB] p-3">
        {realRole === 'admin' && !adminRolePreview && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E4E7EC] bg-white px-2.5 py-1.5">
            <label
              htmlFor={isDrawer ? 'drawer-theme-select' : 'sidebar-theme-select'}
              className="flex items-center gap-1.5 text-xs font-medium text-[#344054]"
            >
              <ThemeIcon theme={activeTheme} className="h-3.5 w-3.5" />
              <span>Tema</span>
            </label>
            <select
              id={isDrawer ? 'drawer-theme-select' : 'sidebar-theme-select'}
              value={activeTheme}
              onChange={(e) => changeAppTheme(e.target.value as AppThemeId)}
              className="max-w-[130px] rounded-lg border border-[#D0D5DD] bg-[#F9FAFB] px-2 py-1 text-xs font-medium text-[#101828] focus:border-[#15803D] focus:outline-none"
            >
              {APP_THEMES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {realRole === 'admin' && (
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-2">
            <div className="mb-1.5 text-[11px] font-medium text-[#667085]">
              Lihat sebagai peran
            </div>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  { id: 'admin', label: 'Admin' },
                  { id: 'operator', label: 'Operator' },
                  { id: 'spv_qa_prod', label: 'SPV / QA' },
                  { id: 'ppic', label: 'PPIC' },
                ] as const
              ).map((opt) => {
                const active = effectiveRole === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setAdminRolePreview(opt.id === 'admin' ? null : opt.id);
                      setSidebarOpen(false);
                    }}
                    className={`min-h-[28px] cursor-pointer rounded-lg px-1.5 text-[11px] font-semibold transition ${
                      active
                        ? 'bg-[#101828] text-white'
                        : 'bg-[#F2F4F7] text-[#344054] hover:bg-[#E4E7EC]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[#101828]">
              {userDisplayName || session?.user?.email?.split('@')[0] || 'User'}
            </div>
            <div className="truncate text-[11px] text-[#667085]">
              {getRoleDisplayLabel(effectiveRole)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setSidebarOpen(false);
              handleLogout();
            }}
            className="min-h-[32px] shrink-0 cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-semibold text-[#344054] transition hover:border-[#FDA29B] hover:bg-[#FEF3F2] hover:text-[#B42318]"
          >
            Keluar
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div
      className="flex h-dvh w-screen overflow-hidden text-[#101828]"
      style={{ backgroundColor: themeCfg.appBgTint }}
    >
      {/* OVERLAY TEMA GLOBAL HALUS (Hanya saat Admin aktifkan tema musiman) */}
      <ThemeAmbientOverlay theme={activeTheme} subtle />
      {/* MASKOT TEMA POJOK KANAN BAWAH (Hanya tampil di Beranda desktop agar tidak menutupi tombol aksi) */}
      {activeTab === 'HOME' && (
        <div className="hidden lg:block">
          <InteractiveThemeBuddy theme={activeTheme} />
        </div>
      )}

      {/* INITIAL LOADING ONLY */}
      {initialLoading && pallets.length === 0 && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-2.5 bg-white/90"
        >
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-[#15803D] border-t-transparent" />
          <span className="text-sm font-medium text-[#344054]">
            Memuat data gudang...
          </span>
        </div>
      )}

      {/* DESKTOP PERSISTENT LEFT SIDEBAR (>= 1024px) */}
      <aside
        aria-label="Navigasi samping desktop"
        className="hidden lg:flex lg:w-[252px] lg:shrink-0 lg:flex-col border-r border-[#E4E7EC] bg-white"
      >
        {renderSidebarNavContent(false)}
      </aside>

      {/* MOBILE / TABLET SLIDE-OVER DRAWER (< 1024px) */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Tutup menu navigasi"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 bg-[#101828]/40 backdrop-blur-[1px]"
          />
          <aside
            aria-label="Menu Navigasi Utama"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-[#E4E7EC] bg-white shadow-2xl"
          >
            {renderSidebarNavContent(true)}
          </aside>
        </div>
      )}

      {/* TOAST NOTIFICATION (NON-BLOCKING) */}
      {toast && (
        <div
          role="alert"
          className={`fixed top-15 left-1/2 z-50 flex w-[calc(100%-32px)] max-w-[400px] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border bg-white px-4 py-3 shadow-lg ${
            toast.type === 'error'
              ? 'border-[#FDA29B]'
              : toast.type === 'ok'
              ? 'border-[#86EFAC]'
              : 'border-[#D0D5DD]'
          }`}
        >
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
              toast.type === 'error'
                ? 'bg-[#FEF3F2] text-[#B42318]'
                : toast.type === 'ok'
                ? 'bg-[#ECFDF3] text-[#15803D]'
                : 'bg-[#F2F4F7] text-[#344054]'
            }`}
          >
            {toast.type === 'error' ? '!' : '✓'}
          </div>
          <div className="min-w-0 flex-1">
            <p
              className={`m-0 text-xs font-semibold ${
                toast.type === 'error' ? 'text-[#B42318]' : 'text-[#101828]'
              }`}
            >
              {toast.title}
            </p>
            <p className="mt-0.5 mb-0 text-xs text-[#475467]">{toast.message}</p>
          </div>
          <button
            type="button"
            aria-label="Tutup notifikasi"
            onClick={() => setToast(null)}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-xs font-semibold text-[#667085] hover:bg-[#F2F4F7] hover:text-[#101828]"
          >
            ✕
          </button>
        </div>
      )}

      {/* MAIN COLUMN: TOP HEADER + FLEX-1 CONTENT + MOBILE BOTTOM NAV */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* TOP HEADER BAR (52px) */}
        <header
          className={`relative z-40 flex h-[52px] shrink-0 items-center justify-between border-b px-3 sm:px-5 ${
            isLightHeader
              ? 'border-[#E4E7EC] bg-white text-[#101828]'
              : 'text-white'
          }`}
          style={
            !isLightHeader
              ? {
                  backgroundColor: themeCfg.headerBg,
                  borderBottomColor: themeCfg.headerBorder,
                }
              : undefined
          }
        >
          {activeTheme !== 'default' && (
            <div className="pointer-events-none absolute right-0 -bottom-2.5 left-0 z-30">
              <ThemeHeaderAccent theme={activeTheme} />
            </div>
          )}

          {/* Kiri: Hamburger (Mobile) + Judul Halaman + Status Live */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
              className={`relative flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl transition lg:hidden ${
                isLightHeader
                  ? 'text-[#344054] hover:bg-[#F2F4F7]'
                  : 'text-white hover:bg-white/10'
              }`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current">
                <path d="M3 6h18v2H3V6Zm0 5h18v2H3v-2Zm0 5h18v2H3v-2Z" />
              </svg>
              {unreadChatCount > 0 && (
                <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-[#DC2626] ring-2 ring-white" />
              )}
            </button>

            <div className="flex min-w-0 items-center gap-2">
              {activeTheme !== 'default' && (
                <button
                  type="button"
                  aria-label={`Tema ${themeCfg.label}`}
                  title={`Tema ${themeCfg.label}`}
                  onClick={() =>
                    showToast(
                      themeCfg.mascotName,
                      themeCfg.mascotQuotes[
                        Math.floor(Math.random() * themeCfg.mascotQuotes.length)
                      ],
                      'info'
                    )
                  }
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition hover:bg-white/15"
                >
                  <ThemeIcon theme={activeTheme} className="h-4 w-4" />
                </button>
              )}
              <span className="truncate text-sm font-semibold tracking-tight sm:text-base">
                {formatTabLabel(activeTab)}
              </span>
              <span
                title={
                  pendingSyncCount > 0
                    ? `Menyimpan ${pendingSyncCount} perubahan ke server`
                    : realtimeConnected
                    ? 'Tersambung live'
                    : 'Sinkronisasi standar'
                }
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  pendingSyncCount > 0
                    ? 'bg-[#FEF3C7] text-[#B45309]'
                    : realtimeConnected
                    ? 'bg-[#ECFDF3] text-[#15803D]'
                    : 'bg-[#F2F4F7] text-[#475467]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    pendingSyncCount > 0
                      ? 'bg-[#D97706]'
                      : realtimeConnected
                      ? 'bg-[#16A34A]'
                      : 'bg-[#98A2B3]'
                  }`}
                />
                {pendingSyncCount > 0 ? 'Menyimpan' : 'Live'}
              </span>
            </div>
          </div>

          {/* Kanan: Badge Pratinjau Admin + Panduan Singkat (?) + Chat + Logout */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {realRole === 'admin' && adminRolePreview && (
              <button
                type="button"
                onClick={() => setAdminRolePreview(null)}
                title="Kembali ke tampilan Admin"
                className="cursor-pointer rounded-lg bg-[#7E22CE] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#6B21A8]"
              >
                Mode {getRoleDisplayLabel(adminRolePreview)} ✕
              </button>
            )}

            {/* Tombol Panduan Kontekstual 1-Klik (Recognition over Recall) */}
            <div ref={guideMenuRef} className="relative">
              <button
                type="button"
                aria-label="Buka panduan cara pakai halaman ini"
                aria-expanded={guideOpen}
                onClick={() => setGuideOpen((v) => !v)}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition ${
                  guideOpen
                    ? 'border-[#15803D] bg-[#ECFDF3] text-[#15803D]'
                    : isLightHeader
                    ? 'border-[#E4E7EC] bg-[#F9FAFB] text-[#344054] hover:border-[#D0D5DD] hover:bg-[#F2F4F7]'
                    : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-full border border-current text-[10px] font-bold">
                  ?
                </span>
                <span className="hidden sm:inline">Panduan</span>
              </button>

              {guideOpen && (
                <div className="absolute top-10 right-0 z-50 w-80 max-w-[90vw] rounded-2xl border border-[#E4E7EC] bg-white p-4 text-[#101828] shadow-xl">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#101828]">
                        Cara Pakai: {activeGuideInfo.title}
                      </div>
                      <p className="mt-0.5 mb-0 text-xs text-[#475467]">
                        {activeGuideInfo.hint}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Tutup panduan"
                      onClick={() => setGuideOpen(false)}
                      className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg text-xs font-semibold text-[#667085] hover:bg-[#F2F4F7]"
                    >
                      ✕
                    </button>
                  </div>
                  <ol className="mt-3 mb-0 space-y-2 pl-0">
                    {activeGuideInfo.steps.map((step, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2.5 text-xs leading-relaxed text-[#344054]"
                      >
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ECFDF3] text-[11px] font-bold text-[#15803D]">
                          {i + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>

            {allowedTabIds.includes('CHAT') && (
              <button
                type="button"
                aria-label="Buka Chat Tim"
                title="Chat Tim"
                onClick={() => handleSelectNavTab('CHAT')}
                className={`relative flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition ${
                  activeTab === 'CHAT'
                    ? 'bg-[#ECFDF3] text-[#15803D] ring-1 ring-[#86EFAC]'
                    : isLightHeader
                    ? 'text-[#344054] hover:bg-[#F2F4F7]'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                  <path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2Zm2 4v2h12V8H6Zm0 4v2h8v-2H6Z" />
                </svg>
                <span className="hidden sm:inline">Chat</span>
                {unreadChatCount > 0 && (
                  <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar dari akun"
              title="Keluar"
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border transition lg:hidden ${
                isLightHeader
                  ? 'border-[#E4E7EC] text-[#475467] hover:border-[#FDA29B] hover:bg-[#FEF3F2] hover:text-[#B42318]'
                  : 'border-white/25 text-white/90 hover:bg-white/15'
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 46 40"
                className="h-3.5 w-3.5 rotate-180 fill-current"
              >
                <path d="M46 20.038c0-.7-.3-1.5-.8-2.1l-16-17c-1.1-1-3.2-1.4-4.4-.3-1.2 1.1-1.2 3.3 0 4.4l11.3 11.9H3c-1.7 0-3 1.3-3 3s1.3 3 3 3h33.1l-11.3 11.9c-1 1-1.2 3.3 0 4.4 1.2 1.1 3.3.8 4.4-.3l16-17c.5-.5.8-1.1.8-1.9z" />
              </svg>
            </button>
          </div>
        </header>

        {/* WORKSPACE AREA (FLEX-1 MIN-H-0: PAS 100% DI ANTARA HEADER & MOBILE BOTTOM BAR) */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* ========================================================================
              BERANDA: RINGKASAN GUDANG & LAUNCHER ALUR KERJA
             ======================================================================== */}
          {activeTab === 'HOME' && (
            <HomeDashboard
              userName={userDisplayName || session?.user?.email?.split('@')[0] || 'Tim Gudang'}
              role={effectiveRole}
              allowedTabIds={allowedTabIds}
              rackFilledCount={rackOnlyPallets.length}
              rackCapacity={700}
              releaseCount={releaseRackCount}
              quarantineCount={quarantineRackCount}
              stagingBatchCount={stagingGroups.length}
              stagingPalletCount={stagingPalletTotal}
              pendingAdminReqCount={pendingAdminReqCount}
              pendingSpvReqCount={pendingSpvReqCount}
              pendingOpReqCount={pendingOpReqCount}
              unreadChatCount={unreadChatCount}
              onNavigate={(tab) => handleSelectNavTab(tab)}
              renderMenuIcon={renderMenuIcon}
            />
          )}

          {/* ========================================================================
              TAB 1: BARANG MASUK (INBOUND - DESAIN BERSIH & PLAYFUL SESUAI REFERENSI)
             ======================================================================== */}
          {activeTab === 'INBOUND' && (() => {
            const targetKey = `${inboundLevel}-${inboundLane}`;
            const targetFilled = rackMap[targetKey]?.filledCount || 0;
            const targetAfter = targetFilled + inboundQty;
            const targetOver = targetAfter > MAX_DEEP;
            const isFront = inboundMode === 'front';

            return (
              <main className="flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#F7F8FA] px-4 py-3">
                <div className="flex w-full max-w-[430px] flex-col items-center">
                  {/* Legacy Monster Button Switch (Depan <-> Belakang) */}
                  <div className="legacy-monster-wrapper">
                    <div className="legacy-machine-container">
                      <input
                        type="checkbox"
                        id="legacy-inbound-toggle"
                        className="legacy-toggle-input"
                        checked={isFront}
                        onChange={(e) => setInboundMode(e.target.checked ? 'front' : 'back')}
                        aria-label={`Pintu ${isFront ? 'Depan' : 'Belakang'}, klik untuk ganti ke ${isFront ? 'Belakang' : 'Depan'}`}
                      />

                      <div className="legacy-lid" aria-hidden="true" />

                      <div className="legacy-monster" aria-hidden="true">
                        <div className="legacy-monster-eye">
                          <div className="legacy-pupil" />
                        </div>
                        <div className="legacy-monster-eye">
                          <div className="legacy-pupil" />
                        </div>
                      </div>

                      <label
                        htmlFor="legacy-inbound-toggle"
                        className="legacy-arm-wrapper"
                        title="Klik untuk ganti pintu Depan atau Belakang"
                      >
                        <div className="legacy-arm" />
                      </label>

                      <div className="legacy-box">
                        <label
                          htmlFor="legacy-inbound-toggle"
                          className="legacy-btn"
                          title={`Klik untuk ganti ke Pintu ${isFront ? 'Belakang' : 'Depan'}`}
                        >
                          <span className="legacy-btn-text-off">Belakang</span>
                          <span className="legacy-btn-text-on">Depan</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Peringatan Duplikat / Penuh */}
                  {(duplicateLocation || targetOver) && (
                    <div
                      role="alert"
                      className="mb-2.5 flex w-full items-center gap-2 rounded-2xl border border-[#FDA29B] bg-[#FEF3F2] px-3.5 py-2 text-xs font-semibold text-[#B42318]"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#DC2626] text-[10px] font-bold text-white">
                        !
                      </span>
                      <span>
                        {duplicateLocation
                          ? `Batch ${inboundBatch.toUpperCase()} sudah ada di ${duplicateLocation}.`
                          : `Rak ${inboundLane}-${inboundLevel} penuh (${targetAfter}/${MAX_DEEP}).`}
                      </span>
                    </div>
                  )}

                  {/* Clean Soft Neumorphic Card */}
                  <form
                    onSubmit={handleProcessInbound}
                    className="flex w-full flex-col gap-4 rounded-[32px] border border-white/80 bg-[#ECECEC] px-6 py-6 shadow-[0_14px_34px_rgba(16,24,40,0.09)] sm:px-7 sm:py-7"
                  >
                    <h1 className="m-0 text-center text-2xl font-black tracking-wide text-[#0F172A]">
                      INBOUND
                    </h1>

                    {/* FIND BATCH */}
                    <div ref={inboundAutocompleteRef} className="relative w-full">
                      <label
                        htmlFor="in-batch"
                        className="mb-1.5 block pl-1 text-[11px] font-extrabold tracking-wider text-[#5B6777] uppercase"
                      >
                        FIND BATCH
                      </label>
                      <input
                        id="in-batch"
                        type="text"
                        value={inboundBatch}
                        onChange={(e) => handleInboundBatchChange(e.target.value)}
                        onFocus={() =>
                          setInboundSuggestionsOpen(inboundBatch.trim().length > 0)
                        }
                        placeholder="Ketikan: TVTC5 001"
                        autoComplete="off"
                        className="h-[52px] w-full rounded-full border border-white bg-[#F3F4F6] px-5 font-mono text-base font-bold text-[#0F172A] shadow-[inset_3px_5px_10px_rgba(0,0,0,0.08),inset_-3px_-3px_8px_rgba(255,255,255,0.95)] placeholder:font-sans placeholder:font-semibold placeholder:text-[#7A8490] focus:ring-2 focus:ring-[#15803D]/50 focus:outline-none"
                      />

                      {inboundSuggestionsOpen && inboundBatch.trim().length > 0 && (
                        <div className="absolute top-full right-0 left-0 z-50 mt-1.5 max-h-44 overflow-y-auto rounded-2xl border border-[#D0D5DD] bg-white py-1 shadow-xl">
                          {inboundSuggestions.length > 0 ? (
                            inboundSuggestions.map((item) => (
                              <button
                                key={item.batch_id}
                                type="button"
                                onClick={() => {
                                  handleInboundBatchChange(item.batch_id);
                                  setInboundSuggestionsOpen(false);
                                }}
                                className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-sm font-semibold text-[#101828] hover:bg-[#ECFDF3]"
                              >
                                <span className="font-mono">{item.batch_id}</span>
                                <span className="text-xs font-medium text-[#667085]">Pilih</span>
                              </button>
                            ))
                          ) : (
                            <div className="px-4 py-2.5 text-xs text-[#667085]">
                              Batch baru (tetap bisa disimpan).
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* QTY PALLET | LEVEL | LANE */}
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label
                          htmlFor="in-qty"
                          className="mb-1.5 block pl-1 text-[11px] font-extrabold tracking-wider text-[#5B6777] uppercase"
                        >
                          QTY PALLET
                        </label>
                        <input
                          id="in-qty"
                          type="number"
                          min={1}
                          max={28}
                          value={inboundQty}
                          onChange={(e) =>
                            setInboundQty(
                              Math.max(1, Math.min(28, Number(e.target.value) || 1))
                            )
                          }
                          className="h-[52px] w-full rounded-full border border-white bg-[#F3F4F6] px-4 text-center text-base font-extrabold text-[#0F172A] tabular-nums shadow-[inset_3px_5px_10px_rgba(0,0,0,0.08),inset_-3px_-3px_8px_rgba(255,255,255,0.95)] focus:ring-2 focus:ring-[#15803D]/50 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="in-level"
                          className="mb-1.5 block pl-1 text-[11px] font-extrabold tracking-wider text-[#5B6777] uppercase"
                        >
                          LEVEL
                        </label>
                        <select
                          id="in-level"
                          value={inboundLevel}
                          onChange={(e) => setInboundLevel(Number(e.target.value))}
                          className="h-[52px] w-full cursor-pointer rounded-full border border-white bg-[#F3F4F6] px-4 text-center text-base font-extrabold text-[#0F172A] shadow-[inset_3px_5px_10px_rgba(0,0,0,0.08),inset_-3px_-3px_8px_rgba(255,255,255,0.95)] focus:ring-2 focus:ring-[#15803D]/50 focus:outline-none"
                        >
                          {LEVELS.map((lv) => (
                            <option key={lv} value={lv}>
                              {lv}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="in-lane"
                          className="mb-1.5 block pl-1 text-[11px] font-extrabold tracking-wider text-[#5B6777] uppercase"
                        >
                          LANE
                        </label>
                        <select
                          id="in-lane"
                          value={inboundLane}
                          onChange={(e) => setInboundLane(e.target.value as LaneId)}
                          className="h-[52px] w-full cursor-pointer rounded-full border border-white bg-[#F3F4F6] px-4 text-center text-base font-extrabold text-[#0F172A] shadow-[inset_3px_5px_10px_rgba(0,0,0,0.08),inset_-3px_-3px_8px_rgba(255,255,255,0.95)] focus:ring-2 focus:ring-[#15803D]/50 focus:outline-none"
                        >
                          <option value="A">A</option>
                          <option value="B">B</option>
                          <option value="C">C</option>
                          <option value="D">D</option>
                          <option value="E">E</option>
                        </select>
                      </div>
                    </div>

                    {/* Subtle 1-line capacity cue */}
                    <div className="flex items-center justify-between px-2 text-[11.5px] font-semibold text-[#5B6777] tabular-nums">
                      <span>
                        Rak {inboundLane}-{inboundLevel}
                      </span>
                      <span className={targetOver ? 'text-[#DC2626]' : 'text-[#15803D]'}>
                        {targetFilled}/{MAX_DEEP} terisi
                      </span>
                    </div>

                    {/* SAVE Primary Pill */}
                    <button
                      type="submit"
                      disabled={!!duplicateLocation || !inboundBatch.trim() || targetOver}
                      className="h-[54px] w-full cursor-pointer rounded-full bg-[#0F172A] text-base font-extrabold tracking-wider text-white shadow-md transition hover:bg-[#1E293B] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      SAVE
                    </button>

                    {/* UNDO & REDO Pastel Pills */}
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={handlePerformUndo}
                        disabled={undoStack.length === 0}
                        className="flex h-[46px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#E5C99B] text-xs font-extrabold tracking-wider text-[#4A3512] shadow-xs transition hover:brightness-95 active:scale-[0.98] disabled:opacity-45"
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                          <path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z" />
                        </svg>
                        UNDO{undoStack.length > 0 ? ` (${undoStack.length})` : ''}
                      </button>
                      <button
                        type="button"
                        onClick={handlePerformRedo}
                        disabled={redoStack.length === 0}
                        className="flex h-[46px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#B4CAEE] text-xs font-extrabold tracking-wider text-[#1E3A5F] shadow-xs transition hover:brightness-95 active:scale-[0.98] disabled:opacity-45"
                      >
                        REDO{redoStack.length > 0 ? ` (${redoStack.length})` : ''}
                        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                          <path d="M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z" />
                        </svg>
                      </button>
                    </div>
                  </form>
                </div>
              </main>
            );
          })()}

      {/* ========================================================================
          TAB 2: PINDAH RAK (SHUFFLE - TERPANDU 2-TAP, ZERO-SCROLL, 0ms LIVE MOVE)
         ======================================================================== */}
      {activeTab === 'SHUFFLE' && (
        <main className="flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA]">
          {/* Control Bar Atas: Desktop 1 baris (50px), Mobile 2 baris presisi tanpa tumpang tindih */}
          <div className="relative flex shrink-0 flex-wrap items-center justify-between border-b border-[#E4E7EC] bg-white px-2.5 py-1 sm:h-[50px] sm:flex-nowrap sm:px-4 sm:py-0">
            <div className="order-2 z-20 flex w-full items-center justify-between gap-1.5 border-t border-[#F2F4F7] pt-1 sm:order-1 sm:w-auto sm:justify-start sm:border-t-0 sm:pt-0">
              <div className="flex items-center gap-1.5">
              {/* Filter Mobil / DC Pill */}
              <div
                ref={dcFilterMenuOpen === 'SHUFFLE' ? dcFilterMenuRef : undefined}
                className="relative"
              >
                <button
                  type="button"
                  aria-label="Filter Mobil DC di Shuffle"
                  aria-expanded={dcFilterMenuOpen === 'SHUFFLE'}
                  onClick={() => {
                    setShuffleHistoryOpen(false);
                    setPullReqDropdown(null);
                    setDcFilterMenuOpen((v) => (v === 'SHUFFLE' ? null : 'SHUFFLE'));
                  }}
                  title="Sorot batch Rilis yang sesuai alokasi DC"
                  className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition ${
                    truckDcFilter !== 'ALL'
                      ? 'border-[#93C5FD] bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'border-[#E4E7EC] bg-[#F9FAFB] text-[#344054] hover:border-[#D0D5DD]'
                  }`}
                >
                  <span>
                    {truckDcFilter === 'ALL'
                      ? 'DC'
                      : truckDcFilter === 'STUFFING'
                      ? 'Export'
                      : truckDcFilter}
                  </span>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 20 20"
                    className="h-3.5 w-3.5 shrink-0 fill-current opacity-70"
                  >
                    <path
                      fillRule="evenodd"
                      d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                      clipRule="evenodd"
                    />
                  </svg>
                </button>
                {dcFilterMenuOpen === 'SHUFFLE' && (
                  <div className="absolute top-10 left-0 z-50 w-40 rounded-xl border border-[#E4E7EC] bg-white p-1.5 shadow-xl">
                    {(
                      [
                        { id: 'ALL', label: 'Semua DC' },
                        { id: 'DC1', label: 'DC 1 (Jakarta)' },
                        { id: 'DC2', label: 'DC 2 (Surabaya)' },
                        { id: 'DC3', label: 'DC 3 (Cikarang)' },
                        { id: 'DD', label: 'DD' },
                        { id: 'STUFFING', label: 'STF / Export' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setTruckDcFilter(opt.id);
                          setDcFilterMenuOpen(null);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                          truckDcFilter === opt.id
                            ? 'bg-[#ECFDF3] font-semibold text-[#15803D]'
                            : 'text-[#344054] hover:bg-[#F2F4F7]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {truckDcFilter === opt.id && <span>✓</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Tombol Riwayat Perpindahan Sesi Ini */}
              <div ref={shuffleHistoryMenuRef} className="relative">
                <button
                  type="button"
                  aria-label="Riwayat perpindahan sesi ini"
                  aria-expanded={shuffleHistoryOpen}
                  onClick={() => {
                    setPullReqDropdown(null);
                    const cutoff = Date.now() - SHUFFLE_HISTORY_TTL_MS;
                    setShuffleMoveHistory((prev) =>
                      prev.filter((item) => item.createdAtMs > cutoff)
                    );
                    setShuffleHistoryOpen((v) => !v);
                  }}
                  title="Riwayat perpindahan 10 menit terakhir & Undo"
                  className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition ${
                    shuffleHistoryOpen
                      ? 'border-[#101828] bg-[#101828] text-white'
                      : shuffleMoveHistory.length > 0
                      ? 'border-[#86EFAC] bg-[#ECFDF3] text-[#15803D]'
                      : 'border-[#E4E7EC] bg-[#F9FAFB] text-[#475467] hover:border-[#D0D5DD]'
                  }`}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
                    <path d="M13 3a9 9 0 1 0 8.95 10h-2.02A7 7 0 1 1 13 5c1.93 0 3.68.79 4.94 2.06L15 10h7V3l-2.64 2.64A8.96 8.96 0 0 0 13 3Zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12Z" />
                  </svg>
                  <span className="hidden sm:inline">Riwayat</span>
                  {shuffleMoveHistory.length > 0 && (
                    <span className="rounded-full bg-[#15803D] px-1.5 text-[10px] font-bold text-white tabular-nums">
                      {shuffleMoveHistory.length}
                    </span>
                  )}
                </button>

                {shuffleHistoryOpen && (
                  <div className="absolute top-10 left-0 z-50 w-[305px] rounded-xl border border-[#D1D5DB] bg-[#FDFDFD] p-2 shadow-xl sm:w-[350px]">
                    <div className="mb-1.5 flex items-center justify-between border-b border-gray-100 px-1.5 pb-1.5">
                      <span className="text-[10.5px] font-black tracking-wide text-[#333333] uppercase">
                        Riwayat 10 Mnt Terakhir ({shuffleMoveHistory.length})
                      </span>
                      <button
                        type="button"
                        aria-label="Tutup riwayat pindah"
                        onClick={() => setShuffleHistoryOpen(false)}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-black text-[#525252] hover:bg-gray-100"
                      >
                        X
                      </button>
                    </div>
                    {shuffleMoveHistory.length === 0 ? (
                      <div className="px-2 py-4 text-center text-xs font-semibold text-[#6B7280]">
                        Belum ada perpindahan batch dalam 10 menit terakhir.
                      </div>
                    ) : (
                      <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
                        {shuffleMoveHistory.map((item) => {
                          const latestActiveId = shuffleMoveHistory.find((h) => !h.undone)?.id;
                          const canUndoThis = !item.undone && item.id === latestActiveId && canShuffle;
                          const targetLaneChar = item.targetKey.includes('-')
                            ? item.targetKey.split('-')[1]?.toUpperCase()
                            : '';
                          const targetSuhu: '25' | '30' | null =
                            targetLaneChar === 'D' || targetLaneChar === 'E'
                              ? '25'
                              : targetLaneChar
                              ? '30'
                              : null;

                          return (
                            <div
                              key={item.id}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                                item.undone
                                  ? 'border-gray-200 bg-gray-50 opacity-70'
                                  : 'border-[#D1D5DB] bg-white'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (targetSuhu) setShuffleSuhu(targetSuhu);
                                  setShuffleHistoryOpen(false);
                                }}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`truncate font-black ${
                                      item.undone ? 'text-gray-500 line-through' : 'text-[#1F2937]'
                                    }`}
                                  >
                                    {item.batchId}
                                  </span>
                                  <span className="shrink-0 rounded bg-[#F3F4F6] px-1 py-0.2 text-[9.5px] font-bold text-[#333333]">
                                    {item.qty} plt
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[10.5px] font-bold text-[#525252]">
                                  {item.originLabel} -&gt; {item.targetLabel} ·{' '}
                                  {item.mode === 'front' ? 'Depan' : 'Belakang'}
                                </div>
                                <div className="font-mono text-[9.5px] text-[#6B7280]">
                                  Jam {item.timeStr}
                                </div>
                              </button>

                              {item.undone ? (
                                <span className="shrink-0 rounded-md bg-gray-200 px-2 py-1 text-[9.5px] font-black text-gray-600 uppercase">
                                  Batal
                                </span>
                              ) : canUndoThis ? (
                                <button
                                  type="button"
                                  onClick={() => handleUndoShuffleMove(item)}
                                  className="min-h-[30px] shrink-0 cursor-pointer rounded-lg bg-[#FEF08A] px-2.5 text-[10.5px] font-black text-[#111827] uppercase ring-1 ring-[#CA8A04]/40 transition hover:bg-[#FDE047]"
                                >
                                  Undo
                                </button>
                              ) : (
                                <span className="shrink-0 rounded-md bg-[#EDF5E3] px-2 py-1 text-[9.5px] font-black text-[#223F0B] uppercase">
                                  OK
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div ref={pullReqDropdown === 'SHUFFLE' ? pullReqMenuRef : undefined} className="relative">
                {pendingPullRequestList.length > 0 && (
                  <>
                    <button
                      type="button"
                      aria-expanded={pullReqDropdown === 'SHUFFLE'}
                      onClick={() => {
                        setShuffleHistoryOpen(false);
                        setPullReqDropdown((v) => (v === 'SHUFFLE' ? null : 'SHUFFLE'));
                      }}
                      title="Daftar request turun (Emas: Admin, Biru: SPV/QA/PROD, Ungu: Operator)"
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[#D0D5DD] bg-white px-2.5 text-[11px] font-bold shadow-2xs transition hover:bg-[#F9FAFB]"
                    >
                      {pendingAdminReqCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[#92400E]">
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-[#F59E0B]">
                            <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                          </svg>
                          {pendingAdminReqCount}
                        </span>
                      )}
                      {pendingSpvReqCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[#1E40AF]">
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-[#2563EB]">
                            <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                          </svg>
                          {pendingSpvReqCount}
                        </span>
                      )}
                      {pendingOpReqCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[#6B21A8]">
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-[#7C3AED]">
                            <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                          </svg>
                          {pendingOpReqCount}
                        </span>
                      )}
                      <span className="hidden text-[#344054] sm:inline">Req</span>
                    </button>

                  {pullReqDropdown === 'SHUFFLE' && (
                    <div className="absolute top-10 left-0 z-50 w-76 rounded-xl border border-[#E4E7EC] bg-white p-2 shadow-xl">
                      <div className="mb-1.5 flex items-center justify-between border-b border-[#EAECF0] px-1.5 pb-1.5 text-[10.5px] font-bold text-[#101828]">
                        <span>Antrean Request Turun</span>
                        <span className="text-[9.5px] font-medium text-[#667085]">
                          Emas:Adm · Biru:SPV · Ungu:Op
                        </span>
                      </div>
                      <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                        {pendingPullRequestList.map((rq) => {
                          const reqTheme = getPullRequestTheme(rq);
                          const loc =
                            allActiveBatches[rq.batch_id.toUpperCase()] ||
                            rq.rack_location ||
                            '-';
                          const mLane = loc.match(/Rak\s+([A-E])-/i);
                          const targetSuhu: '25' | '30' | null = mLane
                            ? ['D', 'E'].includes(mLane[1].toUpperCase())
                              ? '25'
                              : '30'
                            : null;
                          return (
                            <button
                              key={rq.batch_id}
                              type="button"
                              onClick={() => {
                                if (targetSuhu) setShuffleSuhu(targetSuhu);
                                setPullReqDropdown(null);
                              }}
                              className={`flex w-full cursor-pointer items-start justify-between gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition ${reqTheme.rowBorderClass} ${reqTheme.rowBgClass} ${reqTheme.rowHoverClass}`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-mono font-bold text-[#101828]">
                                  {rq.batch_id}
                                </div>
                                <div className="text-[10.5px] font-medium text-[#475467]">
                                  {loc} · {rq.requester_name || rq.requested_by}
                                </div>
                                <div className="truncate text-[10px] text-[#667085]">
                                  {rq.reason_category || rq.destination}
                                  {rq.reason_detail ? `: ${rq.reason_detail}` : ''}
                                </div>
                              </div>
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${reqTheme.solidBgClass} ${reqTheme.solidTextClass}`}
                              >
                                {reqTheme.kind === 'operator'
                                  ? rq.destination.slice(0, 3)
                                  : rq.requester_dept || reqTheme.shortLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
              </div>
              </div>
              <div className="flex items-center gap-2 text-[10.5px] font-medium text-[#667085] sm:hidden">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#16A34A]" /> Rilis
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#EA580C]" /> Karantina
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#DC2626]" /> Hold
                </span>
              </div>
            </div>

            {/* Baris 1 Mobile (Dead-Center switch2 + Kanan SuhuSwitch) & Desktop inline via sm:contents */}
            <div className="order-1 relative flex h-[40px] w-full items-center justify-end sm:contents">
              {/* Legacy .switch2 Door Toggle (Belakang / Depan) */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="pointer-events-auto scale-[0.5] sm:scale-[0.6]">
                  <label
                    htmlFor="legacy-shuffle-door"
                    className="legacy-switch2"
                    aria-label="Pilih Pintu Belakang atau Depan"
                    title={`Pintu ${shuffleMode === 'front' ? 'Depan' : 'Belakang'}, klik untuk ganti`}
                  >
                    <input
                      type="checkbox"
                      id="legacy-shuffle-door"
                      checked={shuffleMode === 'front'}
                      onChange={(e) => setShuffleMode(e.target.checked ? 'front' : 'back')}
                    />
                    <span>Belakang</span>
                    <span>Depan</span>
                  </label>
                </div>
              </div>

              <div className="z-10 flex items-center justify-end sm:order-3">
                <SuhuSwitch value={shuffleSuhu} onChange={setShuffleSuhu} compact />
              </div>
            </div>
          </div>

          {/* Inline 2-Step Guided Cue Bar (Membuat orang baru langsung paham cara 2-tap pindah rak) */}
          <div
            className={`shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-xs transition ${
              selectedShuffleOrigin
                ? 'flex border-[#93C5FD] bg-[#EFF6FF] text-[#1D4ED8]'
                : 'hidden border-[#E4E7EC] bg-[#F9FAFB] text-[#475467] sm:flex'
            }`}
          >
            {selectedShuffleOrigin ? (
              <>
                <span className="min-w-0 truncate font-medium">
                  <strong className="font-mono font-semibold text-[#1E3A8A]">
                    {selectedShuffleOrigin.batch_id}
                  </strong>{' '}
                  <span className="hidden sm:inline">
                    dipilih · Ketuk rak tujuan atau Transit
                  </span>
                  <span className="sm:hidden">· Ketuk tujuan</span>
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {canOpenBatchModal && (
                    <button
                      type="button"
                      onClick={() => {
                        const origin = selectedShuffleOrigin;
                        setSelectedShuffleOrigin(null);
                        openUnifiedBatchModal(
                          origin.batch_id,
                          origin.key === 'staging'
                            ? 'Area Transit'
                            : `Rak ${formatLocLabel(origin.key)}`,
                          canEditBatchDc || canHoldBatch ? 'dc_hold' : 'request'
                        );
                      }}
                      className="min-h-[32px] cursor-pointer rounded-lg bg-[#101828] px-2.5 py-1 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1D2939]"
                    >
                      {canHoldBatch ? 'DC / Hold' : canEditBatchDc ? 'Ubah DC' : 'Request'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedShuffleOrigin(null)}
                    className="min-h-[32px] cursor-pointer rounded-lg border border-[#93C5FD] bg-white px-2.5 py-1 text-xs font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE]"
                  >
                    Batal
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="truncate font-medium">
                  Ketuk rak asal, lalu ketuk rak tujuan atau Transit untuk memindahkan 1 batch.
                </span>
                <span className="hidden shrink-0 items-center gap-3 text-[11px] sm:inline-flex">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#16A34A]" /> Rilis
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#EA580C]" /> Karantina
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#DC2626]" /> Hold
                  </span>
                </span>
              </>
            )}
          </div>

          {/* Grid Rak 5 Level x Lane (Proporsional 1 Layar Penuh, Warna Teduh Nyaman di Mata, Pindah Per-Batch) */}
          {(() => {
            const lanes: LaneId[] =
              shuffleSuhu === '30'
                ? shuffleMode === 'front'
                  ? ['C', 'B', 'A']
                  : ['A', 'B', 'C']
                : shuffleMode === 'front'
                ? ['E', 'D']
                : ['D', 'E'];

            return (
              <div
                className={`grid flex-1 grid-rows-5 gap-1.5 overflow-hidden bg-[#F4F6F8] p-1.5 ${
                  lanes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                {[5, 4, 3, 2, 1].map((lvl) =>
                  lanes.map((lane) => {
                    const key = `${lvl}-${lane}`;
                    const info = rackMap[key];
                    const batch =
                      shuffleMode === 'front' ? info?.frontBatch : info?.backBatch;
                    const batchId = batch ? batch.batch_id : null;
                    const batchQty = batchId
                      ? pallets.filter(
                          (p) => p.batch_id.toUpperCase() === batchId.toUpperCase()
                        ).length
                      : 0;
                    const filledCount = info?.filledCount || 0;
                    const pct = Math.min(
                      100,
                      Math.round((filledCount / MAX_DEEP) * 100)
                    );
                    const gaugeColor =
                      pct >= 100 ? '#B91C1C' : pct >= 75 ? '#B45309' : '#5B8A27';
                    const isSelected = selectedShuffleOrigin?.key === key;
                    const isHold = Boolean(batch?.is_hold);
                    const isRelease =
                      batch &&
                      String(batch.status || '').trim().toLowerCase() === 'release';
                    const prodCode5 = batchId
                      ? batchId.length >= 6
                        ? batchId.substring(1, 6).toUpperCase()
                        : batchId.slice(0, 5).toUpperCase()
                      : '';
                    const batchDestUp = String(batch?.destination || '-')
                      .trim()
                      .toUpperCase();
                    const dcAllocObj =
                      truckDcFilter !== 'ALL' && prodCode5
                        ? ppicAllocationByDcProd[truckDcFilter]?.[prodCode5]
                        : undefined;
                    const dcAllocQty = dcAllocObj?.batches || 0;
                    const dcAllocIb = dcAllocObj?.ib || 0;
                    const hasDcAlloc = dcAllocQty > 0 || dcAllocIb > 0;
                    const relProdTotal = prodCode5
                      ? releaseBatchCountByProduct[prodCode5] || 0
                      : 0;
                    // Barang yang di-HOLD oleh Admin TIDAK PERNAH masuk rekomendasi DC
                    const isDcMatch =
                      truckDcFilter === 'ALL'
                        ? true
                        : Boolean(
                            batch &&
                              !isHold &&
                              isRelease &&
                              (hasDcAlloc || batchDestUp === truckDcFilter)
                          );
                    const displayedDest =
                      truckDcFilter === 'ALL'
                        ? batch?.destination || '-'
                        : isDcMatch
                        ? truckDcFilter
                        : '';
                    const showQuotaNote =
                      truckDcFilter !== 'ALL' && isDcMatch && hasDcAlloc;
                    const frontReq = batchId
                      ? pullRequests[batchId.toUpperCase()]
                      : undefined;
                    const laneReqs = (info?.pallets || [])
                      .map((p) => pullRequests[p.batch_id.toUpperCase()])
                      .filter(Boolean) as PullRequestItem[];
                    const allCardReqs = frontReq ? [frontReq, ...laneReqs] : laneReqs;
                    const hasAdminReq = allCardReqs.some(
                      (r) => getPullRequestRoleKind(r) === 'admin'
                    );
                    const hasSpvReq = allCardReqs.some(
                      (r) => getPullRequestRoleKind(r) === 'spv_qa_prod'
                    );
                    const hasOpReq = allCardReqs.some(
                      (r) => getPullRequestRoleKind(r) === 'operator'
                    );
                    const activeCardReq = frontReq || laneReqs[0];
                    const activeCardTheme = activeCardReq
                      ? getPullRequestTheme(activeCardReq)
                      : null;
                    const hasPullReq = Boolean(activeCardReq);

                    return (
                      <div key={key} className="relative flex min-h-0 flex-1">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          title={
                            hasPullReq && activeCardTheme
                              ? `Request ${activeCardTheme.label}: ${activeCardReq!.batch_id} | Atas Nama: ${
                                  activeCardReq!.requester_name || activeCardReq!.requested_by
                                } | Alasan: ${activeCardReq!.reason_category || '-'}`
                              : showQuotaNote
                              ? `Alokasi PPIC ${truckDcFilter}: ${dcAllocQty} dari ${relProdTotal} batch Release`
                              : undefined
                          }
                          aria-label={`Rak ${lane} Level ${lvl}, ${
                            batch
                              ? `Batch ${batch.batch_id} (${batchQty} palet), tujuan ${batch.destination}, isi lorong ${filledCount} dari 28${
                                  hasPullReq ? ', ada request turun' : ''
                                }`
                              : 'Kosong'
                          }`}
                          onContextMenu={(e) => {
                            if (!batch || !canOpenBatchModal) return;
                            e.preventDefault();
                            openUnifiedBatchModal(
                              batch.batch_id,
                              `Rak ${lane}-${lvl}`,
                              canEditBatchDc || canHoldBatch ? 'dc_hold' : 'request',
                              {
                                destination: String(batch.destination || '-'),
                                status: String(batch.status || 'Quarantine'),
                                isHold,
                                holdReason: String(batch.hold_reason || ''),
                              }
                            );
                          }}
                          onTouchStart={(e) => {
                            if (!batch || !canOpenBatchModal) return;
                            const touch = e.touches[0];
                            shuffleTouchStartRef.current = touch
                              ? { x: touch.clientX, y: touch.clientY }
                              : null;
                            shuffleLongPressFiredRef.current = false;
                            if (shuffleLongPressTimerRef.current) {
                              clearTimeout(shuffleLongPressTimerRef.current);
                            }
                            shuffleLongPressTimerRef.current = setTimeout(() => {
                              shuffleLongPressFiredRef.current = true;
                              setSelectedShuffleOrigin(null);
                              openUnifiedBatchModal(
                                batch.batch_id,
                                `Rak ${lane}-${lvl}`,
                                canEditBatchDc || canHoldBatch ? 'dc_hold' : 'request',
                                {
                                  destination: String(batch.destination || '-'),
                                  status: String(batch.status || 'Quarantine'),
                                  isHold,
                                  holdReason: String(batch.hold_reason || ''),
                                }
                              );
                            }, 450);
                          }}
                          onTouchMove={(e) => {
                            if (!shuffleLongPressTimerRef.current || !shuffleTouchStartRef.current) return;
                            const touch = e.touches[0];
                            if (!touch) return;
                            const dx = Math.abs(touch.clientX - shuffleTouchStartRef.current.x);
                            const dy = Math.abs(touch.clientY - shuffleTouchStartRef.current.y);
                            if (dx > 10 || dy > 10) {
                              clearTimeout(shuffleLongPressTimerRef.current);
                              shuffleLongPressTimerRef.current = null;
                            }
                          }}
                          onTouchEnd={() => {
                            if (shuffleLongPressTimerRef.current) {
                              clearTimeout(shuffleLongPressTimerRef.current);
                              shuffleLongPressTimerRef.current = null;
                            }
                          }}
                          onTouchCancel={() => {
                            if (shuffleLongPressTimerRef.current) {
                              clearTimeout(shuffleLongPressTimerRef.current);
                              shuffleLongPressTimerRef.current = null;
                            }
                          }}
                          onClick={() => {
                            if (shuffleLongPressFiredRef.current) {
                              shuffleLongPressFiredRef.current = false;
                              return;
                            }
                            if (!selectedShuffleOrigin) {
                              if (!batchId) return;
                              setSelectedShuffleOrigin({ key, batch_id: batchId });
                            } else {
                              if (selectedShuffleOrigin.key === key) {
                                setSelectedShuffleOrigin(null);
                              } else {
                                handleExecuteMove(
                                  selectedShuffleOrigin.batch_id,
                                  selectedShuffleOrigin.key,
                                  key
                                );
                              }
                            }
                          }}
                          className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-xl p-1.5 text-center transition ${
                            isSelected
                              ? 'z-10 scale-[0.98] border-2 border-[#2563EB] bg-[#EFF6FF] text-[#101828] shadow-sm ring-2 ring-[#93C5FD]'
                              : batch
                              ? isHold
                                ? 'border border-[#FCA5A5] border-l-4 border-l-[#DC2626] bg-[#FEF2F2] text-[#101828] hover:bg-[#FEE2E2]'
                                : isRelease
                                ? 'border border-[#A7F3D0] border-l-4 border-l-[#16A34A] bg-[#ECFDF3] text-[#101828] hover:bg-[#DCFCE7]'
                                : 'border border-[#FED7AA] border-l-4 border-l-[#EA580C] bg-[#FFF7ED] text-[#101828] hover:bg-[#FFEDD5]'
                              : selectedShuffleOrigin
                              ? 'border-2 border-dashed border-[#86EFAC] bg-[#FCFFFD] text-[#15803D] hover:bg-[#ECFDF3]'
                              : 'border border-dashed border-[#D0D5DD] bg-white text-[#667085] hover:border-[#98A2B3]'
                          } ${
                            truckDcFilter !== 'ALL' && batch && !isDcMatch && !isSelected
                              ? 'opacity-40'
                              : truckDcFilter !== 'ALL' && isDcMatch && !isSelected
                              ? 'ring-2 ring-[#2563EB]/75'
                              : ''
                          } ${
                            recentlyMovedKey === key && !isSelected
                              ? 'ring-2 ring-[#2563EB] shadow-md'
                              : hasAdminReq && !isSelected
                              ? PULL_REQUEST_THEMES.admin.ringClass
                              : hasSpvReq && !isSelected
                              ? PULL_REQUEST_THEMES.spv_qa_prod.ringClass
                              : hasOpReq && !isSelected
                              ? PULL_REQUEST_THEMES.operator.ringClass
                              : ''
                          } ${
                            filledCount >= MAX_DEEP && !isSelected
                              ? 'shadow-[inset_0_0_0_2px_#DC2626]'
                              : ''
                          }`}
                        >
                          <span className="absolute top-1 left-2 text-xs font-bold text-[#344054] sm:text-sm">
                            {lane}-{lvl}
                          </span>

                          {recentlyMovedKey === key && (
                            <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-[#2563EB] px-1.5 py-0.5 text-[9px] font-semibold text-white shadow-xs">
                              Baru
                            </span>
                          )}

                          <span className="absolute top-1 right-1.5 flex items-center gap-1">
                            {hasAdminReq && (
                              <span
                                title="Request turun dari Admin (Emas)"
                                className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[#F59E0B] bg-[#FFFBEB]"
                              >
                                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-[#F59E0B]">
                                  <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                                </svg>
                              </span>
                            )}
                            {hasSpvReq && (
                              <span
                                title="Request turun dari SPV / QA / PROD (Biru)"
                                className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[#3B82F6] bg-[#EFF6FF]"
                              >
                                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-[#2563EB]">
                                  <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                                </svg>
                              </span>
                            )}
                            {hasOpReq && (
                              <span
                                title="Request turun dari Operator Muat (Ungu)"
                                className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[#8B5CF6] bg-[#F5F3FF]"
                              >
                                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-[#7C3AED]">
                                  <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                                </svg>
                              </span>
                            )}
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                                batch
                                  ? isRelease
                                    ? 'bg-[#D1FADF] text-[#15803D]'
                                    : 'bg-[#FFEDD5] text-[#C2410C]'
                                  : 'bg-[#F2F4F7] text-[#667085]'
                              }`}
                            >
                              {filledCount}/28
                            </span>
                          </span>

                          {batch ? (
                            <>
                              <span className="mt-2.5 w-[94%] truncate font-mono text-xs leading-tight font-bold text-[#101828] sm:text-[15px]">
                                {batch.batch_id}
                              </span>
                              <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
                                {isHold && (
                                  <span
                                    title={batch.hold_reason || 'Ditahan oleh Admin'}
                                    className="rounded-md bg-[#DC2626] px-1.5 py-0.2 text-[9.5px] font-black text-white uppercase sm:text-[10px]"
                                  >
                                    HOLD
                                  </span>
                                )}
                                {displayedDest && (
                                  <span
                                    className={`rounded-md border px-1.5 py-0.2 text-[9.5px] font-semibold sm:text-[10.5px] ${getDestBadgeClasses(
                                      displayedDest
                                    )}`}
                                  >
                                    {displayedDest}
                                  </span>
                                )}
                                <span className="rounded-md border border-[#E4E7EC] bg-white px-1.5 py-0.2 text-[9.5px] font-semibold text-[#344054] tabular-nums sm:text-[10.5px]">
                                  {batchQty} plt
                                </span>
                                {showQuotaNote && (
                                  <span className="rounded-md bg-[#1D4ED8] px-1.5 py-0.2 text-[9.5px] font-semibold text-white">
                                    {dcAllocIb > 0
                                      ? `${dcAllocIb.toLocaleString('id-ID')} IB`
                                      : relProdTotal > dcAllocQty
                                      ? `Minta ${dcAllocQty}/${relProdTotal}`
                                      : `Alokasi ${dcAllocQty}`}
                                  </span>
                                )}
                              </div>
                            </>
                          ) : (
                            <span className="mt-2 text-xs font-medium">
                              {selectedShuffleOrigin ? '+ Taruh di sini' : 'Kosong'}
                            </span>
                          )}

                          {/* Slim Capacity Bar Bawah (Jauh lebih bersih & mudah dipindai dibanding ring 6.5px) */}
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute right-2 bottom-1 left-2 h-1 overflow-hidden rounded-full bg-black/8"
                          >
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${pct}%`, backgroundColor: gaugeColor }}
                            />
                          </div>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })()}

          {/* Staging Footer / Area Transit */}
          <div className="z-30 flex h-[78px] shrink-0 items-center justify-between border-t border-[#E4E7EC] bg-white px-2 sm:px-3">
            <button
              type="button"
              aria-label="Item transit sebelumnya"
              onClick={() => {
                setStageIdx((prev) => prev - 1);
                setSelectedShuffleOrigin(null);
              }}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-lg font-bold text-[#475467] hover:bg-[#F2F4F7] hover:text-[#101828]"
            >
              ‹
            </button>

            <button
              type="button"
              onClick={() => {
                if (stagingGroups.length === 0 && !selectedShuffleOrigin) return;
                if (!selectedShuffleOrigin) {
                  if (currentStagingItem) {
                    setSelectedShuffleOrigin({
                      key: 'staging',
                      batch_id: currentStagingItem.batch_id,
                    });
                  }
                  return;
                }
                if (selectedShuffleOrigin.key === 'staging') {
                  setSelectedShuffleOrigin(null);
                  return;
                }
                handleExecuteMove(
                  selectedShuffleOrigin.batch_id,
                  selectedShuffleOrigin.key,
                  'staging'
                );
              }}
              className={`mx-2 flex h-[62px] flex-1 cursor-pointer items-center justify-center rounded-xl border-2 border-dashed transition ${
                selectedShuffleOrigin && selectedShuffleOrigin.key !== 'staging'
                  ? 'border-[#15803D] bg-[#ECFDF3] text-[#15803D]'
                  : recentlyMovedKey === 'staging'
                  ? 'border-[#2563EB] bg-[#EFF6FF] ring-2 ring-[#93C5FD]'
                  : 'border-[#D0D5DD] bg-[#F9FAFB] hover:border-[#98A2B3]'
              }`}
            >
              {selectedShuffleOrigin && selectedShuffleOrigin.key !== 'staging' ? (
                <div className="px-3 text-center text-xs font-semibold text-[#15803D] sm:text-sm">
                  Ketuk di sini untuk turunkan <span className="font-mono font-bold">{selectedShuffleOrigin.batch_id}</span> ke Area Transit
                </div>
              ) : currentStagingItem ? (
                <div
                  className={`flex h-[54px] w-[98%] flex-col items-center justify-center gap-0.5 rounded-lg border px-3 text-center ${
                    selectedShuffleOrigin?.key === 'staging'
                      ? 'border-2 border-[#2563EB] bg-[#EFF6FF] text-[#101828]'
                      : String(currentStagingItem.status).toLowerCase() !== 'quarantine'
                      ? 'border-[#A7F3D0] border-l-4 border-l-[#16A34A] bg-[#ECFDF3] text-[#101828]'
                      : 'border-[#FED7AA] border-l-4 border-l-[#EA580C] bg-[#FFF7ED] text-[#101828]'
                  }`}
                >
                  <div className="text-[10.5px] font-medium text-[#475467]">
                    Area Transit ({safeStageIdx + 1}/{stagingGroups.length})
                  </div>
                  <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5">
                    <span className="truncate font-mono text-sm font-bold text-[#101828]">
                      {currentStagingItem.batch_id}
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.2 text-[10px] font-semibold ${getDestBadgeClasses(
                        currentStagingItem.destination
                      )}`}
                    >
                      {currentStagingItem.destination || '-'}
                    </span>
                    <span className="rounded-md border border-[#E4E7EC] bg-white px-1.5 py-0.2 text-[10px] font-semibold text-[#344054] tabular-nums">
                      {currentStagingItem.count} plt
                    </span>
                  </div>
                </div>
              ) : (
                <span className="text-xs font-medium text-[#667085]">
                  Area Transit kosong
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label="Item transit berikutnya"
              onClick={() => {
                setStageIdx((prev) => prev + 1);
                setSelectedShuffleOrigin(null);
              }}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-lg font-bold text-[#475467] hover:bg-[#F2F4F7] hover:text-[#101828]"
            >
              ›
            </button>
          </div>

          {/* Floating Banner "Baru Dipindah" di Atas + Tombol BATALKAN (UNDO 1-Klik, Zero-Scroll Overlay) */}
          {lastMoveBanner && (
            <div
              role="status"
              aria-live="polite"
              className="fixed top-[52px] left-1/2 z-40 flex w-[calc(100%-16px)] max-w-[440px] -translate-x-1/2 items-center justify-between gap-2.5 rounded-xl border border-[#87BD40]/70 bg-[#1F2937] px-3 py-2.5 text-white shadow-xl"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#87BD40]" />
                  <span className="text-[10px] font-black tracking-wider text-[#C5E898] uppercase">
                    Baru Dipindah ({lastMoveBanner.mode === 'front' ? 'Depan' : 'Belakang'})
                  </span>
                </div>
                <div className="mt-0.5 truncate text-xs font-black text-white">
                  {lastMoveBanner.batchId}{' '}
                  <span className="font-bold text-gray-300">
                    ({lastMoveBanner.qty} plt)
                  </span>
                </div>
                <div className="text-[11px] font-bold text-[#FEF08A]">
                  {lastMoveBanner.originLabel} -&gt; {lastMoveBanner.targetLabel}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleUndoShuffleMove(lastMoveBanner)}
                  className="min-h-[36px] cursor-pointer rounded-lg bg-[#FEF08A] px-3 text-xs font-black text-[#111827] uppercase shadow-xs transition hover:bg-[#FDE047] active:scale-95"
                >
                  Batalkan
                </button>
                <button
                  type="button"
                  aria-label="Tutup info baru dipindah"
                  onClick={() => {
                    if (lastMoveTimerRef.current) clearTimeout(lastMoveTimerRef.current);
                    setLastMoveBanner(null);
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-black text-gray-300 hover:bg-white/10 hover:text-white"
                >
                  X
                </button>
              </div>
            </div>
          )}
        </main>
      )}

      {/* ========================================================================
          TAB 3: PETA LORONG 2D (EYE - DEEP 28..1 + 0ms PADATKAN)
         ======================================================================== */}
      {activeTab === 'EYE' && (
        <main className="relative flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA]">
          {/* Eye Controls */}
          <div className="flex shrink-0 flex-col items-center gap-2 border-b border-[#E4E7EC] bg-white px-2.5 py-2 sm:px-4 sm:py-2.5">
            <div className="relative flex w-full items-center justify-between gap-1.5 sm:grid sm:grid-cols-[1fr_auto_1fr]">
              <div className="flex items-center gap-1 justify-self-start">
                <div
                  ref={dcFilterMenuOpen === 'EYE' ? dcFilterMenuRef : undefined}
                  className="relative"
                >
                  <button
                    type="button"
                    aria-label="Filter Mobil DC di EYE"
                    aria-expanded={dcFilterMenuOpen === 'EYE'}
                    onClick={() => {
                      setPullReqDropdown(null);
                      setDcFilterMenuOpen((v) => (v === 'EYE' ? null : 'EYE'));
                    }}
                    title="Pilih mobil tujuan (DC) untuk menyorot batch Release yang masuk alokasi PPIC"
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10.5px] font-black uppercase shadow-xs transition sm:px-3 sm:text-[11px] ${
                      truckDcFilter !== 'ALL'
                        ? 'border-[#1E40AF] bg-[#DBEAFE] text-[#1E3A8A]'
                        : 'border-[#D1D5DB] bg-white text-[#333333] hover:bg-[#F3F4F6]'
                    }`}
                  >
                    <span>
                      {truckDcFilter === 'ALL' ? (
                        <>
                          DC<span className="hidden sm:inline">: Semua</span>
                        </>
                      ) : truckDcFilter === 'STUFFING' ? (
                        'DC: STF'
                      ) : (
                        `DC: ${truckDcFilter}`
                      )}
                    </span>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 20 20"
                      className="h-3.5 w-3.5 shrink-0 fill-current opacity-80"
                    >
                      <path
                        fillRule="evenodd"
                        d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                  {dcFilterMenuOpen === 'EYE' && (
                    <div className="absolute top-10 left-0 z-50 w-36 rounded-xl border border-[#D1D5DB] bg-[#FDFDFD] p-1 shadow-xl">
                      {(
                        [
                          { id: 'ALL', label: 'Semua DC' },
                          { id: 'DC1', label: 'DC 1 (JKT)' },
                          { id: 'DC2', label: 'DC 2 (SBY)' },
                          { id: 'DC3', label: 'DC 3 (CKR)' },
                          { id: 'DD', label: 'DD' },
                          { id: 'STUFFING', label: 'STF / Export' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setTruckDcFilter(opt.id);
                            setDcFilterMenuOpen(null);
                          }}
                          className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-bold transition ${
                            truckDcFilter === opt.id
                              ? 'bg-[#333333] text-white'
                              : 'text-[#333333] hover:bg-[#EDF5E3]'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {truckDcFilter === opt.id && <span className="text-[10px]">OK</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div ref={pullReqDropdown === 'EYE' ? pullReqMenuRef : undefined} className="relative">
                {pendingPullRequestList.length > 0 && (
                  <>
                    <button
                      type="button"
                      aria-expanded={pullReqDropdown === 'EYE'}
                      onClick={() =>
                        setPullReqDropdown((v) => (v === 'EYE' ? null : 'EYE'))
                      }
                      title="Lihat dan lompat ke batch yang diminta turun (Emas: Admin, Biru: SPV, Ungu: Operator)"
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[#D0D5DD] bg-white px-2.5 text-[11px] font-bold shadow-2xs transition hover:bg-[#F9FAFB]"
                    >
                      {pendingAdminReqCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[#92400E]">
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-[#F59E0B]">
                            <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                          </svg>
                          {pendingAdminReqCount}
                        </span>
                      )}
                      {pendingSpvReqCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[#1E40AF]">
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-[#2563EB]">
                            <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                          </svg>
                          {pendingSpvReqCount}
                        </span>
                      )}
                      {pendingOpReqCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[#6B21A8]">
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3 w-3 fill-[#7C3AED]">
                            <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                          </svg>
                          {pendingOpReqCount}
                        </span>
                      )}
                      <span className="hidden text-[#344054] sm:inline">Req</span>
                    </button>

                    {pullReqDropdown === 'EYE' && (
                      <div className="absolute top-10 left-0 z-50 w-76 rounded-xl border border-[#E4E7EC] bg-white p-2 shadow-xl">
                        <div className="mb-1.5 flex items-center justify-between border-b border-[#EAECF0] px-1.5 pb-1.5 text-[10.5px] font-bold text-[#101828]">
                          <span>Klik untuk Cari di Peta 2D</span>
                          <span className="text-[9.5px] font-medium text-[#667085]">
                            Emas:Adm · Biru:SPV · Ungu:Op
                          </span>
                        </div>
                        <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                          {pendingPullRequestList.map((rq) => {
                            const reqTheme = getPullRequestTheme(rq);
                            return (
                              <button
                                key={rq.batch_id}
                                type="button"
                                onClick={() => {
                                  locateBatchInEye2D(rq.batch_id);
                                  setPullReqDropdown(null);
                                }}
                                className={`flex w-full cursor-pointer items-start justify-between gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition ${reqTheme.rowBorderClass} ${reqTheme.rowBgClass} ${reqTheme.rowHoverClass}`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-mono font-bold text-[#101828]">
                                    {rq.batch_id}
                                  </div>
                                  <div className="text-[10.5px] font-medium text-[#475467]">
                                    {allActiveBatches[rq.batch_id.toUpperCase()] ||
                                      rq.rack_location ||
                                      '-'}{' '}
                                    · {rq.requester_name || rq.requested_by}
                                  </div>
                                  <div className="truncate text-[10px] text-[#667085]">
                                    {rq.reason_category || rq.destination}
                                    {rq.reason_detail ? `: ${rq.reason_detail}` : ''}
                                  </div>
                                </div>
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold ${reqTheme.solidBgClass} ${reqTheme.solidTextClass}`}
                                >
                                  Lihat
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
                </div>
              </div>
              <div className="justify-self-center">
                <SuhuSwitch
                  value={eyeSuhu}
                  onChange={setEyeSuhu}
                  showLabelPrefix
                />
              </div>

              {/* Eye Search: Default hanya ikon kaca pembesar, klik untuk membuka input + dropdown selalu turun ke bawah */}
              <div ref={eyeSearchContainerRef} className="relative h-9 w-9 justify-self-end">
                {!eyeSearchExpanded ? (
                  <button
                    type="button"
                    aria-label="Buka pencarian batch"
                    title="Cari Batch"
                    onClick={() => {
                      setEyeSearchExpanded(true);
                      setTimeout(() => eyeSearchInputRef.current?.focus(), 30);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-[#FDFDFD] text-[#333333] transition hover:border-[#333333] hover:bg-[#F3F4F6]"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      className="h-4.5 w-4.5 fill-current"
                    >
                      <path d="M10.5 3a7.5 7.5 0 1 0 4.65 13.38l4.23 4.24a1 1 0 0 0 1.42-1.42l-4.24-4.23A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z" />
                    </svg>
                  </button>
                ) : (
                  <div className="absolute top-0 right-0 z-50 w-60 sm:w-68">
                    <label htmlFor="eye-batch-search" className="sr-only">
                      Cari Batch di EYE
                    </label>
                    <div className="relative flex items-center rounded-lg border-2 border-[#333333] bg-[#FDFDFD] pr-1.5 pl-8 shadow-md">
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        className="pointer-events-none absolute left-2.5 h-4 w-4 fill-[#333333]"
                      >
                        <path d="M10.5 3a7.5 7.5 0 1 0 4.65 13.38l4.23 4.24a1 1 0 0 0 1.42-1.42l-4.24-4.23A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z" />
                      </svg>
                      <input
                        ref={eyeSearchInputRef}
                        id="eye-batch-search"
                        type="text"
                        value={eyeSearchQuery}
                        onChange={(e) => {
                          setEyeSearchQuery(e.target.value);
                          setEyeSearchOpen(e.target.value.trim().length > 0);
                        }}
                        onFocus={() =>
                          setEyeSearchOpen(eyeSearchQuery.trim().length > 0)
                        }
                        placeholder="Cari Batch..."
                        autoComplete="off"
                        className="h-9 w-full bg-transparent text-xs font-bold text-[#333333] focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="Tutup pencarian batch"
                        onClick={() => {
                          setEyeSearchQuery('');
                          setEyeSearchOpen(false);
                          setEyeSearchExpanded(false);
                        }}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs font-bold text-[#525252] hover:bg-gray-100 hover:text-[#333333]"
                      >
                        X
                      </button>
                    </div>

                    {eyeSearchOpen && eyeSearchQuery.trim().length > 0 && (
                      <div className="absolute top-full right-0 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-[#333333] bg-[#FDFDFD] shadow-lg">
                        {eyeSearchMatches.length > 0 ? (
                          eyeSearchMatches.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                locateBatchInEye2D(m);
                                setEyeSearchExpanded(false);
                              }}
                              className="block w-full border-b border-gray-100 px-3.5 py-2.5 text-left text-sm font-bold text-[#333333] hover:bg-[#EDF5E3]"
                            >
                              {m}
                            </button>
                          ))
                        ) : (
                          <div className="px-3.5 py-2.5 text-sm font-bold text-[#525252]">
                            Tidak ditemukan.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Pilihan Level 1 - 5 + Legenda Warna */}
            <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3" role="group" aria-label="Pilih Level">
              <div className="flex items-center gap-1.5">
                {LEVELS.map((lv) => {
                  const active = eyeLevel === lv;
                  const eyeZoneLanes: LaneId[] =
                    eyeSuhu === '30' ? ['C', 'B', 'A'] : ['E', 'D'];
                  const levelReqs = eyeZoneLanes.flatMap((ln) =>
                    (rackMap[`${lv}-${ln}`]?.pallets || [])
                      .map((p) => pullRequests[p.batch_id.toUpperCase()])
                      .filter(Boolean)
                  ) as PullRequestItem[];
                  const levelHasAdmin = levelReqs.some((r) => getPullRequestRoleKind(r) === 'admin');
                  const levelHasSpv = levelReqs.some((r) => getPullRequestRoleKind(r) === 'spv_qa_prod');
                  const levelHasOp = levelReqs.some((r) => getPullRequestRoleKind(r) === 'operator');
                  const levelTopTheme = levelHasAdmin
                    ? PULL_REQUEST_THEMES.admin
                    : levelHasSpv
                    ? PULL_REQUEST_THEMES.spv_qa_prod
                    : levelHasOp
                    ? PULL_REQUEST_THEMES.operator
                    : null;
                  return (
                    <button
                      key={lv}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setEyeLevel(lv)}
                      className={`relative flex h-9 min-w-[44px] cursor-pointer items-center justify-center rounded-xl border px-2.5 text-xs font-semibold transition sm:h-9 sm:min-w-[54px] ${
                        active
                          ? 'border-[#15803D] bg-[#ECFDF3] text-[#15803D] shadow-xs'
                          : 'border-[#E4E7EC] bg-[#F9FAFB] text-[#475467] hover:border-[#D0D5DD] hover:text-[#101828]'
                      }`}
                    >
                      Lv {lv}
                      {levelTopTheme && (
                        <span
                          title={`Ada permintaan turun (${levelTopTheme.label}) di Level ${lv}`}
                          className={`absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full border ${levelTopTheme.pillBorderClass} ${levelTopTheme.pillBgClass}`}
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            className="h-2.5 w-2.5"
                            style={{ fill: levelTopTheme.starFill }}
                          >
                            <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                          </svg>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="hidden items-center gap-3 border-l border-[#E4E7EC] pl-3 text-[11px] font-medium text-[#475467] sm:flex">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#16A34A]" /> Rilis
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#EA580C]" /> Karantina
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#DC2626]" /> Hold
                </span>
              </div>
            </div>
          </div>

          {/* Eye Scroller: BELAKANG -> PADATKAN Buttons (Sesuai Izin can_compact) -> Deep 28..1 -> DEPAN */}
          {(() => {
            const lanes: LaneId[] =
              eyeSuhu === '30' ? ['C', 'B', 'A'] : ['E', 'D'];
            const canCompactInEye = canCompact;

            return (
              <div
                id="eye-scroller"
                className="flex-1 overflow-y-auto bg-[#F4F6F8] px-1.5 pb-5"
              >
                <div className="sticky top-0 z-30 border-b border-[#E4E7EC] bg-[#F7F8FA] py-2 text-center text-xs font-semibold text-[#475467]">
                  Pintu Belakang (Deep 28)
                </div>

                {/* Baris Tombol PADATKAN per Lane */}
                {canCompactInEye ? (
                  <div
                    className={`sticky top-[33px] z-30 grid gap-1.5 bg-[#F7F8FA] py-2 ${
                      lanes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                    }`}
                  >
                    {lanes.map((lane) => (
                      <button
                        key={lane}
                        type="button"
                        onClick={() => handleCompactLane(eyeLevel, lane)}
                        className="min-h-[40px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-white py-2 text-xs font-semibold text-[#344054] shadow-xs transition hover:border-[#15803D] hover:bg-[#ECFDF3] hover:text-[#15803D] sm:text-sm"
                      >
                        Padatkan Lane {lane}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div
                    className={`sticky top-[33px] z-30 grid gap-1.5 bg-[#F7F8FA] py-2 ${
                      lanes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                    }`}
                  >
                    {lanes.map((lane) => (
                      <div
                        key={lane}
                        className="rounded-xl border border-[#E4E7EC] bg-white py-2 text-center text-xs font-semibold text-[#344054] sm:text-sm"
                      >
                        Lane {lane}
                      </div>
                    ))}
                  </div>
                )}

                {/* Grid 28 Deep (Deep 28 di atas -> Deep 1 di bawah) */}
                <div
                  className={`grid gap-1.5 ${
                    lanes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                  }`}
                >
                  {Array.from({ length: MAX_DEEP }, (_, i) => MAX_DEEP - i).map(
                    (d) =>
                      lanes.map((lane) => {
                        const key = `${eyeLevel}-${lane}`;
                        const laneData = rackMap[key];
                        const pal = laneData?.pallets.find(
                          (p) => Number(p.deep) === d
                        );
                        const slotId = `eye-slot-${eyeLevel}-${lane}-${d}`;
                        const isHighlighted = highlightedEyeSlots.has(slotId);
                        const isHold = Boolean(pal?.is_hold);
                        const isRelease =
                          pal &&
                          String(pal.status || '').trim().toLowerCase() === 'release';
                        const prodCode5 = pal
                          ? pal.batch_id.length >= 6
                            ? pal.batch_id.substring(1, 6).toUpperCase()
                            : pal.batch_id.slice(0, 5).toUpperCase()
                          : '';
                        const palDestUp = String(pal?.destination || '-')
                          .trim()
                          .toUpperCase();
                        const dcAllocObj =
                          truckDcFilter !== 'ALL' && prodCode5
                            ? ppicAllocationByDcProd[truckDcFilter]?.[prodCode5]
                            : undefined;
                        const dcAllocQty = dcAllocObj?.batches || 0;
                        const dcAllocIb = dcAllocObj?.ib || 0;
                        const hasDcAlloc = dcAllocQty > 0 || dcAllocIb > 0;
                        const relProdTotal = prodCode5
                          ? releaseBatchCountByProduct[prodCode5] || 0
                          : 0;
                        // Barang yang di-HOLD oleh Admin TIDAK PERNAH masuk rekomendasi DC
                        const isDcMatch =
                          truckDcFilter === 'ALL'
                            ? true
                            : Boolean(
                                pal &&
                                  !isHold &&
                                  isRelease &&
                                  (hasDcAlloc || palDestUp === truckDcFilter)
                              );
                        const displayedDest =
                          truckDcFilter === 'ALL'
                            ? pal?.destination || '-'
                            : isDcMatch
                            ? truckDcFilter
                            : '';
                        const showQuotaNote =
                          truckDcFilter !== 'ALL' && isDcMatch && hasDcAlloc;
                        const slotPullReq = pal
                          ? pullRequests[pal.batch_id.toUpperCase()]
                          : undefined;
                        const slotReqTheme = slotPullReq
                          ? getPullRequestTheme(slotPullReq)
                          : null;

                        const slotClasses = `relative flex h-[56px] w-full flex-col items-center justify-center rounded-xl border text-center transition ${
                          pal
                            ? isHold
                              ? 'border-[#FCA5A5] border-l-4 border-l-[#DC2626] bg-[#FEF2F2] text-[#101828]'
                              : isRelease
                              ? 'border-[#A7F3D0] border-l-4 border-l-[#16A34A] bg-[#ECFDF3] text-[#101828]'
                              : 'border-[#FED7AA] border-l-4 border-l-[#EA580C] bg-[#FFF7ED] text-[#101828]'
                            : 'border-dashed border-[#D0D5DD] bg-white text-[#98A2B3]'
                        } ${
                          truckDcFilter !== 'ALL' && pal && !isDcMatch
                            ? 'opacity-40'
                            : truckDcFilter !== 'ALL' && isDcMatch
                            ? 'ring-2 ring-[#2563EB]/75'
                            : ''
                        } ${slotReqTheme ? slotReqTheme.ringClass : ''} ${
                          pal && canOpenBatchModal
                            ? 'cursor-pointer hover:ring-2 hover:ring-[#2563EB]'
                            : ''
                        } ${isHighlighted ? 'search-highlight' : ''}`;

                        const slotContent = (
                          <>
                            <div className="absolute top-0.5 left-1.5 text-[10px] font-bold text-[#525252]">
                              {d}
                            </div>
                            {slotPullReq && slotReqTheme && (
                              <span
                                aria-label={`Request ${slotReqTheme.label} oleh ${slotPullReq.requester_name || slotPullReq.requested_by}`}
                                className={`absolute top-0.5 right-1 flex h-4 w-4 items-center justify-center rounded-full border ${slotReqTheme.pillBorderClass} ${slotReqTheme.pillBgClass}`}
                              >
                                <svg
                                  aria-hidden="true"
                                  viewBox="0 0 24 24"
                                  className="h-2.5 w-2.5"
                                  style={{
                                    fill: slotReqTheme.starFill,
                                    stroke: slotReqTheme.starStroke,
                                  }}
                                  strokeWidth="1.5"
                                >
                                  <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                                </svg>
                              </span>
                            )}
                            {pal ? (
                              <>
                                <div className="w-[92%] truncate text-[11px] font-black text-[#1F2937] sm:text-sm">
                                  {pal.batch_id}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center justify-center gap-1">
                                  {isHold && (
                                    <span
                                      title={pal.hold_reason || 'Ditahan oleh Admin'}
                                      className="rounded bg-[#DC2626] px-1 text-[8.5px] font-black text-white uppercase sm:text-[9.5px]"
                                    >
                                      HOLD
                                    </span>
                                  )}
                                  {displayedDest && (
                                    <span
                                      className={`rounded border px-1.5 text-[9.5px] font-extrabold uppercase sm:text-[10px] ${getDestBadgeClasses(
                                        displayedDest
                                      )}`}
                                    >
                                      {displayedDest}
                                    </span>
                                  )}
                                  {showQuotaNote && (
                                    <span className="rounded bg-[#1E40AF] px-1 text-[8.5px] font-black text-white sm:text-[9.5px]">
                                      {dcAllocIb > 0
                                        ? `${dcAllocIb.toLocaleString('id-ID')} IB`
                                        : relProdTotal > dcAllocQty
                                        ? `Minta ${dcAllocQty}/${relProdTotal}`
                                        : `Alokasi ${dcAllocQty}`}
                                    </span>
                                  )}
                                </div>
                              </>
                            ) : (
                              <span className="text-xs text-[#9CA3AF]">-</span>
                            )}
                          </>
                        );

                        const slotTitle = slotPullReq && slotReqTheme
                          ? `Request ${slotReqTheme.label}: ${slotPullReq.batch_id} | Atas Nama: ${
                              slotPullReq.requester_name || slotPullReq.requested_by
                            } | Alasan: ${slotPullReq.reason_category || '-'}${
                              slotPullReq.reason_detail ? ` (${slotPullReq.reason_detail})` : ''
                            }`
                          : pal && canOpenBatchModal
                          ? canEditBatchDc && canRequestPullSpv
                            ? `Klik untuk atur DC, Hold, atau Request Turun ${pal.batch_id}`
                            : canEditBatchDc
                            ? `Klik untuk ubah tujuan DC ${pal.batch_id}`
                            : `Klik untuk Request Turun ${pal.batch_id}`
                          : undefined;

                        if (pal && canOpenBatchModal) {
                          return (
                            <div key={slotId} id={slotId} className="relative z-0">
                              <button
                                type="button"
                                title={slotTitle}
                                onClick={() =>
                                  openUnifiedBatchModal(
                                    pal.batch_id,
                                    `Rak ${lane}-${eyeLevel} #${d}`,
                                    undefined,
                                    {
                                      destination: String(pal.destination || '-'),
                                      status: String(pal.status || 'Quarantine'),
                                      isHold,
                                      holdReason: String(pal.hold_reason || ''),
                                    }
                                  )
                                }
                                className={slotClasses}
                              >
                                {slotContent}
                              </button>
                            </div>
                          );
                        }

                        return (
                          <div key={slotId} id={slotId} className="relative z-0">
                            <div title={slotTitle} className={slotClasses}>
                              {slotContent}
                            </div>
                          </div>
                        );
                      })
                  )}
                </div>

                <div className="mt-2.5 border-t border-[#E4E7EC] bg-[#F7F8FA] py-2 text-center text-xs font-semibold text-[#475467]">
                  Pintu Depan (Deep 1)
                </div>
              </div>
            );
          })()}
        </main>
      )}

      {/* ========================================================================
          TAB 4: 3D DIGITAL TWIN (ENVIRONMENT, SHUTTLE, X-RAY, POV, AKSI LIVE)
         ======================================================================== */}
      {activeTab === '3D' && (
        <Warehouse3D
          pallets={pallets}
          allActiveBatches={allActiveBatches}
          palletDesigns={palletDesigns}
          productMappings={productMappings}
          releaseProductNames={releaseProductNamesMap}
          masterCodeNames={masterCodeNamesMap}
          userRole={effectiveRole}
          canRequestPull={canRequestPullSpv}
          christmasMode={christmasMode}
          latestLiveOp={latestLiveOp}
          pullRequests={pullRequests}
          onOpenSpvRequest={
            canRequestPullSpv
              ? (target) =>
                  openUnifiedBatchModal(
                    target.batch_id,
                    target.rack_location,
                    'request',
                    {
                      destination: target.destination,
                      status: target.status,
                    }
                  )
              : undefined
          }
          onMoveBatch={canShuffle ? handleExecuteMove : undefined}
          onCompactLane={canCompact ? handleCompactLane : undefined}
          onJumpToEye={handleJumpToBatchFromChat}
          onSendBatchToChat={
            allowedTabIds.includes('CHAT') ? handleSendBatchToChat : undefined
          }
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

      {/* ========================================================================
          TAB MONITOR MUAT (KHUSUS ADMIN PEMBUAT SURAT JALAN: LIVE & BACA SAJA)
         ======================================================================== */}
      {activeTab === 'MONITOR_MUAT' && (
        <MonitorMuatAdmin
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

      {/* ========================================================================
          TAB SIAP KIRIM (SPV INPUT BATCH SIAP KIRIM + PERINGATAN DUPLIKAT)
         ======================================================================== */}
      {activeTab === 'SIAP_KIRIM' && (
        <SpvReadyShipPanel
          pallets={pallets}
          releaseRefs={releaseRefs}
          masterCodeNames={masterCodeNamesMap}
          currentUserId={session?.user?.id || ''}
          currentUserName={
            userDisplayName || session?.user?.email?.split('@')[0] || 'SPV'
          }
          canWrite={canSpvReadyShip}
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

      {/* ========================================================================
          TAB PPIC (ALOKASI HARIAN PER DC DENGAN AKUMULASI CARRY-OVER OTOMATIS)
         ======================================================================== */}
      {activeTab === 'PPIC' && (
        <PpicAllocationPanel
          pallets={pallets}
          masterCodeNames={masterCodeNamesMap}
          currentUserId={session?.user?.id || ''}
          currentUserName={
            userDisplayName || session?.user?.email?.split('@')[0] || 'PPIC'
          }
          canWrite={canPpicAllocate}
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
          onBatchDestinationUpdated={(batchId, nextDest) => {
            const cleanB = cleanBatchCode(batchId).toUpperCase();
            if (!cleanB) return;
            setPallets((prev) =>
              prev.map((p) =>
                cleanBatchCode(p.batch_id).toUpperCase() === cleanB
                  ? { ...p, destination: nextDest }
                  : p
              )
            );
            setReleaseRefs((prev) =>
              prev.map((r) =>
                cleanBatchCode(r.batch_id).toUpperCase() === cleanB
                  ? { ...r, destination: nextDest }
                  : r
              )
            );
            void fetchPpicAllocations();
          }}
        />
      )}

      {/* ========================================================================
          TAB KEEP MOBIL HARI INI (TERPISAH DARI PESAN MOBIL BESOK)
         ======================================================================== */}
      {activeTab === 'KEEP_MOBIL' && (
        <KeepMobilPanel
          pallets={pallets}
          masterCodeNames={masterCodeNamesMap}
          currentUserId={session?.user?.id || ''}
          currentUserName={
            userDisplayName || session?.user?.email?.split('@')[0] || 'Logistik'
          }
          canWrite={canFleetPlan}
          onGoToOrderMobil={() => handleSelectNavTab('ORDER_MOBIL')}
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

      {/* ========================================================================
          TAB ORDER MOBIL (VISUAL CARGO GAME: BIGMAMA 36 SLOT + TRUK SEWA)
         ======================================================================== */}
      {activeTab === 'ORDER_MOBIL' && (
        <FleetOrderPanel
          pallets={pallets}
          masterCodeNames={masterCodeNamesMap}
          currentUserId={session?.user?.id || ''}
          currentUserName={
            userDisplayName || session?.user?.email?.split('@')[0] || 'Logistik'
          }
          canWrite={canFleetPlan}
          onGoToKeepMobil={() => handleSelectNavTab('KEEP_MOBIL')}
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

      {/* ========================================================================
          TAB 5: LIVE (MONITOR TV BESAR: ANIMASI FORKLIFT & ORANG MUAT REALTIME)
         ======================================================================== */}
      {activeTab === 'LIVE' && (
        <LiveOperationsBoard
          stagingGroups={stagingGroups}
          totalRackFilled={pallets.filter((p) => !isStagingRecord(p)).length}
          totalRackCapacity={700}
          realtimeConnected={realtimeConnected}
          activeTheme={activeTheme}
          christmasMode={christmasMode}
        />
      )}

      {/* ========================================================================
          TAB STAGING: MENU SIMPLE KHUSUS HAPUS BATCH DI AREA STAGING (LAPIS 2)
         ======================================================================== */}
      {activeTab === 'STAGING' && (
        <StagingClearPanel
          pallets={pallets}
          masterCodeNames={masterCodeNamesMap}
          currentUserName={
            userDisplayName || session?.user?.email?.split('@')[0] || 'Operator'
          }
          canClear={canClearStaging}
          onStagingCleared={refreshAllData}
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

      {/* ========================================================================
          TAB 6: MUAT (BUKTI PENGIRIMAN PRODUK, CHECKLIST PALET/ECERAN, & LOG)
         ======================================================================== */}
      {activeTab === 'MUAT' && (
        <MuatModule
          pallets={pallets}
          releaseRefs={releaseRefs}
          currentUserId={session?.user?.id || ''}
          currentUserName={
            userDisplayName || session?.user?.email?.split('@')[0] || 'Operator'
          }
          userRole={effectiveRole}
          canWrite={canMuatWrite}
          canClearStaging={canClearStaging}
          activeTheme={activeTheme}
          pullRequests={pullRequests}
          onTogglePullRequest={canRequestPullMuat ? handleTogglePullRequest : undefined}
          onStagingCleared={refreshAllData}
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

      {/* ========================================================================
          TAB 6: CHAT (WHATSAPP-STYLE MULTI-ROOM CHAT: GRUP, DM, MEDIA, REPLY)
         ======================================================================== */}
      {activeTab === 'CHAT' && (
        <TeamChat
          messages={chatMessages}
          currentUserId={session?.user?.id || ''}
          currentUserName={
            userDisplayName || session?.user?.email?.split('@')[0] || 'User'
          }
          currentUserRole={userRole}
          activeBatches={activeBatchNames}
          allActiveBatches={allActiveBatches}
          realtimeConnected={realtimeConnected}
          loading={chatLoading}
          onSendMessage={handleSendChatMessage}
          onDeleteMessage={handleDeleteChatMessage}
          onJumpToBatch={handleJumpToBatchFromChat}
          initialAttachedBatch={chatDraftBatch}
          onConsumeInitialBatch={() => setChatDraftBatch(null)}
          onToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

      {/* ========================================================================
          TAB DATA (IMPORT EXCEL, 3D PALLET MAPPING, AUTO-SYNC SHEETS)
         ======================================================================== */}
      {activeTab === 'DATA' && (
        <main className="h-full w-full overflow-y-auto bg-[#F7F8FA]">
          <DataHub
            userRole={effectiveRole}
            canAccess={allowedTabIds.includes('DATA')}
            onImportSuccess={refreshAllData}
          />
        </main>
      )}

      {/* ========================================================================
          TAB DATABASE (CUSTOM EXPORT EXCEL SEMUA LOG BERDASARKAN RENTANG TANGGAL)
         ======================================================================== */}
      {activeTab === 'DATABASE' && (
        <DatabaseExportHub
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

      {/* ========================================================================
          TAB ADMIN (MANAJEMEN AKUN, ROLE, MENU & FUNGSI PER AKUN - KHUSUS ADMIN)
         ======================================================================== */}
      {activeTab === 'ADMIN' && (
        <AdminAccessPanel
          currentUserId={session?.user?.id || ''}
          activeTheme={activeTheme}
          onChangeTheme={realRole === 'admin' ? changeAppTheme : undefined}
          onSelfProfileUpdated={loadUserProfile}
          onShowToast={(title, msg, type) => showToast(title, msg, type || 'info')}
        />
      )}

        </div>

        {/* MOBILE BOTTOM NAVIGATION BAR (< 1024px, MAX 5 ITEM SESUAI MATERIAL DESIGN) */}
        <nav
          aria-label="Navigasi bawah"
          className="z-30 grid h-[60px] shrink-0 grid-cols-5 border-t border-[#E4E7EC] bg-white px-1 lg:hidden"
        >
          <button
            type="button"
            aria-current={activeTab === 'HOME' ? 'page' : undefined}
            onClick={() => handleSelectNavTab('HOME')}
            className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-semibold transition ${
              activeTab === 'HOME' ? 'text-[#15803D]' : 'text-[#667085]'
            }`}
          >
            <span
              className={`flex h-7 w-10 items-center justify-center rounded-full ${
                activeTab === 'HOME' ? 'bg-[#ECFDF3]' : ''
              }`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
                <path d="M12 3.17 3 10.5V20a1 1 0 0 0 1 1h5v-6h6v6h5a1 1 0 0 0 1-1v-9.5L12 3.17Z" />
              </svg>
            </span>
            <span>Beranda</span>
          </button>

          {mobileBottomPrimaryTabs.map((tabId) => {
            const active = activeTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleSelectNavTab(tabId)}
                className={`relative flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-semibold transition ${
                  active ? 'text-[#15803D]' : 'text-[#667085]'
                }`}
              >
                <span
                  className={`flex h-7 w-10 items-center justify-center rounded-full ${
                    active ? 'bg-[#ECFDF3]' : ''
                  }`}
                >
                  {renderMenuIcon(tabId)}
                </span>
                <span className="max-w-full truncate px-0.5">{getMenuShortLabel(tabId)}</span>
              </button>
            );
          })}

          <button
            type="button"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(true)}
            className={`relative flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-semibold transition ${
              sidebarOpen ? 'text-[#15803D]' : 'text-[#667085]'
            }`}
          >
            <span
              className={`flex h-7 w-10 items-center justify-center rounded-full ${
                sidebarOpen ? 'bg-[#ECFDF3]' : ''
              }`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current">
                <path d="M4 6h16v2H4V6Zm0 5h16v2H4v-2Zm0 5h16v2H4v-2Z" />
              </svg>
            </span>
            <span>Menu</span>
          </button>
        </nav>
      </div>

      {/* MODAL AKSI BATCH TERPADU (UBAH DC / ADMIN HOLD / REQUEST TURUN SESUAI ROLE) */}
      <PullRequestModal
        target={spvModalTarget}
        existingRequest={
          spvModalTarget
            ? pullRequests[spvModalTarget.batch_id.toUpperCase()] || null
            : null
        }
        defaultRequesterName={userDisplayName}
        userRole={effectiveRole}
        canEditDc={canEditBatchDc}
        canHold={canHoldBatch}
        canRequest={canRequestPullSpv}
        ppicAllocationByDcProd={ppicAllocationByDcProd}
        onSaveDestination={handleSaveBatchDestination}
        onToggleHold={handleToggleBatchHold}
        onClose={() => setSpvModalTarget(null)}
        onSubmit={handleSubmitSpvPullRequest}
        onCancelRequest={handleCancelPullRequest}
      />
    </div>
  );
}
