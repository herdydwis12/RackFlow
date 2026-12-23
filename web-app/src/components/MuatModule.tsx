'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import {
  MUAT_DESTINATIONS,
  VEHICLE_CAPACITY_LIMITS,
  VEHICLE_TYPE_LIST,
  computeRowStats,
  extractProductCode5,
  formatClock,
  generatePalletSlots,
  generatePalletSlotsByRundown,
  matchesDestination,
  type DestKey,
  type LoadingSessionRecord,
  type MuatProductSpec,
  type MuatTableRow,
  type PalletCheckSlot,
  type PpicShipmentRequest,
  type VehicleTypeKey,
  type WarehouseBatchLookup,
} from './muat/types';
import MuatReferencePanel from './muat/MuatReferencePanel';
import MuatHistoryPanel from './muat/MuatHistoryPanel';
import { getPullRequestTheme } from '@/lib/pullRequestStyle';
import DateInputDMY from './DateInputDMY';
import { getThemeConfig, type AppThemeId } from '@/lib/themes';
import { ThemedVehicleIcon } from './SeasonalThemeOverlay';

interface InventoryPalletLite {
  id?: string | number;
  batch_id: string;
  level: number | string;
  lane: string;
  deep: number;
  status: string;
  destination: string;
  is_hold?: boolean;
  hold_reason?: string | null;
}

interface ReleaseRefLite {
  batch_id: string;
  status?: string;
  destination?: string;
  product_name?: string;
}

export interface PullRequestItem {
  id?: string;
  batch_id: string;
  product_code?: string | null;
  destination: string;
  requested_by: string;
  requester_name?: string;
  requester_dept?: string;
  request_source_role?: string;
  reason_category?: string;
  reason_detail?: string | null;
  rack_location?: string | null;
  status: string;
  created_at?: string;
  fulfilled_at?: string | null;
  fulfilled_by?: string | null;
  duration_seconds?: number | null;
}

interface MuatModuleProps {
  pallets: InventoryPalletLite[];
  releaseRefs: ReleaseRefLite[];
  currentUserId: string;
  currentUserName: string;
  userRole: string;
  canWrite?: boolean;
  canClearStaging?: boolean;
  activeTheme?: AppThemeId;
  pullRequests?: Record<string, PullRequestItem>;
  onTogglePullRequest?: (params: {
    batch_id: string;
    product_code: string;
    destination: string;
    rack_location: string;
  }) => void;
  onStagingCleared?: () => Promise<void> | void;
  onShowToast: (title: string, msg: string, type?: 'error' | 'info' | 'ok') => void;
}

type MuatScreen = 'DESTINATION' | 'MAIN' | 'REFERENSI' | 'RIWAYAT';

interface DestMeta {
  noKendaraan: string;
  vehicleType: VehicleTypeKey;
  kirDate: string;
  loadingDate: string;
  noSuratJalan: string;
  noMuatSegel: string;
  adminLogistik: string;
  spvLogistik: string;
  kubikasi: string;
  startTimeIso: string | null;
}

const DRAFT_STORAGE_KEY = 'rackradar_muat_ceklis_draft_v2';
const EXPORT_ONLY_PRODUCT_CODES = new Set(['TDEXP']);

function destKeyToDcBucket(dest: DestKey): 'DC1' | 'DC2' | 'DC3' | 'STUFFING' {
  if (dest === 'JAKARTA') return 'DC1';
  if (dest === 'SURABAYA') return 'DC2';
  if (dest === 'CIKARANG') return 'DC3';
  return 'STUFFING';
}

function normalizeLedgerDcBucket(raw: string): 'DC1' | 'DC2' | 'DC3' | 'STUFFING' {
  const up = String(raw || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim()
    .toUpperCase();
  if (up === 'DC1' || up === 'DC 1' || up.includes('JAKARTA')) return 'DC1';
  if (up === 'DC2' || up === 'DC 2' || up.includes('SURABAYA')) return 'DC2';
  if (up === 'DC3' || up === 'DC 3' || up.includes('CIKARANG')) return 'DC3';
  return 'STUFFING';
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getKirBadgeInfo(kirDate?: string): { tone: 'none' | 'expired' | 'soon' | 'ok'; label: string } {
  if (!kirDate) return { tone: 'none', label: '' };
  const todayMs = new Date(`${getTodayIso()}T00:00:00`).getTime();
  const targetMs = new Date(`${kirDate}T00:00:00`).getTime();
  if (Number.isNaN(targetMs)) return { tone: 'none', label: '' };
  const diffDays = Math.round((targetMs - todayMs) / 86400000);
  if (diffDays < 0) return { tone: 'expired', label: 'KIR EXPIRED' };
  if (diffDays <= 14) return { tone: 'soon', label: `KIR ${diffDays}h` };
  return { tone: 'ok', label: 'KIR OK' };
}

function createEmptyDestMeta(): DestMeta {
  return {
    noKendaraan: '',
    vehicleType: 'CDD',
    kirDate: '',
    loadingDate: getTodayIso(),
    noSuratJalan: '',
    noMuatSegel: '',
    adminLogistik: '',
    spvLogistik: '',
    kubikasi: '',
    startTimeIso: null,
  };
}

function TruckIcon({ className }: { className?: string }) {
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

export default function MuatModule({
  pallets,
  releaseRefs,
  currentUserId,
  currentUserName,
  userRole,
  canWrite,
  canClearStaging,
  activeTheme = 'default',
  pullRequests = {},
  onTogglePullRequest,
  onStagingCleared,
  onShowToast,
}: MuatModuleProps) {
  const canEdit = canWrite !== undefined ? canWrite : userRole === 'admin' || userRole === 'operator';
  const allowClearStaging =
    canClearStaging !== undefined
      ? canClearStaging
      : userRole === 'admin' || userRole === 'operator';
  const themeCfg = getThemeConfig(activeTheme);
  const picName = currentUserName || 'Operator';

  const [screen, setScreen] = useState<MuatScreen>('DESTINATION');
  const [currentDest, setCurrentDest] = useState<DestKey>('JAKARTA');
  const [prevScreenBeforeSub, setPrevScreenBeforeSub] =
    useState<'DESTINATION' | 'MAIN'>('DESTINATION');

  // --- SUPABASE LIVE DATA ---
  const [specs, setSpecs] = useState<MuatProductSpec[]>([]);
  const [pendingSoRows, setPendingSoRows] = useState<
    Array<{
      product_code: string;
      destination: string;
      product_name: string | null;
      remaining_qty_ib: number;
      remaining_qty_ob: number;
      so_count: number;
    }>
  >([]);
  const [ppicRequests, setPpicRequests] = useState<PpicShipmentRequest[]>([]);
  const [ppicLedgerRows, setPpicLedgerRows] = useState<
    Array<{
      destination: string;
      product_code: string;
      entry_type: string;
      delta_ib: number;
    }>
  >([]);
  const [historySessions, setHistorySessions] = useState<LoadingSessionRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [lastSavedSessionId, setLastSavedSessionId] = useState<string | null>(null);

  // Modal Konfirmasi Selesai Muat -> Pilihan Hapus Batch dari Staging (Lapis 1)
  const [finalizeConfirmOpen, setFinalizeConfirmOpen] = useState(false);
  const [clearStagingChecks, setClearStagingChecks] = useState<Record<string, boolean>>({});

  // --- MULTI-DESTINATION DRAFT STATE (Seperti mainRowsByDest di ceklis) ---
  const [rowsByDest, setRowsByDest] = useState<Record<DestKey, MuatTableRow[]>>({
    JAKARTA: [],
    SURABAYA: [],
    CIKARANG: [],
    EXPORT: [],
  });
  const [metaByDest, setMetaByDest] = useState<Record<DestKey, DestMeta>>({
    JAKARTA: createEmptyDestMeta(),
    SURABAYA: createEmptyDestMeta(),
    CIKARANG: createEmptyDestMeta(),
    EXPORT: createEmptyDestMeta(),
  });
  const [nextSeqByDest, setNextSeqByDest] = useState<Record<DestKey, number>>({
    JAKARTA: 1,
    SURABAYA: 1,
    CIKARANG: 1,
    EXPORT: 1,
  });
  const [draftLoaded, setDraftLoaded] = useState(false);

  // --- SIDEBAR KANAN: BATCH RILIS + SWITCH ON/OFF TABEL PPIC & STOCK SO ---
  const [releaseSearch, setReleaseSearch] = useState('');
  const [showQuarantineInRelease, setShowQuarantineInRelease] = useState(false);
  const [showPpicSoPanel, setShowPpicSoPanel] = useState(false);

  // --- MODE EDIT PARSIAL & ZOOM TABEL ---
  const [partialEditMode, setPartialEditMode] = useState(false);
  const [tableZoom, setTableZoom] = useState<number>(0.85);
  const [editingPallet, setEditingPallet] = useState<{
    rowId: string;
    batchId: string;
    palletNo: number;
    plannedOb: number;
    value: number;
  } | null>(null);
  const [editingEceran, setEditingEceran] = useState<{
    rowId: string;
    batchId: string;
    planned: number;
    value: number;
  } | null>(null);
  const [editingRowOb, setEditingRowOb] = useState<{
    rowId: string;
    batchId: string;
    value: number;
  } | null>(null);
  const [editingRowIb, setEditingRowIb] = useState<{
    rowId: string;
    batchId: string;
    productCode: string;
    ibPerOb: number;
    ibPerPallet: number;
    obPerPallet: number;
    kubikasiPerOb: number;
    value: number;
  } | null>(null);

  // --- RESTORE & PERSIST DRAFT LOCALSTORAGE ---
  useEffect(() => {
    if (typeof window === 'undefined' || draftLoaded) return;
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.rowsByDest) {
          setRowsByDest((prev) => ({ ...prev, ...parsed.rowsByDest }));
        }
        if (parsed?.metaByDest) {
          setMetaByDest((prev) => {
            const merged = { ...prev };
            (Object.keys(prev) as DestKey[]).forEach((dk) => {
              if (parsed.metaByDest[dk]) {
                merged[dk] = { ...createEmptyDestMeta(), ...parsed.metaByDest[dk] };
              }
            });
            return merged;
          });
        }
        if (parsed?.nextSeqByDest) {
          setNextSeqByDest((prev) => ({ ...prev, ...parsed.nextSeqByDest }));
        }
      }
    } catch {
      // Abaikan draft rusak
    } finally {
      setDraftLoaded(true);
    }
  }, [draftLoaded]);

  useEffect(() => {
    if (!draftLoaded || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ rowsByDest, metaByDest, nextSeqByDest })
      );
    } catch {
      // Abaikan storage penuh
    }
  }, [draftLoaded, rowsByDest, metaByDest, nextSeqByDest]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditingPallet(null);
        setEditingEceran(null);
        setEditingRowOb(null);
        setEditingRowIb(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);

  // --- FETCH LIVE SUPABASE DATA ---
  const fetchMuatData = useCallback(async () => {
    try {
      const [
        { data: spData },
        { data: soData },
        { data: reqData },
        { data: ledData },
        { data: sessData },
      ] = await Promise.all([
        supabase.from('muat_product_specs').select('*').order('product_code'),
        supabase
          .from('pending_so_summary')
          .select('product_code, destination, product_name, remaining_qty_ib, remaining_qty_ob, so_count')
          .order('product_code'),
        supabase
          .from('ppic_shipment_requests')
          .select('*')
          .eq('is_active', true)
          .order('destination')
          .order('product_code'),
        supabase
          .from('ppic_allocation_ledger')
          .select('destination, product_code, entry_type, delta_ib')
          .limit(4000),
        supabase
          .from('loading_sessions')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(80),
      ]);

      if (spData) setSpecs(spData as MuatProductSpec[]);
      if (soData) setPendingSoRows(soData as any[]);
      if (reqData) setPpicRequests(reqData as PpicShipmentRequest[]);
      if (ledData) setPpicLedgerRows(ledData as any[]);
      if (sessData) setHistorySessions(sessData as LoadingSessionRecord[]);
    } catch {
      // Abaikan sementara jika offline
    }
  }, []);

  useEffect(() => {
    fetchMuatData();

    const ch = supabase
      .channel('realtime_muat_ceklis_v2')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'muat_product_specs' },
        () => fetchMuatData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pending_so_summary' },
        () => fetchMuatData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ppic_shipment_requests' },
        () => fetchMuatData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ppic_allocation_ledger' },
        () => fetchMuatData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'loading_sessions' },
        () => fetchMuatData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [fetchMuatData]);

  // --- COMPUTED LOOKUPS (SPECS, LIVE PENDING SO PER DC, BATCH GUDANG, ALOKASI, PPIC) ---
  const specMap = useMemo(() => {
    const m = new Map<string, MuatProductSpec>();
    specs.forEach((s) => m.set(s.product_code.toUpperCase(), s));
    return m;
  }, [specs]);

  // Peta Stock SO live per kode produk dalam satuan IB (JAKARTA=DC1, SURABAYA=DC2, CIKARANG=DC3)
  const destSoIbMap = useMemo(() => {
    const targetDc =
      currentDest === 'JAKARTA'
        ? 'DC1'
        : currentDest === 'SURABAYA'
        ? 'DC2'
        : currentDest === 'CIKARANG'
        ? 'DC3'
        : null;
    const map = new Map<string, number>();
    pendingSoRows.forEach((row) => {
      const code = String(row.product_code || '').trim().toUpperCase();
      const dc = String(row.destination || '').trim().toUpperCase();
      if (!code) return;
      if (targetDc && dc !== targetDc) return;
      map.set(code, (map.get(code) || 0) + Math.max(0, Number(row.remaining_qty_ib || 0)));
    });
    return map;
  }, [pendingSoRows, currentDest]);

  // Peta Minta PPIC aktif (satuan IB) langsung dari ppic_allocation_ledger untuk destinasi aktif
  const destPpicAllocIbMap = useMemo(() => {
    const targetDc = destKeyToDcBucket(currentDest);
    const map = new Map<string, number>();
    ppicLedgerRows.forEach((row) => {
      const code = String(row.product_code || '')
        .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
        .trim()
        .toUpperCase();
      if (!code) return;
      if (normalizeLedgerDcBucket(row.destination) !== targetDc) return;
      const delta =
        row.entry_type === 'SHIPPED'
          ? -Math.abs(Number(row.delta_ib || 0))
          : Number(row.delta_ib || 0);
      map.set(code, (map.get(code) || 0) + delta);
    });
    const out = new Map<string, number>();
    map.forEach((val, code) => {
      const safe = Math.max(0, Math.round(val));
      if (safe > 0) out.set(code, safe);
    });
    return out;
  }, [ppicLedgerRows, currentDest]);

  // Total IB yang sudah dimasukkan ke tabel aktif per kode produk (agar sisa minta PPIC berkurang live)
  const plannedIbByProdActive = useMemo(() => {
    const map = new Map<string, number>();
    (rowsByDest[currentDest] || []).forEach((r) => {
      const code = r.product_code.toUpperCase();
      const st = computeRowStats(r);
      map.set(code, (map.get(code) || 0) + st.plannedIb);
    });
    return map;
  }, [rowsByDest, currentDest]);

  const warehouseBatches = useMemo<WarehouseBatchLookup[]>(() => {
    const byBatch = new Map<
      string,
      {
        batch_id: string;
        qc_status: string;
        destination: string;
        lanes: Set<string>;
        pallet_count: number;
        isStaging: boolean;
        suhu: string;
        product_name: string;
        is_hold: boolean;
        hold_reason: string | null;
      }
    >();

    for (const p of pallets) {
      const b = String(p.batch_id || '').replace(/\u00A0/g, ' ').trim().toUpperCase();
      if (!b) continue;
      const lvl = String(p.level ?? '').toUpperCase();
      const ln = String(p.lane ?? '').toUpperCase();
      const isStg =
        lvl === '0' || lvl === 'STAGING' || ln === 'STAGING' || Number(p.deep) === 0;

      if (!byBatch.has(b)) {
        byBatch.set(b, {
          batch_id: b,
          qc_status: p.status || 'Quarantine',
          destination: p.destination || '-',
          lanes: new Set(),
          pallet_count: 0,
          isStaging: isStg,
          suhu: ['D', 'E'].includes(ln) ? '25 °C' : '30 °C',
          product_name: '',
          is_hold: Boolean(p.is_hold),
          hold_reason: p.hold_reason || null,
        });
      }
      const entry = byBatch.get(b)!;
      entry.pallet_count += 1;
      if (p.is_hold) {
        entry.is_hold = true;
        if (p.hold_reason) entry.hold_reason = p.hold_reason;
      }
      if (isStg) {
        entry.isStaging = true;
      } else {
        entry.lanes.add(`${ln}-${lvl}`);
        if (['D', 'E'].includes(ln)) entry.suhu = '25 °C';
      }
      if (String(p.status).toLowerCase() === 'quarantine') {
        entry.qc_status = 'Quarantine';
      }
    }

    for (const r of releaseRefs) {
      const b = String(r.batch_id || '').replace(/\u00A0/g, ' ').trim().toUpperCase();
      if (!b) continue;
      if (byBatch.has(b)) {
        const entry = byBatch.get(b)!;
        if (r.product_name && !entry.product_name) entry.product_name = r.product_name;
        if ((!entry.destination || entry.destination === '-') && r.destination) {
          entry.destination = r.destination;
        }
      } else {
        byBatch.set(b, {
          batch_id: b,
          qc_status: r.status || 'Quarantine',
          destination: r.destination || '-',
          lanes: new Set(),
          pallet_count: 0,
          isStaging: false,
          suhu: '30 °C',
          product_name: r.product_name || '',
          is_hold: false,
          hold_reason: null,
        });
      }
    }

    return Array.from(byBatch.values())
      .map((item) => {
        const loc =
          item.pallet_count === 0
            ? 'Referensi Rilis'
            : item.isStaging && item.lanes.size === 0
            ? `Staging (${item.pallet_count} plt)`
            : `Rak ${Array.from(item.lanes).join(', ')} (${item.pallet_count} plt)`;
        return {
          batch_id: item.batch_id,
          product_code: extractProductCode5(item.batch_id),
          product_name: item.product_name,
          qc_status: item.qc_status,
          destination: item.destination || '-',
          rack_location: loc,
          pallet_count: item.pallet_count,
          suhu: item.suhu,
          is_hold: item.is_hold,
          hold_reason: item.hold_reason,
        };
      })
      .sort((a, b) => {
        // Prioritaskan batch yang punya stok fisik di rak/staging & berstatus Release
        const aInRack = a.pallet_count > 0 ? 1 : 0;
        const bInRack = b.pallet_count > 0 ? 1 : 0;
        if (aInRack !== bInRack) return bInRack - aInRack;
        const aRel = a.qc_status.toLowerCase() !== 'quarantine' ? 1 : 0;
        const bRel = b.qc_status.toLowerCase() !== 'quarantine' ? 1 : 0;
        if (aRel !== bRel) return bRel - aRel;
        return a.batch_id.localeCompare(b.batch_id);
      });
  }, [pallets, releaseRefs]);

  // Hitung alokasi OB lintas destinasi dari draft aktif (persis item.allocations di ceklis)
  const allocationsByBatch = useMemo(() => {
    const map: Record<string, Partial<Record<DestKey, number>>> = {};
    (Object.keys(rowsByDest) as DestKey[]).forEach((dest) => {
      (rowsByDest[dest] || []).forEach((r) => {
        const b = r.batch_id.toUpperCase();
        if (!map[b]) map[b] = {};
        map[b][dest] = (map[b][dest] || 0) + r.ob_per_batch;
      });
    });
    return map;
  }, [rowsByDest]);

  // Daftar Batch Rilis (wajib awalan "HT", TDEXP khusus EXPORT, plus live Minta PPIC dalam IB)
  const releaseSidebarItems = useMemo(() => {
    const q = releaseSearch.trim().toUpperCase();
    const isExportDest = currentDest === 'EXPORT';

    return warehouseBatches
      .filter((wb) => {
        const batchUp = wb.batch_id.toUpperCase();
        const prodUp = wb.product_code.toUpperCase();
        // Produk muat reguler selalu diawali "HT"
        if (!batchUp.startsWith('HT')) return false;
        // TDEXP khusus produk EXPORT
        const isExportOnlyProd = EXPORT_ONLY_PRODUCT_CODES.has(prodUp);
        if (isExportOnlyProd && !isExportDest) return false;
        if (isExportDest && !isExportOnlyProd) {
          const dUp = String(wb.destination || '').toUpperCase();
          const hasExportPpic = (destPpicAllocIbMap.get(prodUp) || 0) > 0;
          const isExportDestTag =
            dUp.includes('EXPORT') || dUp.includes('STUFFING') || dUp === 'DD';
          if (!q && !hasExportPpic && !isExportDestTag) return false;
        }

        // Barang yang di-HOLD oleh Admin tidak masuk daftar rekomendasi Batch Rilis
        if (wb.is_hold) return false;

        const isQ = wb.qc_status.toLowerCase() === 'quarantine';
        if (isQ && !showQuarantineInRelease) return false;
        if (!q && wb.pallet_count === 0) return false;
        if (!q) return true;
        return (
          batchUp.includes(q) ||
          prodUp.includes(q) ||
          wb.rack_location.toUpperCase().includes(q) ||
          wb.destination.toUpperCase().includes(q)
        );
      })
      .map((wb) => {
        const codeUpper = wb.product_code.toUpperCase();
        const sp = specMap.get(codeUpper);
        const obPerPallet = sp?.ob_per_pallet || 20;
        const estimatedTotalOb =
          sp?.default_ob_per_batch && sp.default_ob_per_batch > 0
            ? sp.default_ob_per_batch
            : Math.max(1, wb.pallet_count) * obPerPallet;
        const allocs = allocationsByBatch[wb.batch_id.toUpperCase()] || {};
        const allocatedSum = Object.values(allocs).reduce(
          (sum, v) => sum + (Number(v) || 0),
          0
        );
        const remainingOb = Math.max(0, estimatedTotalOb - allocatedSum);
        const liveSoIb = destSoIbMap.has(codeUpper)
          ? destSoIbMap.get(codeUpper)!
          : sp?.so_stock_ib ?? 0;
        const ppicTotalIb = destPpicAllocIbMap.get(codeUpper) || 0;
        const plannedIb = plannedIbByProdActive.get(codeUpper) || 0;
        const ppicRemainingIb = Math.max(0, ppicTotalIb - plannedIb);

        return {
          ...wb,
          spec: sp || null,
          totalOb: estimatedTotalOb,
          remainingOb,
          allocs,
          soStockIb: liveSoIb,
          ppicTotalIb,
          ppicRemainingIb,
        };
      })
      .sort((a, b) => {
        // Prioritaskan produk yang punya Alokasi PPIC aktif untuk destinasi ini
        const aPpic = a.ppicTotalIb > 0 ? 1 : 0;
        const bPpic = b.ppicTotalIb > 0 ? 1 : 0;
        if (aPpic !== bPpic) return bPpic - aPpic;
        return a.batch_id.localeCompare(b.batch_id);
      })
      .slice(0, 80);
  }, [
    warehouseBatches,
    releaseSearch,
    showQuarantineInRelease,
    specMap,
    destSoIbMap,
    destPpicAllocIbMap,
    plannedIbByProdActive,
    allocationsByBatch,
    currentDest,
  ]);

  const activeRows = rowsByDest[currentDest] || [];
  const activeMeta = metaByDest[currentDest] || createEmptyDestMeta();

  // Permintaan PPIC untuk destinasi aktif (dikurangi OB yang sudah dialokasikan ke tabel aktif)
  const activePpicRequests = useMemo(() => {
    const destReqs = ppicRequests.filter((r) =>
      matchesDestination(r.destination, currentDest)
    );

    // Hitung total OB yang sudah dimasukkan di tabel aktif per kode produk & per batch
    const loadedByCode: Record<string, number> = {};
    const loadedByBatch: Record<string, number> = {};
    activeRows.forEach((r) => {
      const code = r.product_code.toUpperCase();
      const b = r.batch_id.toUpperCase();
      loadedByCode[code] = (loadedByCode[code] || 0) + r.ob_per_batch;
      loadedByBatch[b] = (loadedByBatch[b] || 0) + r.ob_per_batch;
    });

    return destReqs.map((req) => {
      const code = req.product_code.toUpperCase();
      const specificBatch = String(req.batch_id || '').trim().toUpperCase();
      const allocated = specificBatch
        ? loadedByBatch[specificBatch] || 0
        : loadedByCode[code] || 0;
      const remaining = Math.max(0, req.requested_ob - allocated);
      const sp = specMap.get(code);
      return {
        ...req,
        remainingOb: remaining,
        allocatedOb: allocated,
        fulfilled: remaining <= 0,
        soStock: sp?.so_stock_ob ?? 0,
      };
    });
  }, [ppicRequests, currentDest, activeRows, specMap]);

  // Progress bar topbar (Permintaan terpenuhi)
  const requestProgress = useMemo(() => {
    const total = activePpicRequests.length;
    const done = activePpicRequests.filter((r) => r.fulfilled).length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { done, total, pct };
  }, [activePpicRequests]);

  // Jumlah kolom palet (minimal 12 persis ceklis, otomatis melebar jika ada batch > 12 palet)
  const palletColumnCount = useMemo(() => {
    let maxNeeded = 12;
    activeRows.forEach((r) => {
      if (r.pallets.length > maxNeeded) maxNeeded = r.pallets.length;
    });
    return maxNeeded;
  }, [activeRows]);

  // Ringkasan footer tabel + total kubikasi m3 dari Master Kode kolom G
  const tableFooterStats = useMemo(() => {
    let totalBatch = activeRows.length;
    let totalJibLoaded = 0;
    let totalJibPlanned = 0;
    let totalObLoaded = 0;
    let totalObPlanned = 0;
    let totalPalletsLoaded = 0;
    let totalCheckedActivities = 0;
    let totalPlannedKubikasiM3 = 0;
    let totalLoadedKubikasiM3 = 0;

    activeRows.forEach((r) => {
      const sp = specMap.get(r.product_code.toUpperCase());
      const effectiveRow: MuatTableRow = {
        ...r,
        kubikasi_per_ob:
          Number(r.kubikasi_per_ob || 0) > 0
            ? Number(r.kubikasi_per_ob)
            : Number(sp?.kubikasi_per_ob || 0),
      };
      const st = computeRowStats(effectiveRow);
      totalJibLoaded += st.loadedIb;
      totalJibPlanned += st.plannedIb;
      totalObLoaded += st.loadedOb;
      totalObPlanned += r.ob_per_batch;
      totalPalletsLoaded += st.checkedPalletsCount;
      totalCheckedActivities += st.checkedPalletsCount + (r.eceran_checked ? 1 : 0);
      totalPlannedKubikasiM3 += st.plannedKubikasiM3;
      totalLoadedKubikasiM3 += st.loadedKubikasiM3;
    });

    const displayKubikasiM3 =
      totalLoadedKubikasiM3 > 0 ? totalLoadedKubikasiM3 : totalPlannedKubikasiM3;

    return {
      totalBatch,
      totalJibLoaded,
      totalJibPlanned,
      totalObLoaded,
      totalObPlanned,
      totalSisaOb: Math.max(0, totalObPlanned - totalObLoaded),
      totalPalletsLoaded,
      totalCheckedActivities,
      totalPlannedKubikasiM3,
      totalLoadedKubikasiM3,
      displayKubikasiM3,
    };
  }, [activeRows, specMap]);

  // Jumlah log tersimpan hari ini per destinasi (untuk badge di Screen 1)
  const todaySavedCountByDest = useMemo(() => {
    const today = getTodayIso();
    const counts: Record<DestKey, number> = {
      JAKARTA: 0,
      SURABAYA: 0,
      CIKARANG: 0,
      EXPORT: 0,
    };
    historySessions.forEach((s) => {
      if (s.loading_date !== today) return;
      MUAT_DESTINATIONS.forEach((d) => {
        if (matchesDestination(s.destination, d.key)) {
          counts[d.key] += 1;
        }
      });
    });
    return counts;
  }, [historySessions]);

  // Tabel gabungan PPIC & Stock SO per produk (Satuan Stock SO & Minta PPIC sama-sama dalam IB)
  const unifiedPpicSoRows = useMemo(() => {
    type UnifiedRow = {
      key: string;
      product_code: string;
      soStockIb: number;
      ppicTotalIb: number;
      ppicRemainingIb: number;
      hasRequest: boolean;
      fulfilled: boolean;
    };

    const result: UnifiedRow[] = [];
    const seenCodes = new Set<string>();
    const isExportDest = currentDest === 'EXPORT';

    // 1. Produk dengan alokasi aktif dari ppic_allocation_ledger tampil paling atas
    const ppicEntries = Array.from(destPpicAllocIbMap.entries()).sort((a, b) => b[1] - a[1]);
    ppicEntries.forEach(([code, ppicIb]) => {
      if (!isExportDest && EXPORT_ONLY_PRODUCT_CODES.has(code)) return;
      const sp = specMap.get(code);
      const liveSoIb = destSoIbMap.has(code)
        ? destSoIbMap.get(code)!
        : sp?.so_stock_ib ?? 0;
      const plannedIb = plannedIbByProdActive.get(code) || 0;
      const remainingIb = Math.max(0, ppicIb - plannedIb);
      seenCodes.add(code);
      result.push({
        key: `ppic-${code}`,
        product_code: code,
        soStockIb: liveSoIb,
        ppicTotalIb: ppicIb,
        ppicRemainingIb: remainingIb,
        hasRequest: true,
        fulfilled: remainingIb <= 0,
      });
    });

    // 2. Produk lain yang memiliki Stock Pending SO aktif (IB) untuk destinasi ini
    const extraSoRows: UnifiedRow[] = [];
    const allSoCodes = new Set<string>();
    specs.forEach((sp) => allSoCodes.add(sp.product_code.toUpperCase()));
    destSoIbMap.forEach((_v, code) => allSoCodes.add(code));

    allSoCodes.forEach((code) => {
      if (seenCodes.has(code)) return;
      if (!isExportDest && EXPORT_ONLY_PRODUCT_CODES.has(code)) return;
      const sp = specMap.get(code);
      const liveSoIb = destSoIbMap.has(code)
        ? destSoIbMap.get(code)!
        : pendingSoRows.length === 0
        ? sp?.so_stock_ib ?? 0
        : 0;
      if (liveSoIb <= 0) return;
      extraSoRows.push({
        key: `so-${code}`,
        product_code: code,
        soStockIb: liveSoIb,
        ppicTotalIb: 0,
        ppicRemainingIb: 0,
        hasRequest: false,
        fulfilled: false,
      });
    });

    extraSoRows.sort((a, b) => b.soStockIb - a.soStockIb);
    result.push(...extraSoRows);

    return result;
  }, [
    destPpicAllocIbMap,
    plannedIbByProdActive,
    specs,
    specMap,
    destSoIbMap,
    pendingSoRows.length,
    currentDest,
  ]);

  // --- LIVE TV SYNC REF (STREAMS ACTIVE LOADING DOCK TO MENU LIVE) ---
  const hasInteractedLiveRef = React.useRef(false);
  const lastLiveActionRef = React.useRef<{
    batchId: string | null;
    productCode: string | null;
    productName: string | null;
    palletNo: number | null;
    text: string;
  }>({
    batchId: null,
    productCode: null,
    productName: null,
    palletNo: null,
    text: 'Siap muat',
  });

  // --- HELPER UPDATE META DESTINASI AKTIF ---
  const updateActiveMeta = (patch: Partial<DestMeta>) => {
    hasInteractedLiveRef.current = true;
    setMetaByDest((prev) => ({
      ...prev,
      [currentDest]: { ...prev[currentDest], ...patch },
    }));
  };

  // Sinkronisasi non-blocking status muat aktif ke tabel live_loading_state (TV LIVE + Admin Monitor Muat)
  useEffect(() => {
    if (!canEdit || !hasInteractedLiveRef.current) return;
    const timer = setTimeout(() => {
      const totalPalletsPlanned = activeRows.reduce(
        (acc, r) => acc + r.pallets.length,
        0
      );
      const ppicTargetOb = activePpicRequests.reduce(
        (acc, req) => acc + Math.max(0, Number(req.requested_ob || 0)),
        0
      );
      const hydratedRowsSnapshot = activeRows.map((r) => {
        const sp = specMap.get(r.product_code.toUpperCase());
        return {
          ...r,
          kubikasi_per_ob:
            Number(r.kubikasi_per_ob || 0) > 0
              ? Number(r.kubikasi_per_ob)
              : Number(sp?.kubikasi_per_ob || 0),
        };
      });
      const itemsSummary = activeRows.slice(0, 12).map((r) => {
        const st = computeRowStats(r);
        return {
          batch_id: r.batch_id,
          product_code: r.product_code,
          ob_loaded: st.loadedOb,
          ob_planned: r.ob_per_batch,
          pallets_loaded: st.checkedPalletsCount,
          pallets_total: r.pallets.length,
          eceran_checked: r.eceran_checked,
        };
      });

      const lastAct = lastLiveActionRef.current;
      const fallbackRow = activeRows[activeRows.length - 1];
      const curBatch = lastAct.batchId || fallbackRow?.batch_id || null;
      const curProd = lastAct.productCode || fallbackRow?.product_code || null;
      const curProdName =
        lastAct.productName ||
        (curProd ? specMap.get(curProd.toUpperCase())?.product_name || curProd : null);

      supabase
        .from('live_loading_state')
        .upsert(
          {
            destination: currentDest,
            is_active: activeRows.length > 0,
            operator_name: picName,
            no_kendaraan: activeMeta.noKendaraan.trim().toUpperCase(),
            vehicle_type: activeMeta.vehicleType || 'CDD',
            kir_date: activeMeta.kirDate || null,
            loading_date: activeMeta.loadingDate || getTodayIso(),
            current_batch_id: curBatch,
            current_product_code: curProd,
            current_product_name: curProdName,
            current_pallet_no: lastAct.palletNo,
            total_batches: activeRows.length,
            total_ob_planned: tableFooterStats.totalObPlanned,
            total_ob_loaded: tableFooterStats.totalObLoaded,
            total_ob_remaining: tableFooterStats.totalSisaOb,
            total_ib_planned: tableFooterStats.totalJibPlanned,
            total_ib_loaded: tableFooterStats.totalJibLoaded,
            total_pallets_planned: totalPalletsPlanned,
            total_pallets_loaded: tableFooterStats.totalPalletsLoaded,
            total_kubikasi: Number(tableFooterStats.displayKubikasiM3.toFixed(3)),
            ppic_target_ob: ppicTargetOb,
            items_summary: itemsSummary,
            rows_snapshot: hydratedRowsSnapshot,
            last_action_text:
              activeRows.length > 0
                ? lastAct.text
                : `Menunggu batch muat (${currentDest})`,
            started_at: activeMeta.startTimeIso || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'destination' }
        )
        .then(() => {});
    }, 220);

    return () => clearTimeout(timer);
  }, [
    canEdit,
    currentDest,
    activeRows,
    activeMeta,
    activePpicRequests,
    tableFooterStats,
    picName,
    specMap,
  ]);

  // --- 1-KLIK LANGSUNG TAMBAH BATCH KE TABEL MUAT (TANPA STEP TAMBAHAN) ---
  const handleQuickAddBatch = (item: (typeof releaseSidebarItems)[number]) => {
    if (!canEdit) {
      onShowToast('Akses Viewer', 'Role Viewer hanya dapat membaca checklist muat.', 'info');
      return;
    }
    const matchingReq = activePpicRequests.find(
      (r) =>
        (r.batch_id && r.batch_id.toUpperCase() === item.batch_id.toUpperCase()) ||
        (!r.batch_id && r.product_code.toUpperCase() === item.product_code.toUpperCase())
    );

    const amountOb = Math.max(
      1,
      item.remainingOb > 0
        ? item.remainingOb
        : matchingReq && matchingReq.remainingOb > 0
        ? matchingReq.remainingOb
        : item.spec?.ob_per_pallet || 20
    );
    const ecerVal = Math.max(0, Number(matchingReq?.eceran || 0));

    const sp = item.spec;
    const ibPerOb = sp?.ib_per_ob ?? 0;
    const ibPerPallet = Math.max(0, Math.round(Number(sp?.ib_per_pallet || 0)));
    const kubikasiPerOb = Math.max(0, Number(sp?.kubikasi_per_ob || 0));
    const obPerPallet =
      ibPerOb > 0 && ibPerPallet > 0
        ? Math.max(1, Math.floor(ibPerPallet / ibPerOb))
        : Math.max(1, sp?.ob_per_pallet ?? 20);
    const suhu = sp?.suhu_pengiriman || item.suhu || '30 °C';

    const initialTotalIb = ibPerOb > 0 ? amountOb * ibPerOb + ecerVal : 0;
    const rundown =
      ibPerOb > 0 && initialTotalIb > 0
        ? generatePalletSlotsByRundown(initialTotalIb, ibPerOb, ibPerPallet, obPerPallet)
        : null;

    const finalOb = rundown ? rundown.totalObUtuh : amountOb;
    const finalEceran = rundown ? rundown.totalRecehIb : ecerVal;
    const finalPallets = rundown
      ? rundown.pallets
      : generatePalletSlots(amountOb, obPerPallet);

    const newRow: MuatTableRow = {
      localId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      product_code: item.product_code,
      batch_id: item.batch_id,
      suhu_pengiriman: suhu,
      ob_per_batch: finalOb,
      ib_per_ob: ibPerOb,
      ob_per_pallet: obPerPallet,
      ib_per_pallet: ibPerPallet,
      kubikasi_per_ob: kubikasiPerOb,
      eceran_planned: finalEceran,
      eceran_loaded: 0,
      eceran_checked: false,
      eceran_checked_at: null,
      eceran_checked_by: null,
      eceran_load_seq: null,
      rack_location: item.rack_location,
      qc_status: item.qc_status,
      so_available: item.soStockIb > 0,
      so_stock_snapshot: item.soStockIb,
      pallets: finalPallets,
    };

    if (!activeMeta.startTimeIso) {
      updateActiveMeta({ startTimeIso: new Date().toISOString() });
    }

    setRowsByDest((prev) => ({
      ...prev,
      [currentDest]: [...(prev[currentDest] || []), newRow],
    }));

    hasInteractedLiveRef.current = true;
    lastLiveActionRef.current = {
      batchId: item.batch_id,
      productCode: item.product_code,
      productName: item.spec?.product_name || item.product_code,
      palletNo: null,
      text: `Menyiapkan ${item.product_code} (${item.batch_id}) ${finalOb} OB`,
    };

    onShowToast(
      'Batch Ditambahkan',
      `${item.batch_id} (${finalOb} OB, ${newRow.pallets.length} palet).`,
      'ok'
    );
  };

  // Simpan edit OB/Batch jika operator ingin menyesuaikan jumlah OB setelah ditambahkan
  const handleSaveRowOb = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRowOb || !canEdit) return;
    const nextOb = Math.max(0, Math.floor(Number(editingRowOb.value) || 0));
    setRowsByDest((prev) => ({
      ...prev,
      [currentDest]: (prev[currentDest] || []).map((r) => {
        if (r.localId !== editingRowOb.rowId) return r;
        const sp = specMap.get(r.product_code.toUpperCase());
        const effIbPerPallet = Number(r.ib_per_pallet || sp?.ib_per_pallet || 0);
        if (r.ib_per_ob > 0) {
          const nextTotalIb = nextOb * r.ib_per_ob + r.eceran_planned;
          const res = generatePalletSlotsByRundown(
            nextTotalIb,
            r.ib_per_ob,
            effIbPerPallet,
            r.ob_per_pallet,
            r.pallets
          );
          return {
            ...r,
            ib_per_pallet: effIbPerPallet,
            ob_per_batch: res.totalObUtuh,
            eceran_planned: res.totalRecehIb,
            pallets: res.pallets,
          };
        }
        return {
          ...r,
          ob_per_batch: nextOb,
          pallets: generatePalletSlots(nextOb, r.ob_per_pallet, r.pallets),
        };
      }),
    }));
    setEditingRowOb(null);
  };

  // Simpan edit Total Qty IB -> otomatis memecah Pallet 1, 2, ... & Eceran dengan rumus ROUNDDOWN Kolom N
  const handleSaveRowIb = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRowIb || !canEdit) return;
    const nextTotalIb = Math.max(0, Math.floor(Number(editingRowIb.value) || 0));
    setRowsByDest((prev) => ({
      ...prev,
      [currentDest]: (prev[currentDest] || []).map((r) => {
        if (r.localId !== editingRowIb.rowId) return r;
        const sp = specMap.get(r.product_code.toUpperCase());
        const effIbPerOb = r.ib_per_ob || sp?.ib_per_ob || 0;
        const effIbPerPallet = Number(r.ib_per_pallet || sp?.ib_per_pallet || 0);
        const effKubikasi = Number(r.kubikasi_per_ob || sp?.kubikasi_per_ob || 0);
        if (effIbPerOb > 0) {
          const res = generatePalletSlotsByRundown(
            nextTotalIb,
            effIbPerOb,
            effIbPerPallet,
            r.ob_per_pallet,
            r.pallets
          );
          return {
            ...r,
            ib_per_ob: effIbPerOb,
            ib_per_pallet: effIbPerPallet,
            kubikasi_per_ob: effKubikasi,
            ob_per_batch: res.totalObUtuh,
            eceran_planned: res.totalRecehIb,
            eceran_checked: res.totalRecehIb === 0 ? false : r.eceran_checked,
            eceran_loaded: res.totalRecehIb === 0 ? 0 : Math.min(r.eceran_loaded, res.totalRecehIb),
            pallets: res.pallets,
          };
        }
        return r;
      }),
    }));
    setEditingRowIb(null);
  };

  // --- HAPUS BARIS DARI TABEL MUAT (OTOMATIS MENGEMBALIKAN ALOKASI & PERMINTAAN) ---
  const handleRemoveRow = (rowId: string) => {
    hasInteractedLiveRef.current = true;
    lastLiveActionRef.current = {
      batchId: null,
      productCode: null,
      productName: null,
      palletNo: null,
      text: `Memperbarui daftar muat ${currentDest}`,
    };
    setRowsByDest((prev) => ({
      ...prev,
      [currentDest]: (prev[currentDest] || []).filter((r) => r.localId !== rowId),
    }));
  };

  // --- KLIK PALET 1, 2, ... (1-KLIK MASUK PENUH ATAU EDIT PARSIAL) ---
  const handleClickPallet = (row: MuatTableRow, slot: PalletCheckSlot) => {
    if (!canEdit) return;
    if (partialEditMode) {
      setEditingPallet({
        rowId: row.localId,
        batchId: row.batch_id,
        palletNo: slot.palletNo,
        plannedOb: slot.plannedOb,
        value: slot.checked ? slot.loadedOb : slot.plannedOb,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    if (!activeMeta.startTimeIso) updateActiveMeta({ startTimeIso: nowIso });

    const willCheck = !slot.checked;
    const seqToAssign = nextSeqByDest[currentDest] || 1;

    setRowsByDest((prev) => ({
      ...prev,
      [currentDest]: (prev[currentDest] || []).map((r) => {
        if (r.localId !== row.localId) return r;
        return {
          ...r,
          pallets: r.pallets.map((p) => {
            if (p.palletNo !== slot.palletNo) return p;
            if (!willCheck) {
              return {
                ...p,
                checked: false,
                loadedOb: 0,
                isPartial: false,
                checkedAt: null,
                checkedBy: null,
                loadSequence: null,
              };
            }
            return {
              ...p,
              checked: true,
              loadedOb: p.plannedOb,
              isPartial: false,
              checkedAt: nowIso,
              checkedBy: picName,
              loadSequence: seqToAssign,
            };
          }),
        };
      }),
    }));

    if (willCheck) {
      setNextSeqByDest((prev) => ({
        ...prev,
        [currentDest]: seqToAssign + 1,
      }));
    }
    hasInteractedLiveRef.current = true;
    lastLiveActionRef.current = {
      batchId: row.batch_id,
      productCode: row.product_code,
      productName: specMap.get(row.product_code.toUpperCase())?.product_name || row.product_code,
      palletNo: slot.palletNo,
      text: willCheck
        ? `Pallet #${slot.palletNo} masuk (${slot.plannedOb} OB) - ${row.product_code}`
        : `Koreksi Pallet #${slot.palletNo} - ${row.product_code}`,
    };
  };

  // --- SIMPAN EDIT PARSIAL PALET (MISAL 20 OB MASUK 10 OB) ---
  const handleSavePartialPallet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPallet || !canEdit) return;

    const nowIso = new Date().toISOString();
    if (!activeMeta.startTimeIso) updateActiveMeta({ startTimeIso: nowIso });

    const clamped = Math.max(0, Math.floor(Number(editingPallet.value) || 0));
    const targetRow = activeRows.find((r) => r.localId === editingPallet.rowId);
    const targetSlot = targetRow?.pallets.find(
      (p) => p.palletNo === editingPallet.palletNo
    );
    const needNewSeq = clamped > 0 && !targetSlot?.loadSequence;
    const seqToAssign = nextSeqByDest[currentDest] || 1;

    setRowsByDest((prev) => ({
      ...prev,
      [currentDest]: (prev[currentDest] || []).map((r) => {
        if (r.localId !== editingPallet.rowId) return r;
        return {
          ...r,
          pallets: r.pallets.map((p) => {
            if (p.palletNo !== editingPallet.palletNo) return p;
            if (clamped === 0) {
              return {
                ...p,
                checked: false,
                loadedOb: 0,
                isPartial: false,
                checkedAt: null,
                checkedBy: null,
                loadSequence: null,
              };
            }
            return {
              ...p,
              checked: true,
              loadedOb: clamped,
              isPartial: clamped !== p.plannedOb,
              checkedAt: p.checkedAt || nowIso,
              checkedBy: picName,
              loadSequence: p.loadSequence || seqToAssign,
            };
          }),
        };
      }),
    }));

    if (needNewSeq) {
      setNextSeqByDest((prev) => ({
        ...prev,
        [currentDest]: seqToAssign + 1,
      }));
    }
    if (targetRow) {
      hasInteractedLiveRef.current = true;
      lastLiveActionRef.current = {
        batchId: targetRow.batch_id,
        productCode: targetRow.product_code,
        productName:
          specMap.get(targetRow.product_code.toUpperCase())?.product_name ||
          targetRow.product_code,
        palletNo: editingPallet.palletNo,
        text: `Pallet #${editingPallet.palletNo} masuk parsial (${clamped} OB) - ${targetRow.product_code}`,
      };
    }
    setEditingPallet(null);
  };

  // --- KLIK ECERAN (STEP 6: CEKLIS ECERAN MASUK + OPSI EDIT) ---
  const handleClickEceran = (row: MuatTableRow) => {
    if (!canEdit) return;
    if (partialEditMode || row.eceran_planned === 0) {
      setEditingEceran({
        rowId: row.localId,
        batchId: row.batch_id,
        planned: row.eceran_planned,
        value: row.eceran_checked ? row.eceran_loaded : row.eceran_planned,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    if (!activeMeta.startTimeIso) updateActiveMeta({ startTimeIso: nowIso });

    const willCheck = !row.eceran_checked;
    const seqToAssign = nextSeqByDest[currentDest] || 1;

    setRowsByDest((prev) => ({
      ...prev,
      [currentDest]: (prev[currentDest] || []).map((r) => {
        if (r.localId !== row.localId) return r;
        if (!willCheck) {
          return {
            ...r,
            eceran_checked: false,
            eceran_loaded: 0,
            eceran_checked_at: null,
            eceran_checked_by: null,
            eceran_load_seq: null,
          };
        }
        return {
          ...r,
          eceran_checked: true,
          eceran_loaded: r.eceran_planned,
          eceran_checked_at: nowIso,
          eceran_checked_by: picName,
          eceran_load_seq: seqToAssign,
        };
      }),
    }));

    if (willCheck) {
      setNextSeqByDest((prev) => ({
        ...prev,
        [currentDest]: seqToAssign + 1,
      }));
    }
    hasInteractedLiveRef.current = true;
    lastLiveActionRef.current = {
      batchId: row.batch_id,
      productCode: row.product_code,
      productName: specMap.get(row.product_code.toUpperCase())?.product_name || row.product_code,
      palletNo: null,
      text: willCheck
        ? `Eceran masuk (${row.eceran_planned} IB) - ${row.product_code}`
        : `Batal cek eceran - ${row.product_code}`,
    };
  };

  const handleSavePartialEceran = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEceran || !canEdit) return;

    const nowIso = new Date().toISOString();
    if (!activeMeta.startTimeIso) updateActiveMeta({ startTimeIso: nowIso });

    const val = Math.max(0, Math.floor(Number(editingEceran.value) || 0));
    const targetRow = activeRows.find((r) => r.localId === editingEceran.rowId);
    const needNewSeq = val > 0 && !targetRow?.eceran_load_seq;
    const seqToAssign = nextSeqByDest[currentDest] || 1;

    setRowsByDest((prev) => ({
      ...prev,
      [currentDest]: (prev[currentDest] || []).map((r) => {
        if (r.localId !== editingEceran.rowId) return r;
        if (val === 0) {
          return {
            ...r,
            eceran_checked: false,
            eceran_loaded: 0,
            eceran_checked_at: null,
            eceran_checked_by: null,
            eceran_load_seq: null,
          };
        }
        return {
          ...r,
          eceran_planned: r.eceran_planned === 0 ? val : r.eceran_planned,
          eceran_checked: true,
          eceran_loaded: val,
          eceran_checked_at: r.eceran_checked_at || nowIso,
          eceran_checked_by: picName,
          eceran_load_seq: r.eceran_load_seq || seqToAssign,
        };
      }),
    }));

    if (needNewSeq) {
      setNextSeqByDest((prev) => ({
        ...prev,
        [currentDest]: seqToAssign + 1,
      }));
    }
    setEditingEceran(null);
  };

  // Hitung batch pada tabel muat aktif yang saat ini juga berada di Staging (untuk konfirmasi Lapis 1)
  const matchingStagingBatches = useMemo(() => {
    const stgCountByBatch = new Map<string, number>();
    for (const p of pallets) {
      const lvl = String(p.level ?? '').trim().toUpperCase();
      const ln = String(p.lane ?? '').trim().toUpperCase();
      const isStg = lvl === '0' || lvl === 'STAGING' || ln === 'STAGING' || Number(p.deep) === 0;
      if (!isStg) continue;
      const b = String(p.batch_id || '').trim().toUpperCase();
      if (!b) continue;
      stgCountByBatch.set(b, (stgCountByBatch.get(b) || 0) + 1);
    }

    const seen = new Set<string>();
    const list: Array<{ batch_id: string; product_code: string; stagingPallets: number }> = [];
    for (const r of activeRows) {
      const b = r.batch_id.trim().toUpperCase();
      if (seen.has(b)) continue;
      const cnt = stgCountByBatch.get(b) || 0;
      if (cnt > 0) {
        seen.add(b);
        list.push({ batch_id: b, product_code: r.product_code, stagingPallets: cnt });
      }
    }
    return list;
  }, [pallets, activeRows]);

  const handleOpenFinalizePrompt = () => {
    if (!canEdit) {
      onShowToast('Akses Viewer', 'Role Viewer hanya dapat membaca data muat.', 'info');
      return;
    }
    if (activeRows.length === 0) {
      onShowToast(
        'Tabel Masih Kosong',
        `Tambahkan minimal 1 batch ke tabel ${currentDest}.`,
        'error'
      );
      return;
    }
    const initChecks: Record<string, boolean> = {};
    matchingStagingBatches.forEach((m) => {
      initChecks[m.batch_id] = true;
    });
    setClearStagingChecks(initChecks);
    setFinalizeConfirmOpen(true);
  };

  // --- STEP 7: SELESAI MUAT (SIMPAN KE SUPABASE + OPSIONAL HAPUS BATCH STAGING LAPIS 1) ---
  const handleFinalizeMuat = async (alsoClearStaging: boolean) => {
    if (!canEdit || activeRows.length === 0) return;

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const dateCompact = (activeMeta.loadingDate || getTodayIso()).replace(/-/g, '');
      const timeCompact = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
      const docCode = `MUAT-${currentDest.slice(0, 3)}-${dateCompact}-${timeCompact.slice(0, 4)}`;

      // 1. Insert Header loading_sessions
      const { data: sessionData, error: sessErr } = await supabase
        .from('loading_sessions')
        .insert({
          doc_code: docCode,
          destination: currentDest,
          loading_date: activeMeta.loadingDate || getTodayIso(),
          start_time: activeMeta.startTimeIso || nowIso,
          end_time: nowIso,
          no_surat_jalan: activeMeta.noSuratJalan.trim() || null,
          no_kendaraan: activeMeta.noKendaraan.trim().toUpperCase() || null,
          vehicle_type: activeMeta.vehicleType || 'CDD',
          kir_date: activeMeta.kirDate || null,
          no_muat_segel: activeMeta.noMuatSegel.trim() || null,
          admin_logistik: activeMeta.adminLogistik.trim() || null,
          operator_logistik: picName,
          spv_logistik: activeMeta.spvLogistik.trim() || null,
          user_id: currentUserId || null,
          status: 'SAVED',
          total_ob_planned: tableFooterStats.totalObPlanned,
          total_ob_loaded: tableFooterStats.totalObLoaded,
          total_ib_loaded: tableFooterStats.totalJibLoaded,
          total_pallets_loaded: tableFooterStats.totalPalletsLoaded,
          total_kubikasi:
            tableFooterStats.displayKubikasiM3 > 0
              ? Number(tableFooterStats.displayKubikasiM3.toFixed(3))
              : activeMeta.kubikasi.trim()
              ? Number(activeMeta.kubikasi) || null
              : null,
        })
        .select('*')
        .single();

      if (sessErr || !sessionData) throw sessErr || new Error('Gagal menyimpan sesi muat.');
      const sessionId = sessionData.id as string;

      // 2. Insert Baris Detail loading_session_items
      const itemPayloads = activeRows.map((row, index) => {
        const st = computeRowStats(row);
        return {
          session_id: sessionId,
          row_order: index + 1,
          product_code: row.product_code,
          batch_id: row.batch_id,
          suhu_pengiriman: row.suhu_pengiriman,
          ob_per_batch: row.ob_per_batch,
          ib_per_ob: row.ib_per_ob,
          eceran_planned: row.eceran_planned,
          eceran_loaded: row.eceran_checked ? row.eceran_loaded : 0,
          eceran_checked: row.eceran_checked,
          eceran_checked_at: row.eceran_checked_at,
          eceran_load_seq: row.eceran_load_seq,
          ob_per_pallet: row.ob_per_pallet,
          jumlah_ib_planned: st.plannedIb,
          jumlah_ib_loaded: st.loadedIb,
          sisa_belum_shipping: st.sisaOb,
          rack_location: row.rack_location,
          qc_status: row.qc_status,
          so_available: row.so_available,
          paraf_checker: picName,
          pallets_data: row.pallets,
        };
      });

      const { error: itemErr } = await supabase
        .from('loading_session_items')
        .insert(itemPayloads);
      if (itemErr) throw itemErr;

      // 3. Insert Granular Log Urutan Muat loading_check_logs (urut #1..N)
      const checkEvents: Array<{
        session_id: string;
        load_sequence: number;
        batch_id: string;
        product_code: string;
        item_type: 'PALLET' | 'ECERAN';
        pallet_no: number | null;
        planned_qty: number;
        loaded_qty: number;
        unit: 'OB' | 'IB';
        is_partial: boolean;
        checked_by: string;
        checked_at: string;
      }> = [];

      activeRows.forEach((row) => {
        row.pallets.forEach((p) => {
          if (!p.checked) return;
          checkEvents.push({
            session_id: sessionId,
            load_sequence: p.loadSequence || 9999,
            batch_id: row.batch_id,
            product_code: row.product_code,
            item_type: 'PALLET',
            pallet_no: p.palletNo,
            planned_qty: p.plannedOb,
            loaded_qty: p.loadedOb,
            unit: 'OB',
            is_partial: p.isPartial,
            checked_by: p.checkedBy || picName,
            checked_at: p.checkedAt || nowIso,
          });
        });
        if (row.eceran_checked) {
          checkEvents.push({
            session_id: sessionId,
            load_sequence: row.eceran_load_seq || 9999,
            batch_id: row.batch_id,
            product_code: row.product_code,
            item_type: 'ECERAN',
            pallet_no: null,
            planned_qty: row.eceran_planned,
            loaded_qty: row.eceran_loaded,
            unit: 'IB',
            is_partial: row.eceran_loaded !== row.eceran_planned,
            checked_by: row.eceran_checked_by || picName,
            checked_at: row.eceran_checked_at || nowIso,
          });
        }
      });

      checkEvents.sort((a, b) => a.load_sequence - b.load_sequence);
      const normalizedLogs = checkEvents.map((ev, idx) => ({
        ...ev,
        load_sequence: idx + 1,
      }));

      if (normalizedLogs.length > 0) {
        const { error: logErr } = await supabase
          .from('loading_check_logs')
          .insert(normalizedLogs);
        if (logErr) throw logErr;
      }

      // 4. Catat ringkasan ke audit_logs gudang & potong saldo alokasi harian PPIC + SPV Siap Kirim
      try {
        await Promise.all([
          supabase.from('audit_logs').insert({
            batch_id: docCode,
            activity: 'MUAT',
            from_loc: `${activeRows.length} Batch (${tableFooterStats.totalPalletsLoaded} Plt)`,
            to_loc: `${currentDest}${
              activeMeta.noKendaraan ? ` [${activeMeta.noKendaraan.toUpperCase()}]` : ''
            }`,
            status: `${tableFooterStats.totalObLoaded}/${tableFooterStats.totalObPlanned} OB`,
            destination: currentDest,
            user_name: picName,
          }),
          supabase.rpc('rpc_record_muat_shipment_deduction', {
            p_destination: currentDest,
            p_doc_code: docCode,
            p_batches: activeRows.map((r) => {
              const st = computeRowStats(r);
              return {
                product_code: r.product_code,
                batch_id: r.batch_id,
                qty_ib: st.loadedIb > 0 ? st.loadedIb : st.plannedIb,
              };
            }),
            p_user_name: picName,
          }),
        ]);
      } catch {
        // Opsional non-blocking
      }

      // 5. Lapis 1: Hapus batch yang dicentang dari Staging bila operator memilih "Simpan & Hapus Staging"
      let clearedStagingCount = 0;
      if (alsoClearStaging && allowClearStaging) {
        const toClearIds = matchingStagingBatches
          .filter((m) => clearStagingChecks[m.batch_id])
          .map((m) => m.batch_id);
        if (toClearIds.length > 0) {
          const { data: clrData } = await supabase.rpc('rpc_clear_staging_batches', {
            p_batch_ids: toClearIds,
            p_reason: 'SUDAH_KIRIM',
            p_doc_code: docCode,
            p_user_name: picName,
          });
          clearedStagingCount = Number((clrData as any)?.deleted_batches || toClearIds.length);
          await onStagingCleared?.();
        }
      }

      // Bersihkan draft destinasi ini saja (destinasi lain tetap aman)
      hasInteractedLiveRef.current = true;
      lastLiveActionRef.current = {
        batchId: null,
        productCode: null,
        productName: null,
        palletNo: null,
        text: `Selesai muat ${docCode} (${tableFooterStats.totalObLoaded} OB)`,
      };
      setFinalizeConfirmOpen(false);
      setRowsByDest((prev) => ({ ...prev, [currentDest]: [] }));
      setMetaByDest((prev) => ({ ...prev, [currentDest]: createEmptyDestMeta() }));
      setNextSeqByDest((prev) => ({ ...prev, [currentDest]: 1 }));

      await fetchMuatData();
      setLastSavedSessionId(sessionId);
      onShowToast(
        'Sesi Muat Tersimpan',
        clearedStagingCount > 0
          ? `${docCode} disimpan & ${clearedStagingCount} batch dihapus dari Staging.`
          : `${docCode} (${tableFooterStats.totalObLoaded} OB, ${tableFooterStats.totalPalletsLoaded} palet) disimpan.`,
        'ok'
      );
    } catch (err: any) {
      onShowToast(
        'Gagal Menyimpan Muat',
        err?.message || 'Periksa koneksi internet Anda.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  // ============================================================================
  // RENDER: SCREEN 1 - PILIH TUJUAN (EXACT CEKLIS HERO PANEL)
  // ============================================================================

  if (screen === 'DESTINATION') {
    return (
      <main className="relative flex h-full w-full flex-col items-center justify-center overflow-y-auto bg-[#F7F8FA] px-4 py-8 text-[#101828]">
        {/* Top-Right Quick Access to Referensi PPIC & SO */}
        <div className="absolute top-3.5 right-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPrevScreenBeforeSub('DESTINATION');
              setScreen('REFERENSI');
            }}
            className="min-h-[38px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#344054] shadow-xs transition hover:border-[#15803D] hover:text-[#15803D]"
          >
            Kelola Referensi PPIC &amp; SO
          </button>
        </div>

        <h1 className="m-0 mb-1 text-center text-xl font-semibold text-[#101828]">
          Pilih Tujuan Pengiriman
        </h1>
        <p className="m-0 mb-6 text-center text-xs font-medium text-[#667085]">
          PIC Muat: <strong className="text-[#344054]">{picName}</strong> · Ketuk salah satu tujuan di bawah untuk mulai ceklis
        </p>

        {/* Signature Destination Hero Panel (Warna & Ikon Kendaraan Mengikuti 10 Tema Global!) */}
        <section
          aria-label="Pilih Tujuan Pengiriman"
          className="relative w-full max-w-[960px] overflow-hidden rounded-[26px] px-6 py-10 shadow-[0_24px_54px_-22px_rgba(30,51,23,0.5)] sm:px-14 sm:py-12"
          style={{
            background: themeCfg.muatHeroGradient,
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(600px 260px at 15% -10%, rgba(255,255,255,0.14), transparent 60%)',
            }}
          />

          <div className="relative grid grid-cols-2 gap-3.5 md:grid-cols-4">
            {MUAT_DESTINATIONS.map((d) => {
              const draftCount = (rowsByDest[d.key] || []).length;
              const savedToday = todaySavedCountByDest[d.key] || 0;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => {
                    setCurrentDest(d.key);
                    setScreen('MAIN');
                  }}
                  className="group flex flex-col items-center gap-2.5 rounded-2xl border border-transparent bg-transparent px-3 py-5 text-white transition hover:-translate-y-0.5 hover:bg-white/15 focus-visible:border-white"
                >
                  <ThemedVehicleIcon
                    theme={activeTheme}
                    className="h-14 w-20 text-white opacity-95 transition-transform duration-200 group-hover:scale-110"
                  />
                  <span className="text-[11px] font-bold tracking-[0.06em] text-white/75 uppercase">
                    {d.dc}
                  </span>
                  <span className="text-base font-extrabold tracking-wide text-white">
                    {d.label}
                  </span>
                  {draftCount > 0 ? (
                    <span className="mt-0.5 rounded-full bg-[#eef6e4] px-2.5 py-0.5 text-[10px] font-extrabold text-[#1e3317]">
                      {draftCount} batch dimuat
                    </span>
                  ) : savedToday > 0 ? (
                    <span className="mt-0.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold text-white">
                      {savedToday} log hari ini
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      </main>
    );
  }

  // ============================================================================
  // RENDER: SUB-VIEWS (REFERENSI PPIC & SO / RIWAYAT & LOG)
  // ============================================================================

  if (screen === 'REFERENSI' || screen === 'RIWAYAT') {
    return (
      <main className="flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA] text-[#101828]">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] bg-white px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setScreen(prevScreenBeforeSub)}
              className="min-h-[36px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-3.5 py-1 text-xs font-semibold text-[#344054] transition hover:bg-[#F9FAFB]"
            >
              ←{' '}
              {prevScreenBeforeSub === 'MAIN'
                ? `Kembali ke ${currentDest}`
                : 'Kembali'}
            </button>
            <h1 className="m-0 text-sm font-semibold text-[#101828]">
              {screen === 'REFERENSI'
                ? 'Referensi PPIC & Stock SO'
                : 'Riwayat & Log Muat'}
            </h1>
          </div>

          <div className="inline-flex rounded-xl border border-[#E4E7EC] bg-[#F2F4F7] p-0.5">
            <button
              type="button"
              onClick={() => setScreen('REFERENSI')}
              className={`min-h-[32px] cursor-pointer rounded-lg px-3 text-xs font-semibold transition ${
                screen === 'REFERENSI'
                  ? 'bg-white text-[#101828] shadow-xs'
                  : 'text-[#667085] hover:text-[#101828]'
              }`}
            >
              Referensi PPIC &amp; SO
            </button>
            <button
              type="button"
              onClick={() => setScreen('RIWAYAT')}
              className={`min-h-[32px] cursor-pointer rounded-lg px-3 text-xs font-semibold transition ${
                screen === 'RIWAYAT'
                  ? 'bg-white text-[#101828] shadow-xs'
                  : 'text-[#667085] hover:text-[#101828]'
              }`}
            >
              Riwayat &amp; Log ({historySessions.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {screen === 'REFERENSI' ? (
            <MuatReferencePanel
              specs={specs}
              ppicRequests={ppicRequests}
              warehouseBatches={warehouseBatches}
              canEdit={canEdit}
              onRefresh={fetchMuatData}
              onToast={onShowToast}
            />
          ) : (
            <MuatHistoryPanel
              sessions={historySessions}
              userRole={userRole}
              initialSelectedSessionId={lastSavedSessionId}
              onRefresh={fetchMuatData}
              onToast={onShowToast}
            />
          )}
        </div>
      </main>
    );
  }

  // ============================================================================
  // RENDER: SCREEN 2 - MAIN CHECKLIST MUAT (EXACT CEKLIS 2-COLUMN COMPOSITION)
  // ============================================================================

  return (
    <main className="flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA] text-[#101828]">
      {/* TOPBAR RAMPING & BERSIH */}
      <div className="relative z-20 shrink-0 border-b border-[#E4E7EC] bg-white px-3.5 py-2.5 lg:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Kiri: Tujuan + Ganti Tujuan */}
          <div className="flex items-center gap-2.5">
            <ThemedVehicleIcon
              theme={activeTheme}
              className="h-7 w-9 shrink-0 text-[#15803D]"
            />
            <div className="flex items-center gap-2">
              <h1 className="m-0 text-base leading-none font-semibold tracking-tight text-[#101828] sm:text-lg">
                {currentDest}
              </h1>
              <button
                type="button"
                onClick={() => setScreen('DESTINATION')}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-[#D0D5DD] bg-[#F9FAFB] px-2.5 text-xs font-semibold text-[#344054] transition hover:border-[#15803D] hover:bg-[#ECFDF3] hover:text-[#15803D]"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-3.5 w-3.5"
                >
                  <path d="M3 12a9 9 0 1 0 3-6.7" />
                  <path d="M3 4v5h5" />
                </svg>
                Ganti Tujuan
              </button>
            </div>
          </div>

          {/* Tengah: Strip Metadata Ringkas (Armada | Plat Manual | Tgl KIR | Tgl | PIC) */}
          {(() => {
            const kirInfo = getKirBadgeInfo(activeMeta.kirDate);
            return (
              <div className="flex flex-wrap items-center divide-x divide-[#E4E7EC] rounded-xl border border-[#E4E7EC] bg-[#F9FAFB]">
                <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                  <label
                    htmlFor="muat-vehicle-type"
                    className="text-[11px] leading-none font-medium text-[#667085]"
                  >
                    Mobil
                  </label>
                  <div className="relative flex items-center">
                    <select
                      id="muat-vehicle-type"
                      value={activeMeta.vehicleType || 'CDD'}
                      onChange={(e) =>
                        updateActiveMeta({ vehicleType: e.target.value as VehicleTypeKey })
                      }
                      className="h-6 cursor-pointer appearance-none bg-transparent py-0 pr-5 pl-0.5 text-xs leading-6 font-semibold text-[#101828] focus:outline-none"
                    >
                      {VEHICLE_TYPE_LIST.map((vt) => (
                        <option key={vt.key} value={vt.key}>
                          {vt.label} ({vt.rangeText})
                        </option>
                      ))}
                    </select>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 20 20"
                      className="pointer-events-none absolute top-1/2 right-0 h-3.5 w-3.5 -translate-y-1/2 fill-[#344054]"
                    >
                      <path d="M5.5 7.5 10 12l4.5-4.5h-9Z" />
                    </svg>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                  <label
                    htmlFor="muat-vehicle-input"
                    className="text-[11px] font-medium text-[#667085]"
                  >
                    Plat
                  </label>
                  <input
                    id="muat-vehicle-input"
                    type="text"
                    value={activeMeta.noKendaraan}
                    onChange={(e) =>
                      updateActiveMeta({ noKendaraan: e.target.value.toUpperCase() })
                    }
                    placeholder="B 9817 UIY"
                    className="w-[88px] bg-transparent font-mono text-xs font-semibold text-[#101828] uppercase focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                  <label
                    htmlFor="muat-kir-input"
                    className="text-[11px] font-medium text-[#667085]"
                  >
                    KIR
                  </label>
                  <DateInputDMY
                    id="muat-kir-input"
                    value={activeMeta.kirDate || ''}
                    onChange={(v) => updateActiveMeta({ kirDate: v })}
                    placeholder="dd/mm/yyyy"
                    ariaLabel="Tanggal KIR mobil (dd/mm/yyyy)"
                    title="Tanggal KIR (dd/mm/yyyy)"
                    inputClassName="text-[#101828]"
                  />
                  {kirInfo.tone === 'expired' && (
                    <span className="rounded-md bg-[#FEF3F2] px-1.5 py-0.5 text-[10px] font-semibold text-[#B42318]">
                      {kirInfo.label}
                    </span>
                  )}
                  {kirInfo.tone === 'soon' && (
                    <span className="rounded-md bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                      {kirInfo.label}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                  <label
                    htmlFor="muat-date-input"
                    className="text-[11px] font-medium text-[#667085]"
                  >
                    Tgl
                  </label>
                  <DateInputDMY
                    id="muat-date-input"
                    value={activeMeta.loadingDate}
                    allowEmpty={false}
                    onChange={(v) => updateActiveMeta({ loadingDate: v })}
                    placeholder="dd/mm/yyyy"
                    ariaLabel="Tanggal muat (dd/mm/yyyy)"
                    title="Tanggal muat (dd/mm/yyyy)"
                    inputClassName="text-[#101828]"
                  />
                </div>

                <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                  <span className="text-[11px] font-medium text-[#667085]">PIC</span>
                  <span className="max-w-[80px] truncate text-xs font-semibold text-[#15803D]">
                    {picName}
                  </span>
                </div>
              </div>
            );
          })()}

          {/* Kanan: Kubikasi Kapasitas Mobil + Selesai Muat */}
          {(() => {
            const cap =
              VEHICLE_CAPACITY_LIMITS[activeMeta.vehicleType || 'CDD'] ||
              VEHICLE_CAPACITY_LIMITS.CDD;
            const curM3 = tableFooterStats.displayKubikasiM3;
            const isOver = curM3 > cap.maxM3;
            const isIdeal = curM3 >= cap.minM3 && curM3 <= cap.maxM3;
            const barPct = Math.min(100, Math.round((curM3 / cap.maxM3) * 100));
            return (
              <div className="flex items-center gap-3">
                <div
                  className="hidden min-w-[148px] flex-col gap-1 sm:flex"
                  title={`Kubikasi muatan: ${curM3.toFixed(2)} m3 (Batas ${cap.label}: ${cap.rangeText})`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#475467]">
                    <span>
                      {cap.label} ({cap.minM3}-{cap.maxM3} m3)
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        isOver
                          ? 'text-[#B42318]'
                          : isIdeal
                          ? 'text-[#15803D]'
                          : 'text-[#101828]'
                      }`}
                    >
                      {curM3.toFixed(2)} m3
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#EAECF0]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${barPct}%`,
                        background: isOver
                          ? '#DC2626'
                          : isIdeal
                          ? '#15803D'
                          : '#D97706',
                      }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={saving || activeRows.length === 0 || !canEdit}
                  onClick={handleOpenFinalizePrompt}
                  className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[#15803D] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#166534] active:translate-y-px disabled:cursor-not-allowed disabled:bg-[#D0D5DD] disabled:text-[#667085]"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-4 w-4"
                  >
                    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
                    <path d="M17 21v-8H7v8M7 3v5h8" />
                  </svg>
                  {saving ? 'Menyimpan...' : 'Selesai Muat'}
                </button>
              </div>
            );
          })()}
        </div>
      </div>

      {/* MAIN KOMPOSISI 2/3 TABEL MUAT (KIRI) + 1/3 BATCH RILIS & PPIC/SO ATAS-BAWAH (KANAN) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 md:grid-cols-[minmax(0,2fr)_minmax(270px,1fr)] md:overflow-hidden lg:gap-4 lg:px-5 lg:py-3.5">
        {/* ==================== KIRI (2/3): TABEL MUAT & CHECKING ==================== */}
        <section className="flex min-h-[340px] min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white shadow-xs md:min-h-0">
          {/* Panel Title Ringkas + Kontrol Zoom Out/In + Edit Parsial */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] px-4 py-2.5">
            <h2 className="m-0 text-sm font-semibold text-[#101828]">
              Tabel Muat &amp; Checking
            </h2>

            <div className="flex items-center gap-2">
              {activeMeta.startTimeIso && (
                <span className="hidden rounded-lg bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-medium text-[#475467] sm:inline">
                  Mulai {formatClock(activeMeta.startTimeIso)}
                </span>
              )}

              {/* Kontrol Zoom Out / Zoom In Tabel */}
              <div
                className="inline-flex items-center overflow-hidden rounded-xl border border-[#E4E7EC] bg-[#F9FAFB]"
                role="group"
                aria-label="Zoom Tabel Muat"
              >
                <button
                  type="button"
                  aria-label="Perkecil tabel (Zoom Out)"
                  title="Zoom Out"
                  disabled={tableZoom <= 0.6}
                  onClick={() =>
                    setTableZoom((z) => Math.max(0.6, Math.round((z - 0.1) * 100) / 100))
                  }
                  className="flex h-7 w-7 cursor-pointer items-center justify-center text-xs font-bold text-[#344054] transition hover:bg-[#EAECF0] disabled:opacity-35"
                >
                  -
                </button>
                <button
                  type="button"
                  title="Reset zoom ke 85%"
                  onClick={() => setTableZoom((z) => (z === 0.85 ? 1 : 0.85))}
                  className="h-7 cursor-pointer px-1.5 text-[11px] font-semibold text-[#344054] tabular-nums hover:bg-[#EAECF0]"
                >
                  {Math.round(tableZoom * 100)}%
                </button>
                <button
                  type="button"
                  aria-label="Perbesar tabel (Zoom In)"
                  title="Zoom In"
                  disabled={tableZoom >= 1.2}
                  onClick={() =>
                    setTableZoom((z) => Math.min(1.2, Math.round((z + 0.1) * 100) / 100))
                  }
                  className="flex h-7 w-7 cursor-pointer items-center justify-center text-xs font-bold text-[#344054] transition hover:bg-[#EAECF0] disabled:opacity-35"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                aria-pressed={partialEditMode}
                onClick={() => setPartialEditMode((v) => !v)}
                className={`h-7 cursor-pointer rounded-xl border px-2.5 text-xs font-semibold transition ${
                  partialEditMode
                    ? 'border-[#F59E0B] bg-[#FEF3C7] text-[#B45309]'
                    : 'border-[#D0D5DD] bg-white text-[#344054] hover:border-[#15803D] hover:text-[#15803D]'
                }`}
              >
                {partialEditMode ? 'Edit Parsial: Aktif' : 'Edit Parsial'}
              </button>
            </div>
          </div>

          {/* Sticky-Column Horizontal Scroll Table */}
          <div className="relative flex-1 overflow-auto">
            <table
              className="w-max min-w-full table-fixed border-separate border-spacing-0"
              style={{ zoom: tableZoom } as React.CSSProperties}
            >
              <thead>
                <tr>
                  <th className="sticky top-0 left-0 z-40 w-[24px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-0.5 py-2 text-center text-[11px] font-semibold text-[#475467]" />
                  <th className="sticky top-0 left-[24px] z-40 w-[52px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1.5 py-2 text-left text-[11px] font-semibold text-[#475467]">
                    Kode
                  </th>
                  <th className="sticky top-0 left-[76px] z-40 w-[90px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1.5 py-2 text-left text-[11px] font-semibold text-[#475467]">
                    No. Batch
                  </th>
                  <th className="sticky top-0 left-[166px] z-40 w-[44px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1 py-2 text-right text-[11px] font-semibold text-[#475467]">
                    OB
                  </th>
                  <th className="sticky top-0 left-[210px] z-40 w-[40px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1 py-2 text-right text-[11px] font-semibold text-[#475467]">
                    IB/OB
                  </th>
                  <th className="sticky top-0 left-[250px] z-40 w-[44px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1 py-2 text-center text-[11px] font-semibold text-[#475467]">
                    Ecer
                  </th>
                  <th className="sticky top-0 left-[294px] z-40 w-[56px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1.5 py-2 text-right text-[11px] font-semibold text-[#475467]">
                    Jml IB
                  </th>
                  <th className="sticky top-0 left-[350px] z-40 w-[72px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1.5 py-2 text-left text-[11px] font-semibold text-[#475467] shadow-[2px_0_4px_rgba(16,24,40,0.06)]">
                    Cek Muat
                  </th>
                  {Array.from({ length: palletColumnCount }, (_, i) => (
                    <th
                      key={i}
                      className="sticky top-0 z-30 w-[34px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-0.5 py-2 text-center text-[11px] font-semibold text-[#475467]"
                    >
                      {i + 1}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {activeRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8 + palletColumnCount}
                      className="py-10 text-center text-xs font-medium text-[#5c6a53]"
                    >
                      Belum ada batch ({currentDest}).
                    </td>
                  </tr>
                ) : (
                  activeRows.map((row, rowIdx) => {
                    const sp = specMap.get(row.product_code.toUpperCase());
                    const rowWithSpec: MuatTableRow = {
                      ...row,
                      ib_per_pallet:
                        Number(row.ib_per_pallet || 0) > 0
                          ? Number(row.ib_per_pallet)
                          : Number(sp?.ib_per_pallet || 0),
                      kubikasi_per_ob:
                        Number(row.kubikasi_per_ob || 0) > 0
                          ? Number(row.kubikasi_per_ob)
                          : Number(sp?.kubikasi_per_ob || 0),
                    };
                    const stats = computeRowStats(rowWithSpec);
                    const rowBg = rowIdx % 2 === 0 ? 'bg-white' : 'bg-[#f6faf0]';
                    const isAllObLoaded =
                      (row.ob_per_batch > 0 && stats.loadedOb >= row.ob_per_batch) ||
                      (row.ob_per_batch === 0 && row.eceran_planned > 0 && row.eceran_checked);

                    return (
                      <tr key={row.localId} className="group">
                        {/* Col 1: Delete */}
                        <td
                          className={`sticky left-0 z-20 h-[34px] border-r border-b border-[#e1e4d9] px-0.5 text-center ${rowBg} group-hover:bg-[#fbfaf3]`}
                        >
                          <button
                            type="button"
                            aria-label={`Hapus baris ${row.batch_id}`}
                            title="Hapus baris"
                            onClick={() => handleRemoveRow(row.localId)}
                            className="mx-auto flex h-5 w-5 items-center justify-center rounded text-[#8b9782] transition hover:bg-[#fbe9e5] hover:text-[#c2513c]"
                          >
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="h-3 w-3"
                            >
                              <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6h16Z" />
                            </svg>
                          </button>
                        </td>

                        {/* Col 2: Kode */}
                        <td
                          className={`sticky left-[24px] z-20 h-[34px] border-r border-b border-[#e1e4d9] px-1.5 ${rowBg} group-hover:bg-[#fbfaf3]`}
                        >
                          <span className="text-[10.5px] font-extrabold text-[#2f5225]">
                            {row.product_code}
                          </span>
                        </td>

                        {/* Col 3: No. Batch */}
                        <td
                          className={`sticky left-[76px] z-20 h-[34px] border-r border-b border-[#e1e4d9] px-1.5 ${rowBg} group-hover:bg-[#fbfaf3]`}
                          title={`${row.batch_id} | ${row.rack_location} | ${row.qc_status}`}
                        >
                          <span className="block truncate text-[10.5px] font-semibold text-[#5c6a53]">
                            {row.batch_id}
                          </span>
                        </td>

                        {/* Col 4: OB/Btc */}
                        <td
                          className={`sticky left-[166px] z-20 h-[34px] border-r border-b border-[#e1e4d9] px-0.5 text-right tabular-nums ${rowBg} group-hover:bg-[#fbfaf3]`}
                        >
                          <button
                            type="button"
                            title="Klik untuk ubah jumlah OB batch ini"
                            onClick={() => {
                              if (!canEdit) return;
                              setEditingRowOb({
                                rowId: row.localId,
                                batchId: row.batch_id,
                                value: row.ob_per_batch,
                              });
                            }}
                            className="w-full rounded px-1 py-0.5 text-right text-[11px] font-bold text-[#1c2418] hover:bg-[#eef6e4]"
                          >
                            {row.ob_per_batch}
                          </button>
                        </td>

                        {/* Col 5: IB/OB */}
                        <td
                          className={`sticky left-[210px] z-20 h-[34px] border-r border-b border-[#e1e4d9] px-1 text-right tabular-nums ${rowBg} group-hover:bg-[#fbfaf3]`}
                        >
                          <span className="text-[11px] font-bold text-[#1c2418]">
                            {row.ib_per_ob}
                          </span>
                        </td>

                        {/* Col 6: Ecer */}
                        <td
                          className={`sticky left-[250px] z-20 h-[34px] border-r border-b border-[#e1e4d9] p-0.5 text-center ${rowBg} group-hover:bg-[#fbfaf3]`}
                        >
                          <button
                            type="button"
                            aria-pressed={row.eceran_checked}
                            title={
                              row.eceran_checked
                                ? `Eceran ${row.eceran_loaded} IB masuk (#${row.eceran_load_seq} jam ${formatClock(row.eceran_checked_at)})`
                                : `Eceran ${row.eceran_planned} IB`
                            }
                            onClick={() => handleClickEceran(row)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              if (!canEdit) return;
                              setEditingEceran({
                                rowId: row.localId,
                                batchId: row.batch_id,
                                planned: row.eceran_planned,
                                value: row.eceran_checked
                                  ? row.eceran_loaded
                                  : row.eceran_planned,
                              });
                            }}
                            className={`flex h-[26px] w-full items-center justify-center rounded-md border text-[10px] font-extrabold tabular-nums transition active:scale-95 ${
                              row.eceran_checked
                                ? row.eceran_loaded !== row.eceran_planned
                                  ? 'border-[#c98a24] bg-[#faf0dc] text-[#8a5a08]'
                                  : 'border-[#84ba49] bg-[#84ba49] text-[#1e3317]'
                                : 'border-[#e1e4d9] bg-white text-[#5c6a53] hover:border-[#84ba49]'
                            }`}
                          >
                            {row.eceran_checked ? (
                              row.eceran_loaded !== row.eceran_planned ? (
                                `${row.eceran_loaded}/${row.eceran_planned}`
                              ) : (
                                <span className="inline-flex items-center gap-0.5">
                                  <svg
                                    aria-hidden="true"
                                    viewBox="0 0 16 16"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="h-2.5 w-2.5"
                                  >
                                    <path d="M3 8.5 6.5 12 13 4.5" />
                                  </svg>
                                  {row.eceran_loaded}
                                </span>
                              )
                            ) : (
                              row.eceran_planned
                            )}
                          </button>
                        </td>

                        {/* Col 7: Jml IB (Klik untuk input Qty Total IB -> auto ROUNDDOWN palet & eceran) */}
                        <td
                          className={`sticky left-[294px] z-20 h-[34px] border-r border-b border-[#e1e4d9] px-1 text-right tabular-nums ${rowBg} group-hover:bg-[#fbfaf3]`}
                          title={`Klik untuk ubah Total Qty IB (Rumus ROUNDDOWN Kolom N). Termuat: ${stats.loadedIb.toLocaleString('id-ID')} IB / Rencana: ${stats.plannedIb.toLocaleString('id-ID')} IB | Kubikasi: ${stats.plannedKubikasiM3.toFixed(2)} m3`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (!canEdit) return;
                              setEditingRowIb({
                                rowId: row.localId,
                                batchId: row.batch_id,
                                productCode: row.product_code,
                                ibPerOb: row.ib_per_ob || sp?.ib_per_ob || 0,
                                ibPerPallet:
                                  Number(row.ib_per_pallet || 0) ||
                                  Number(sp?.ib_per_pallet || 0),
                                obPerPallet: row.ob_per_pallet || sp?.ob_per_pallet || 20,
                                kubikasiPerOb:
                                  Number(row.kubikasi_per_ob || 0) ||
                                  Number(sp?.kubikasi_per_ob || 0),
                                value: stats.plannedIb,
                              });
                            }}
                            className="w-full rounded px-1 py-0.5 text-right text-[11px] font-extrabold text-[#1e3317] underline decoration-[#84ba49]/60 decoration-dotted underline-offset-2 hover:bg-[#eef6e4]"
                          >
                            {(stats.loadedIb > 0
                              ? stats.loadedIb
                              : stats.plannedIb
                            ).toLocaleString('id-ID')}
                          </button>
                        </td>

                        {/* Col 8: Cek Muat Status Pill */}
                        <td
                          className={`sticky left-[350px] z-20 h-[34px] border-r border-b border-[#e1e4d9] px-1.5 shadow-[2px_0_4px_rgba(30,51,23,0.06)] ${rowBg} group-hover:bg-[#fbfaf3]`}
                        >
                          {stats.loadedOb === 0 ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#e1e4d9] px-1.5 py-0.5 text-[9.5px] font-bold text-[#5c6a53] tabular-nums">
                              0/{row.ob_per_batch}
                            </span>
                          ) : isAllObLoaded ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#eef6e4] px-1.5 py-0.5 text-[9.5px] font-bold text-[#2f5225] tabular-nums">
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="h-2.5 w-2.5"
                              >
                                <path d="M20 6 9 17l-5-5" />
                              </svg>
                              {stats.loadedOb}/{row.ob_per_batch}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#faf0dc] px-1.5 py-0.5 text-[9.5px] font-bold text-[#8a5a08] tabular-nums">
                              {stats.loadedOb}/{row.ob_per_batch}
                            </span>
                          )}
                        </td>

                        {/* Scrollable Pallet Columns 1..12+ (Kompak 34px) */}
                        {Array.from({ length: palletColumnCount }, (_, pIdx) => {
                          const slot = row.pallets[pIdx];
                          if (!slot) {
                            return (
                              <td
                                key={pIdx}
                                className={`h-[34px] border-r border-b border-[#e1e4d9] p-0.5 text-center ${rowBg}`}
                              >
                                <button
                                  type="button"
                                  disabled
                                  className="flex h-[26px] w-full items-center justify-center rounded-md border border-[#e1e4d9] bg-[#f0efe8] text-[10px] font-bold text-[#8b9782] opacity-45"
                                >
                                  -
                                </button>
                              </td>
                            );
                          }

                          return (
                            <td
                              key={pIdx}
                              className={`h-[34px] border-r border-b border-[#e1e4d9] p-0.5 text-center ${rowBg} group-hover:bg-[#fbfaf3]`}
                            >
                              <button
                                type="button"
                                aria-pressed={slot.checked}
                                aria-label={`Batch ${row.batch_id} Palet ${slot.palletNo}, ${slot.plannedOb} OB`}
                                title={
                                  slot.checked
                                    ? `Palet ${slot.palletNo} · ${slot.loadedOb}/${slot.plannedOb} OB · Urutan #${slot.loadSequence} (${formatClock(slot.checkedAt)}) oleh ${slot.checkedBy}`
                                    : `Palet ${slot.palletNo} · ${slot.plannedOb} OB`
                                }
                                onClick={() => handleClickPallet(row, slot)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  if (!canEdit) return;
                                  setEditingPallet({
                                    rowId: row.localId,
                                    batchId: row.batch_id,
                                    palletNo: slot.palletNo,
                                    plannedOb: slot.plannedOb,
                                    value: slot.checked
                                      ? slot.loadedOb
                                      : slot.plannedOb,
                                  });
                                }}
                                className={`flex h-[26px] w-full items-center justify-center rounded-md border text-[10px] font-extrabold tabular-nums transition active:scale-92 ${
                                  slot.checked
                                    ? slot.isPartial
                                      ? 'border-[#c98a24] bg-[#faf0dc] text-[#8a5a08]'
                                      : 'border-[#84ba49] bg-[#84ba49] text-[#1e3317]'
                                    : partialEditMode
                                    ? 'border-[#c98a24]/60 bg-white text-[#5c6a53] hover:bg-[#faf0dc]'
                                    : 'border-[#e1e4d9] bg-white text-[#5c6a53] hover:border-[#84ba49]'
                                }`}
                              >
                                {slot.checked ? (
                                  slot.isPartial ? (
                                    <span className="text-[9px]">
                                      {slot.loadedOb}/{slot.plannedOb}
                                    </span>
                                  ) : (
                                    <svg
                                      aria-hidden="true"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="3"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      className="h-3 w-3"
                                    >
                                      <path d="M20 6 9 17l-5-5" />
                                    </svg>
                                  )
                                ) : (
                                  slot.plannedOb
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Panel Footer (Exact ceklis .panel-footer + Kubikasi Mobil CDD/FUSO/BUP) */}
          {(() => {
            const cap =
              VEHICLE_CAPACITY_LIMITS[activeMeta.vehicleType || 'CDD'] ||
              VEHICLE_CAPACITY_LIMITS.CDD;
            const curM3 = tableFooterStats.displayKubikasiM3;
            const isOver = curM3 > cap.maxM3;
            const isIdeal = curM3 >= cap.minM3 && curM3 <= cap.maxM3;
            return (
              <div className="flex shrink-0 flex-wrap items-center gap-3.5 border-t border-[#e1e4d9] bg-[#f6faf0] px-4 py-2 text-[11.5px] font-semibold text-[#5c6a53]">
                <span>
                  Batch: <b className="text-[#1e3317]">{tableFooterStats.totalBatch}</b>
                </span>
                <span>
                  Jml IB:{' '}
                  <b className="text-[#1e3317]">
                    {(tableFooterStats.totalJibLoaded > 0
                      ? tableFooterStats.totalJibLoaded
                      : tableFooterStats.totalJibPlanned
                    ).toLocaleString('id-ID')}
                  </b>
                </span>
                <span>
                  OB:{' '}
                  <b className="text-[#1e3317]">
                    {tableFooterStats.totalObLoaded.toLocaleString('id-ID')}
                  </b>
                  /{tableFooterStats.totalObPlanned.toLocaleString('id-ID')}
                </span>
                <span>
                  Sisa: <b className="text-[#8a5a08]">{tableFooterStats.totalSisaOb} OB</b>
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                    isOver
                      ? 'bg-[#FEE2E2] text-[#B91C1C]'
                      : isIdeal
                      ? 'bg-[#DCECC7] text-[#223F0B]'
                      : 'bg-white text-[#1e3317] ring-1 ring-[#e1e4d9]'
                  }`}
                >
                  Kubikasi: {curM3.toFixed(2)} / {cap.maxM3} m3 ({cap.label} {cap.minM3}-{cap.maxM3})
                  {isOver ? ' OVER' : ''}
                </span>

                <div className="ml-auto flex items-center gap-3 text-[11px]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#84ba49]" />
                    sesuai
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#c98a24]" />
                    parsial
                  </span>
                </div>
              </div>
            );
          })()}
        </section>

        {/* ==================== KANAN (1/3): BATCH RILIS (ATAS) & PPIC + STOCK SO (BAWAH) ==================== */}
        <aside className="flex min-h-0 min-w-0 flex-col gap-3">
          {/* PANEL ATAS: BATCH RILIS (Klik + langsung tambah 1-klik ke tabel!) */}
          <section className="flex min-h-[240px] flex-1 flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white shadow-xs md:min-h-0">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E4E7EC] bg-[#F9FAFB] px-3.5 py-2.5 text-[#101828]">
              <span className="text-xs font-semibold">
                Batch Rilis
              </span>
              <div className="flex items-center gap-1.5">
                {Object.keys(pullRequests).length > 0 && (
                  <span
                    title="Jumlah batch yang sedang di-request turun ke Forklift"
                    className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      className="h-2.5 w-2.5 fill-[#D97706]"
                    >
                      <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                    </svg>
                    {Object.keys(pullRequests).length} req
                  </span>
                )}
                <button
                  type="button"
                  aria-pressed={showPpicSoPanel}
                  onClick={() => setShowPpicSoPanel((v) => !v)}
                  title="Tampilkan atau sembunyikan tabel PPIC & Stock SO"
                  className={`cursor-pointer rounded-lg border px-2 py-0.5 text-[10.5px] font-semibold transition ${
                    showPpicSoPanel
                      ? 'border-[#15803D] bg-[#ECFDF3] text-[#15803D]'
                      : 'border-[#D0D5DD] bg-white text-[#475467] hover:border-[#15803D] hover:text-[#15803D]'
                  }`}
                >
                  {showPpicSoPanel ? 'PPIC/SO: ON' : 'PPIC/SO'}
                </button>
                <button
                  type="button"
                  aria-pressed={showQuarantineInRelease}
                  onClick={() => setShowQuarantineInRelease((v) => !v)}
                  title="Tampilkan juga batch Quarantine untuk pengecekan"
                  className={`cursor-pointer rounded-lg border px-2 py-0.5 text-[10.5px] font-semibold transition ${
                    showQuarantineInRelease
                      ? 'border-[#F59E0B] bg-[#FEF3C7] text-[#B45309]'
                      : 'border-[#D0D5DD] bg-white text-[#475467] hover:border-[#D97706]'
                  }`}
                >
                  {showQuarantineInRelease ? 'Semua QC' : '+ Cek Qrt'}
                </button>
                <span className="rounded-full bg-[#ECFDF3] px-2 py-0.5 text-[10.5px] font-semibold text-[#15803D] tabular-nums">
                  {releaseSidebarItems.filter((i) => i.remainingOb > 0).length} siap
                </span>
              </div>
            </div>

            {/* Search filter cepat di Batch Rilis */}
            <div className="shrink-0 border-b border-[#E4E7EC] bg-white px-2.5 py-2">
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={releaseSearch}
                  onChange={(e) => setReleaseSearch(e.target.value)}
                  placeholder="Cari kode atau no. batch..."
                  aria-label="Filter Batch Rilis"
                  className="h-8 w-full rounded-xl border border-[#D0D5DD] bg-[#F9FAFB] pr-7 pl-3 text-xs font-medium text-[#101828] placeholder-[#98A2B3] focus:border-[#15803D] focus:bg-white focus:outline-none"
                />
                {releaseSearch && (
                  <button
                    type="button"
                    aria-label="Hapus filter batch"
                    onClick={() => setReleaseSearch('')}
                    className="absolute right-1.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[10px] font-bold text-[#667085] hover:bg-[#F2F4F7]"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto p-2">
              {releaseSidebarItems.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#5c6a53]">
                  Tidak ada batch cocok.
                </div>
              ) : (
                releaseSidebarItems.map((item) => {
                  const isQ = item.qc_status.toLowerCase() === 'quarantine';
                  const isFull = item.remainingOb <= 0;
                  const pullReq = pullRequests[item.batch_id.toUpperCase()];
                  const isRequested = Boolean(pullReq);
                  const reqTheme = pullReq ? getPullRequestTheme(pullReq) : null;
                  const allocEntries = Object.entries(item.allocs).filter(
                    ([, v]) => Number(v) > 0
                  );

                  return (
                    <div
                      key={item.batch_id}
                      style={
                        !isQ && reqTheme
                          ? {
                              borderColor: reqTheme.borderHex,
                              backgroundColor: reqTheme.bgSoftHex,
                              boxShadow: `inset 3px 0 0 ${reqTheme.borderHex}`,
                            }
                          : undefined
                      }
                      className={`rounded-[11px] border p-2 transition ${
                        isQ
                          ? 'border-[#e8bea4] bg-[#fbe9e5]/60'
                          : isRequested
                          ? ''
                          : isFull
                          ? 'border-[#E4E7EC] bg-white opacity-55'
                          : 'border-[#E4E7EC] bg-[#F9FAFB]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isQ || !canEdit}
                          aria-label={`Tambah langsung ${item.batch_id} ke ${currentDest}`}
                          title={`Klik untuk langsung menambah ${item.batch_id} ke ${currentDest}`}
                          onClick={() => handleQuickAddBatch(item)}
                          className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg transition active:scale-92 ${
                            isQ
                              ? 'bg-[#c2513c] text-white opacity-70'
                              : isFull
                              ? 'bg-[#8b9782] text-white'
                              : 'bg-[#84ba49] text-[#1e3317] shadow-[0_2px_6px_-1px_rgba(74,124,58,0.45)] hover:bg-[#4a7c3a] hover:text-white'
                          }`}
                        >
                          {isQ ? (
                            <span className="text-[11px] font-black">!</span>
                          ) : isFull ? (
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="h-3.5 w-3.5"
                            >
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          ) : (
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.6"
                              strokeLinecap="round"
                              className="h-3.5 w-3.5"
                            >
                              <path d="M12 5v14M5 12h14" />
                            </svg>
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-xs font-extrabold text-[#1e3317]">
                              {item.product_code}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.2 text-[9px] font-extrabold tabular-nums ${
                                item.soStockIb > 0
                                  ? 'bg-[#EDF5E3] text-[#223F0B]'
                                  : 'bg-[#FEE2E2] text-[#991B1B]'
                              }`}
                            >
                              SO {item.soStockIb.toLocaleString('id-ID')} IB
                            </span>
                            {item.ppicTotalIb > 0 && (
                              <span
                                title={`Alokasi PPIC ${currentDest}: ${item.ppicTotalIb.toLocaleString('id-ID')} IB (sisa ${item.ppicRemainingIb.toLocaleString('id-ID')} IB)`}
                                className={`rounded px-1.5 py-0.2 text-[9px] font-extrabold tabular-nums ${
                                  item.ppicRemainingIb <= 0
                                    ? 'bg-[#E5E7EB] text-[#525252] line-through'
                                    : 'bg-[#DBEAFE] text-[#1E40AF]'
                                }`}
                              >
                                PPIC {item.ppicRemainingIb.toLocaleString('id-ID')} IB
                              </span>
                            )}
                            {item.rack_location &&
                              item.rack_location !== 'Luar Rak' && (
                                <span className="rounded bg-[#eef6e4] px-1.5 py-0.2 text-[9px] font-bold text-[#2f5225]">
                                  {item.rack_location}
                                </span>
                              )}
                            {isRequested && reqTheme && (
                              <span
                                title={
                                  reqTheme.kind === 'operator'
                                    ? `Request muat ${pullReq.destination}`
                                    : `Request ${pullReq.requester_dept || reqTheme.label} oleh ${pullReq.requester_name || pullReq.requested_by}: ${pullReq.reason_category || ''}`
                                }
                                className={`rounded px-1.5 py-0.2 text-[9px] font-bold uppercase ${reqTheme.badgeBgClass} ${reqTheme.badgeTextClass}`}
                              >
                                {reqTheme.kind === 'operator'
                                  ? `Req ${pullReq.destination.slice(0, 3)}`
                                  : `Req ${pullReq.requester_dept || reqTheme.shortLabel}`}
                              </span>
                            )}
                            {isQ && (
                              <span className="rounded bg-[#fbe9e5] px-1.5 py-0.2 text-[9px] font-extrabold text-[#a33a27] uppercase">
                                Quarantine
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[10.5px] font-semibold text-[#5c6a53]">
                            {item.batch_id}
                          </div>
                        </div>

                        {/* Tombol Request Turun (Bintang -> Muncul di Shuffle & Eye) */}
                        {!isQ && onTogglePullRequest && (
                          <button
                            type="button"
                            disabled={!canEdit}
                            aria-pressed={isRequested}
                            aria-label={
                              isRequested
                                ? `Batalkan request turun ${item.batch_id}`
                                : `Request turun ${item.batch_id} ke Forklift`
                            }
                            title={
                              isRequested
                                ? `Sedang diminta turun (${pullReq.destination}). Klik untuk batal.`
                                : `Request turun ke Forklift (muncul tanda bintang di Shuffle & Eye)`
                            }
                            onClick={() =>
                              onTogglePullRequest({
                                batch_id: item.batch_id,
                                product_code: item.product_code,
                                destination: currentDest,
                                rack_location: item.rack_location || '-',
                              })
                            }
                            className={`flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition active:scale-92 disabled:opacity-40 ${
                              reqTheme
                                ? `${reqTheme.pillBorderClass} ${reqTheme.pillBgClass} ${reqTheme.badgeTextClass} shadow-xs ${reqTheme.pillHoverClass}`
                                : 'border-[#D0D5DD] bg-white text-[#667085] hover:border-[#8B5CF6] hover:bg-[#F5F3FF] hover:text-[#6B21A8]'
                            }`}
                          >
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              className="h-3.5 w-3.5"
                              fill={reqTheme ? reqTheme.starFill : 'none'}
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinejoin="round"
                            >
                              <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                            </svg>
                          </button>
                        )}

                        <div className="text-right">
                          <div className="text-[13px] leading-tight font-extrabold text-[#1c2418] tabular-nums">
                            {item.remainingOb.toLocaleString('id-ID')}
                          </div>
                          <div className="text-[9px] font-bold text-[#5c6a53] uppercase">
                            Sisa OB
                          </div>
                        </div>
                      </div>

                      {/* Allocation Chips (JAK 79, SUR 40) */}
                      {allocEntries.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1 pl-8">
                          {allocEntries.map(([dest, qty]) => (
                            <span
                              key={dest}
                              className="rounded-full bg-[#eef6e4] px-2 py-0.5 text-[9px] font-bold text-[#2f5225]"
                            >
                              {dest.slice(0, 3)} {qty}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* PANEL BAWAH (OPSIONAL SWITCH ON/OFF): TABEL GABUNGAN ALOKASI PPIC (IB) & STOCK SO (IB) */}
          {showPpicSoPanel && (
          <section className="flex min-h-[220px] flex-1 flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white shadow-xs md:min-h-0">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E4E7EC] bg-[#F9FAFB] px-3.5 py-2.5 text-[#101828]">
              <span className="truncate text-xs font-bold">
                PPIC &amp; Stock SO: {currentDest}
              </span>
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 rounded-full border border-[#E4E7EC] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#475467]">
                  {unifiedPpicSoRows.length} produk
                </span>
                <button
                  type="button"
                  aria-label="Tutup panel PPIC dan Stock SO"
                  onClick={() => setShowPpicSoPanel(false)}
                  className="cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#344054] transition hover:bg-[#F2F4F7]"
                >
                  Tutup
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              {unifiedPpicSoRows.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-6 text-center text-xs text-[#667085]">
                  <span>Belum ada data alokasi PPIC atau Stock SO.</span>
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-[#F9FAFB]">
                    <tr className="border-b border-[#E4E7EC] text-[10.5px] font-semibold text-[#475467]">
                      <th className="px-3 py-2">Produk</th>
                      <th className="px-2 py-2 text-right">Stock SO (IB)</th>
                      <th className="px-3 py-2 text-right">Minta PPIC (IB)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unifiedPpicSoRows.map((row) => {
                      const soLow =
                        row.hasRequest &&
                        row.ppicRemainingIb > 0 &&
                        row.soStockIb < row.ppicRemainingIb;
                      const soEmpty = row.soStockIb <= 0;

                      return (
                        <tr
                          key={row.key}
                          className={`border-b border-[#EAECF0] transition hover:bg-[#F9FAFB] ${
                            row.fulfilled ? 'opacity-55' : ''
                          }`}
                        >
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              title={`Filter Batch Rilis untuk ${row.product_code}`}
                              onClick={() =>
                                setReleaseSearch((prev) =>
                                  prev.toUpperCase() === row.product_code
                                    ? ''
                                    : row.product_code
                                )
                              }
                              className="cursor-pointer text-left"
                            >
                              <div className="text-xs font-extrabold text-[#1e3317] hover:underline">
                                {row.product_code}
                              </div>
                            </button>
                          </td>

                          <td className="px-2 py-2 text-right tabular-nums">
                            <span
                              className={`inline-block rounded-full px-2 py-0.5 text-[10.5px] font-extrabold ${
                                soEmpty
                                  ? 'bg-[#fbe9e5] text-[#a33a27]'
                                  : soLow
                                  ? 'bg-[#faf0dc] text-[#8a5a08]'
                                  : 'bg-[#eef6e4] text-[#2f5225]'
                              }`}
                            >
                              {soEmpty
                                ? '0 IB'
                                : `${row.soStockIb.toLocaleString('id-ID')} IB`}
                            </span>
                          </td>

                          <td className="px-3 py-2 text-right tabular-nums">
                            {row.hasRequest ? (
                              <span
                                className={`inline-flex items-center justify-end gap-1 text-xs font-extrabold ${
                                  row.fulfilled
                                    ? 'text-[#8b9782] line-through'
                                    : 'text-[#1E40AF]'
                                }`}
                              >
                                {row.fulfilled && (
                                  <svg
                                    aria-hidden="true"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="3"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="h-3 w-3 text-[#4a7c3a]"
                                  >
                                    <path d="M20 6 9 17l-5-5" />
                                  </svg>
                                )}
                                {row.ppicRemainingIb.toLocaleString('id-ID')}{' '}
                                <span className="text-[9.5px] font-bold text-[#5c6a53] no-underline">
                                  IB
                                </span>
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-[#8b9782]">
                                -
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>
          )}
        </aside>
      </div>

      {/* MODAL INPUT QTY TOTAL IB (AUTO ROUNDDOWN PER PALLET BERDASARKAN KOLOM N) */}
      {editingRowIb && (() => {
        const preview = generatePalletSlotsByRundown(
          editingRowIb.value,
          editingRowIb.ibPerOb,
          editingRowIb.ibPerPallet,
          editingRowIb.obPerPallet
        );
        const estKubikasi =
          editingRowIb.ibPerOb > 0 && editingRowIb.kubikasiPerOb > 0
            ? (editingRowIb.value / editingRowIb.ibPerOb) * editingRowIb.kubikasiPerOb
            : 0;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e3317]/40 p-4">
            <form
              onSubmit={handleSaveRowIb}
              className="w-full max-w-sm rounded-2xl border border-[#e1e4d9] bg-white p-5 shadow-xl"
            >
              <h3 className="m-0 text-sm font-extrabold text-[#1e3317] uppercase">
                Input Qty Total IB (Rumus Rundown)
              </h3>
              <p className="mt-1 mb-3 text-xs text-[#5c6a53]">
                Batch <b>{editingRowIb.batchId}</b> ({editingRowIb.productCode}) ·{' '}
                IB/OB: <b>{editingRowIb.ibPerOb}</b> · IB/Palet (Kolom N):{' '}
                <b>{preview.effectiveIbPerPallet.toLocaleString('id-ID')}</b>
              </p>
              <label
                htmlFor="ceklis-edit-row-ib"
                className="mb-1 block text-xs font-bold text-[#1e3317]"
              >
                Jumlah Total IB Batch
              </label>
              <input
                id="ceklis-edit-row-ib"
                type="number"
                min={0}
                autoFocus
                value={editingRowIb.value}
                onChange={(e) =>
                  setEditingRowIb((prev) =>
                    prev ? { ...prev, value: Number(e.target.value) } : null
                  )
                }
                className="h-11 w-full rounded-xl border-2 border-[#1e3317] px-3 text-center text-base font-extrabold text-[#1e3317] focus:outline-none"
              />

              {/* Preview Hasil Pecahan Palet ROUNDDOWN */}
              <div className="mt-3 rounded-xl border border-[#e1e4d9] bg-[#f6faf0] p-2.5 text-[11px] text-[#1e3317]">
                <div className="font-extrabold">
                  Hasil Rundown: {preview.totalObUtuh} OB Utuh ({preview.pallets.length} Palet)
                  {preview.totalRecehIb > 0 ? ` + Eceran ${preview.totalRecehIb} IB` : ''}
                </div>
                {preview.pallets.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {preview.pallets.map((p) => (
                      <span
                        key={p.palletNo}
                        className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#2f5225] ring-1 ring-[#e1e4d9]"
                      >
                        P{p.palletNo}: {p.plannedOb} OB
                      </span>
                    ))}
                  </div>
                )}
                {estKubikasi > 0 && (
                  <div className="mt-1 text-[10.5px] font-semibold text-[#5c6a53]">
                    Estimasi Kubikasi (Kolom G): <b>{estKubikasi.toFixed(2)} m3</b>
                  </div>
                )}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditingRowIb(null)}
                  className="min-h-[40px] rounded-xl border border-[#e1e4d9] bg-white text-xs font-bold text-[#1e3317] hover:bg-[#f6faf0]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] rounded-xl bg-[#1e3317] text-xs font-extrabold text-white uppercase hover:bg-[#2f5225]"
                >
                  Terapkan Rundown
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* MODAL EDIT OB/BATCH CEPAT (Bila operator ingin ubah/split OB setelah klik +) */}
      {editingRowOb && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e3317]/40 p-4">
          <form
            onSubmit={handleSaveRowOb}
            className="w-full max-w-xs rounded-2xl border border-[#e1e4d9] bg-white p-5 shadow-xl"
          >
            <h3 className="m-0 text-sm font-extrabold text-[#1e3317] uppercase">
              Ubah Jumlah OB Batch
            </h3>
            <p className="mt-1 mb-3 text-xs text-[#5c6a53]">
              Batch <b>{editingRowOb.batchId}</b>
            </p>
            <label
              htmlFor="ceklis-edit-row-ob"
              className="mb-1 block text-xs font-bold text-[#1e3317]"
            >
              Jumlah OB Kirim
            </label>
            <input
              id="ceklis-edit-row-ob"
              type="number"
              min={1}
              autoFocus
              value={editingRowOb.value}
              onChange={(e) =>
                setEditingRowOb((prev) =>
                  prev ? { ...prev, value: Number(e.target.value) } : null
                )
              }
              className="h-11 w-full rounded-xl border-2 border-[#1e3317] px-3 text-center text-base font-extrabold text-[#1e3317] focus:outline-none"
            />
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditingRowOb(null)}
                className="min-h-[40px] rounded-xl border border-[#e1e4d9] bg-white text-xs font-bold text-[#1e3317] hover:bg-[#f6faf0]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-[#1e3317] text-xs font-extrabold text-white uppercase hover:bg-[#2f5225]"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL EDIT PARSIAL PALET */}
      {editingPallet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e3317]/40 p-4">
          <form
            onSubmit={handleSavePartialPallet}
            className="w-full max-w-xs rounded-2xl border border-[#e1e4d9] bg-white p-5 shadow-xl"
          >
            <h3 className="m-0 text-sm font-extrabold text-[#1e3317] uppercase">
              Edit Muat Palet {editingPallet.palletNo}
            </h3>
            <p className="mt-1 mb-3 text-xs text-[#5c6a53]">
              <b>{editingPallet.batchId}</b> · Standar <b>{editingPallet.plannedOb} OB</b> (0 = batal)
            </p>
            <label
              htmlFor="ceklis-edit-ob"
              className="mb-1 block text-xs font-bold text-[#1e3317]"
            >
              Jumlah OB Aktual Masuk
            </label>
            <input
              id="ceklis-edit-ob"
              type="number"
              min={0}
              max={editingPallet.plannedOb * 2}
              autoFocus
              value={editingPallet.value}
              onChange={(e) =>
                setEditingPallet((prev) =>
                  prev ? { ...prev, value: Number(e.target.value) } : null
                )
              }
              className="h-11 w-full rounded-xl border-2 border-[#1e3317] px-3 text-center text-base font-extrabold text-[#1e3317] focus:outline-none"
            />
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditingPallet(null)}
                className="min-h-[40px] rounded-xl border border-[#e1e4d9] bg-white text-xs font-bold text-[#1e3317] hover:bg-[#f6faf0]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-[#1e3317] text-xs font-extrabold text-white uppercase hover:bg-[#2f5225]"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL EDIT ECERAN */}
      {editingEceran && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e3317]/40 p-4">
          <form
            onSubmit={handleSavePartialEceran}
            className="w-full max-w-xs rounded-2xl border border-[#e1e4d9] bg-white p-5 shadow-xl"
          >
            <h3 className="m-0 text-sm font-extrabold text-[#1e3317] uppercase">
              Edit Eceran Masuk
            </h3>
            <p className="mt-1 mb-3 text-xs text-[#5c6a53]">
              <b>{editingEceran.batchId}</b> · Rencana <b>{editingEceran.planned} IB</b> (0 = batal)
            </p>
            <label
              htmlFor="ceklis-edit-eceran"
              className="mb-1 block text-xs font-bold text-[#1e3317]"
            >
              Jumlah Eceran Masuk (IB)
            </label>
            <input
              id="ceklis-edit-eceran"
              type="number"
              min={0}
              autoFocus
              value={editingEceran.value}
              onChange={(e) =>
                setEditingEceran((prev) =>
                  prev ? { ...prev, value: Number(e.target.value) } : null
                )
              }
              className="h-11 w-full rounded-xl border-2 border-[#1e3317] px-3 text-center text-base font-extrabold text-[#1e3317] focus:outline-none"
            />
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditingEceran(null)}
                className="min-h-[40px] rounded-xl border border-[#e1e4d9] bg-white text-xs font-bold text-[#1e3317] hover:bg-[#f6faf0]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-[#1e3317] text-xs font-extrabold text-white uppercase hover:bg-[#2f5225]"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}
      {/* MODAL KONFIRMASI SELESAI MUAT + HAPUS STAGING (LAPIS 1) */}
      {finalizeConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e3317]/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#e1e4d9] bg-white p-5 shadow-2xl">
            <h3 className="m-0 text-sm font-black text-[#1e3317] uppercase">
              Konfirmasi Selesai Muat ({currentDest})
            </h3>
            <div className="mt-2.5 flex flex-wrap gap-2 text-xs font-bold text-[#1c2418]">
              <span className="rounded-lg bg-[#f6faf0] px-2.5 py-1 ring-1 ring-[#e1e4d9]">
                {tableFooterStats.totalBatch} Batch
              </span>
              <span className="rounded-lg bg-[#f6faf0] px-2.5 py-1 ring-1 ring-[#e1e4d9]">
                {tableFooterStats.totalObLoaded}/{tableFooterStats.totalObPlanned} OB
              </span>
              <span className="rounded-lg bg-[#f6faf0] px-2.5 py-1 ring-1 ring-[#e1e4d9]">
                {tableFooterStats.totalPalletsLoaded} Palet
              </span>
            </div>

            {allowClearStaging && matchingStagingBatches.length > 0 ? (
              <div className="mt-4 rounded-xl border border-[#F59E0B] bg-[#FFFBEB] p-3">
                <div className="text-xs font-black text-[#92400E] uppercase">
                  Hapus batch ini dari Staging? ({matchingStagingBatches.length})
                </div>
                <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
                  {matchingStagingBatches.map((m) => (
                    <label
                      key={m.batch_id}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-[#333333] ring-1 ring-[#FDE68A]"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(clearStagingChecks[m.batch_id])}
                          onChange={(e) =>
                            setClearStagingChecks((prev) => ({
                              ...prev,
                              [m.batch_id]: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-[#1e3317]"
                        />
                        <span className="font-mono font-black">{m.batch_id}</span>
                      </span>
                      <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10.5px] font-black text-[#92400E]">
                        {m.stagingPallets} Plt Staging
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-[#e1e4d9] bg-[#f6faf0] px-3 py-2 text-xs font-semibold text-[#5c6a53]">
                Tidak ada batch termuat yang tercatat di area Staging.
              </div>
            )}

            <div className="mt-4 flex flex-col gap-2">
              {allowClearStaging && matchingStagingBatches.length > 0 ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleFinalizeMuat(true)}
                    className="min-h-[42px] w-full cursor-pointer rounded-xl bg-[#87BD40] px-4 text-xs font-black text-[#111827] uppercase shadow-xs hover:brightness-95 disabled:opacity-50"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan Muat & Hapus Staging'}
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleFinalizeMuat(false)}
                      className="min-h-[38px] cursor-pointer rounded-xl border border-[#1e3317] bg-white px-3 text-xs font-extrabold text-[#1e3317] hover:bg-[#f6faf0] disabled:opacity-50"
                    >
                      Simpan Saja (Tetap di Staging)
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setFinalizeConfirmOpen(false)}
                      className="min-h-[38px] cursor-pointer rounded-xl border border-[#e1e4d9] bg-white px-3 text-xs font-bold text-[#5c6a53] hover:bg-gray-50"
                    >
                      Batal
                    </button>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setFinalizeConfirmOpen(false)}
                    className="min-h-[40px] cursor-pointer rounded-xl border border-[#e1e4d9] bg-white text-xs font-bold text-[#1e3317] hover:bg-[#f6faf0]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleFinalizeMuat(false)}
                    className="min-h-[40px] cursor-pointer rounded-xl bg-[#1e3317] text-xs font-extrabold text-white uppercase hover:bg-[#2f5225] disabled:opacity-50"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan Sesi Muat'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
