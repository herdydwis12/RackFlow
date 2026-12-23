'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { extractProductCode5 } from './muat/types';
import DateInputDMY, { formatIsoToDMY } from './DateInputDMY';
import {
  DEFAULT_BIGMAMA_MAX_PALLETS,
  FLEET_DCS,
  aggregateKeepItemsByProduct,
  autoAssignBigmama,
  buildTruckSlotsFromCounts,
  computeProductFleetMetrics,
  evaluateFleetFit,
  formatFleetSummaryShort,
  formatWhatsAppFleetOrder,
  normalizeFleetDc,
  recommendRentalFleet,
  round3,
  type FleetDcKey,
  type KeepItemRecord,
  type ProductFleetSpec,
  type RentalFleetCounts,
  type TruckSlotRecord,
} from '@/lib/fleetPlanner';

interface PalletLite {
  batch_id: string;
  level: number | string;
  lane: string;
  deep: number;
  status: string;
  destination: string;
}

interface FleetDispatchPlanRow {
  id: string;
  plan_date: string;
  destination: FleetDcKey;
  bigmama_enabled: boolean;
  bigmama_max_pallets: number;
  bigmama_pallets_used: number;
  bigmama_m3: number;
  total_balance_ib: number;
  total_balance_m3: number;
  keep_today_ib: number;
  keep_today_m3: number;
  remaining_m3: number;
  count_bigmama: number;
  count_cdd: number;
  count_fuso: number;
  count_bup: number;
  trucks_detail: TruckSlotRecord[] | null;
  bigmama_items: Array<{ product_code: string; qty_ib: number; pallets: number; m3: number }> | null;
  keep_items: KeepItemRecord[] | null;
  notes: string | null;
  updated_by: string | null;
  updated_at: string;
}

interface LedgerRowLite {
  entry_date: string;
  destination: string;
  product_code: string;
  product_name: string | null;
  entry_type: string;
  delta_ib: number;
}

interface DcPlanDraft {
  bigmamaEnabled: boolean;
  bigmamaMaxPallets: number;
  bigmamaCount: number;
  keepIbByProd: Record<string, number>;
  rawKeepItems: KeepItemRecord[];
  bigmamaPalletsByProd: Record<string, number>;
  manualCounts: RentalFleetCounts | null;
  notes: string;
  hydratedFromDb: boolean;
}

interface FleetOrderPanelProps {
  pallets: PalletLite[];
  masterCodeNames: Record<string, string>;
  currentUserId: string;
  currentUserName: string;
  canWrite: boolean;
  onGoToKeepMobil?: () => void;
  onShowToast: (title: string, message: string, type?: 'ok' | 'error' | 'info') => void;
}

const CRATE_COLORS = [
  '#15803D',
  '#2563EB',
  '#7C3AED',
  '#0891B2',
  '#D97706',
  '#DB2777',
  '#0D9488',
  '#4F46E5',
];

function getCrateColor(code: string): string {
  let h = 0;
  for (let i = 0; i < code.length; i++) h = (h * 31 + code.charCodeAt(i)) % 997;
  return CRATE_COLORS[Math.abs(h) % CRATE_COLORS.length];
}

function getOffsetIsoDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function cleanCode(val: unknown): string {
  return String(val ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim()
    .toUpperCase();
}

function makeDefaultDcDraft(dc: FleetDcKey): DcPlanDraft {
  const meta = FLEET_DCS.find((d) => d.key === dc);
  const bmOn = Boolean(meta?.defaultBigmama);
  return {
    bigmamaEnabled: bmOn,
    bigmamaMaxPallets: DEFAULT_BIGMAMA_MAX_PALLETS,
    bigmamaCount: bmOn ? 1 : 0,
    keepIbByProd: {},
    rawKeepItems: [],
    bigmamaPalletsByProd: {},
    manualCounts: null,
    notes: '',
    hydratedFromDb: false,
  };
}

function makeDefaultDraftMap(): Record<FleetDcKey, DcPlanDraft> {
  return {
    DC1: makeDefaultDcDraft('DC1'),
    DC2: makeDefaultDcDraft('DC2'),
    DC3: makeDefaultDcDraft('DC3'),
    STUFFING: makeDefaultDcDraft('STUFFING'),
  };
}

export default function FleetOrderPanel({
  pallets,
  masterCodeNames,
  currentUserId,
  currentUserName,
  canWrite,
  onGoToKeepMobil,
  onShowToast,
}: FleetOrderPanelProps) {
  const [planDate, setPlanDate] = useState<string>(() => getOffsetIsoDate(1));
  const [activeDc, setActiveDc] = useState<FleetDcKey>('DC1');
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingDc, setSavingDc] = useState<FleetDcKey | 'ALL' | null>(null);

  const [ledgerRows, setLedgerRows] = useState<LedgerRowLite[]>([]);
  const [specsByCode, setSpecsByCode] = useState<Record<string, ProductFleetSpec>>({});
  const [drafts, setDrafts] = useState<Record<FleetDcKey, DcPlanDraft>>(makeDefaultDraftMap);

  const fetchAllData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [
        { data: ledData, error: ledErr },
        { data: specData, error: specErr },
        { data: mcData, error: mcErr },
        { data: planData, error: planErr },
      ] = await Promise.all([
        supabase
          .from('ppic_allocation_ledger')
          .select('entry_date, destination, product_code, product_name, entry_type, delta_ib')
          .order('created_at', { ascending: false })
          .limit(4000),
        supabase
          .from('muat_product_specs')
          .select(
            'product_code, product_name, ib_per_ob, kubikasi_per_ob, ib_per_batch, ib_per_pallet, ob_per_pallet, default_ob_per_batch, bigmama_pallets_per_batch'
          )
          .limit(2000),
        supabase
          .from('master_codes')
          .select('unique_code, product_name, default_pallet_qty, raw_specs')
          .limit(2000),
        supabase.from('fleet_dispatch_plans').select('*').eq('plan_date', planDate),
      ]);

      if (ledErr) throw ledErr;
      if (specErr) throw specErr;
      if (mcErr) throw mcErr;
      if (planErr) throw planErr;

      setLedgerRows((ledData || []) as LedgerRowLite[]);

      const specMap: Record<string, ProductFleetSpec> = {};
      (mcData || []).forEach((m: any) => {
        const code = cleanCode(m.unique_code);
        if (!code) return;
        const rs = m.raw_specs || {};
        specMap[code] = {
          product_code: code,
          product_name: String(m.product_name || code).trim(),
          ib_per_ob: Math.max(0, Number(rs.ib_per_ob) || 0),
          kubikasi_per_ob: Math.max(0, Number(rs.kubikasi) || 0),
          ib_per_batch: Math.max(0, Number(rs.ib_per_batch) || 0),
          ib_per_pallet: Math.max(0, Number(rs.ib_per_pallet) || 0),
          ob_per_pallet: Math.max(0, Number(rs.ob_per_pallet) || 0),
          default_ob_per_batch: 0,
          bigmama_pallets_per_batch: Math.max(0, Number(rs.bigmama_pallets_per_batch) || 0),
          default_pallet_qty: Math.max(1, Number(m.default_pallet_qty) || 1),
        };
      });

      (specData || []).forEach((s: any) => {
        const code = cleanCode(s.product_code);
        if (!code) return;
        const prev = specMap[code];
        specMap[code] = {
          product_code: code,
          product_name: String(s.product_name || prev?.product_name || code).trim(),
          ib_per_ob: Number(s.ib_per_ob) > 0 ? Number(s.ib_per_ob) : prev?.ib_per_ob || 0,
          kubikasi_per_ob:
            Number(s.kubikasi_per_ob) > 0
              ? Number(s.kubikasi_per_ob)
              : prev?.kubikasi_per_ob || 0,
          ib_per_batch:
            Number(s.ib_per_batch) > 0 ? Number(s.ib_per_batch) : prev?.ib_per_batch || 0,
          ib_per_pallet:
            Number(s.ib_per_pallet) > 0 ? Number(s.ib_per_pallet) : prev?.ib_per_pallet || 0,
          ob_per_pallet:
            Number(s.ob_per_pallet) > 0 ? Number(s.ob_per_pallet) : prev?.ob_per_pallet || 0,
          default_ob_per_batch: Math.max(0, Number(s.default_ob_per_batch) || 0),
          bigmama_pallets_per_batch:
            Number(s.bigmama_pallets_per_batch) > 0
              ? Number(s.bigmama_pallets_per_batch)
              : prev?.bigmama_pallets_per_batch || 0,
          default_pallet_qty: prev?.default_pallet_qty || 1,
        };
      });
      setSpecsByCode(specMap);

      const nextSaved: Partial<Record<FleetDcKey, FleetDispatchPlanRow>> = {};
      (planData || []).forEach((row: any) => {
        nextSaved[normalizeFleetDc(row.destination)] = row as FleetDispatchPlanRow;
      });

      setDrafts(() => {
        const fresh = makeDefaultDraftMap();
        FLEET_DCS.forEach(({ key: dc }) => {
          const saved = nextSaved[dc];
          if (!saved) return;
          const rawKeepItems: KeepItemRecord[] = Array.isArray(saved.keep_items)
            ? saved.keep_items
            : [];
          const keepMap = aggregateKeepItemsByProduct(rawKeepItems);
          const bmMap: Record<string, number> = {};
          (saved.bigmama_items || []).forEach((it) => {
            const c = cleanCode(it.product_code);
            if (c && Number(it.pallets) > 0) bmMap[c] = Math.round(Number(it.pallets));
          });
          const hasAnyRentalCount =
            Number(saved.count_cdd || 0) +
              Number(saved.count_fuso || 0) +
              Number(saved.count_bup || 0) >
            0;
          fresh[dc] = {
            bigmamaEnabled: Boolean(saved.bigmama_enabled),
            bigmamaMaxPallets: Math.max(0, Number(saved.bigmama_max_pallets ?? 36)),
            bigmamaCount: Math.max(0, Number(saved.count_bigmama || 0)),
            keepIbByProd: keepMap,
            rawKeepItems,
            bigmamaPalletsByProd: bmMap,
            manualCounts: hasAnyRentalCount
              ? {
                  cdd: Math.max(0, Number(saved.count_cdd || 0)),
                  fuso: Math.max(0, Number(saved.count_fuso || 0)),
                  bup: Math.max(0, Number(saved.count_bup || 0)),
                }
              : null,
            notes: saved.notes || '',
            hydratedFromDb: Object.keys(bmMap).length > 0 || hasAnyRentalCount,
          };
        });
        return fresh;
      });
    } catch (err: any) {
      setLoadError(err?.message || 'Gagal memuat data order mobil.');
    } finally {
      setLoading(false);
    }
  }, [planDate]);

  useEffect(() => {
    fetchAllData();
    const ch = supabase
      .channel(`realtime_fleet_game_${planDate}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ppic_allocation_ledger' },
        () => fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'fleet_dispatch_plans' },
        () => fetchAllData()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [fetchAllData, planDate]);

  const rackReleaseCountByProd = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    pallets.forEach((p) => {
      if (String(p.status || '').trim().toLowerCase() !== 'release') return;
      const b = cleanCode(p.batch_id);
      if (!b) return;
      const code = extractProductCode5(b);
      if (!sets.has(code)) sets.set(code, new Set());
      sets.get(code)!.add(b);
    });
    const out: Record<string, number> = {};
    sets.forEach((s, k) => {
      out[k] = s.size;
    });
    return out;
  }, [pallets]);

  const activeBalancesByDc = useMemo(() => {
    const raw: Record<FleetDcKey, Map<string, { ib: number; name: string }>> = {
      DC1: new Map(),
      DC2: new Map(),
      DC3: new Map(),
      STUFFING: new Map(),
    };

    ledgerRows.forEach((row) => {
      const code = cleanCode(row.product_code);
      if (!code) return;
      const dc = normalizeFleetDc(row.destination);
      const bucket = raw[dc];
      const prev = bucket.get(code) || {
        ib: 0,
        name: row.product_name || masterCodeNames[code] || code,
      };
      const delta =
        row.entry_type === 'SHIPPED'
          ? -Math.abs(Number(row.delta_ib || 0))
          : Number(row.delta_ib || 0);
      prev.ib += delta;
      bucket.set(code, prev);
    });

    const out: Record<
      FleetDcKey,
      Array<{ productCode: string; productName: string; saldoIb: number }>
    > = { DC1: [], DC2: [], DC3: [], STUFFING: [] };

    FLEET_DCS.forEach(({ key: dc }) => {
      raw[dc].forEach((val, code) => {
        const safeIb = Math.max(0, Math.round(val.ib));
        if (safeIb > 0) {
          out[dc].push({
            productCode: code,
            productName: specsByCode[code]?.product_name || val.name || masterCodeNames[code] || code,
            saldoIb: safeIb,
          });
        }
      });
      out[dc].sort((a, b) => b.saldoIb - a.saldoIb || a.productCode.localeCompare(b.productCode));
    });

    return out;
  }, [ledgerRows, masterCodeNames, specsByCode]);

  const dcComputed = useMemo(() => {
    const result = {} as Record<
      FleetDcKey,
      {
        rows: Array<{
          productCode: string;
          productName: string;
          saldoIb: number;
          saldoM3: number;
          keepIb: number;
          keepM3: number;
          tomorrowIb: number;
          tomorrowM3: number;
          tomorrowPallets: number;
          bigmamaPallets: number;
          bigmamaIb: number;
          bigmamaM3: number;
          rentalIb: number;
          rentalM3: number;
          releaseBatches: number;
          color: string;
        }>;
        totalSaldoIb: number;
        totalSaldoM3: number;
        totalKeepIb: number;
        totalKeepM3: number;
        totalTomorrowM3: number;
        bigmamaEnabled: boolean;
        bigmamaMaxPallets: number;
        bigmamaCount: number;
        bigmamaPalletsUsed: number;
        bigmamaM3: number;
        rentalM3: number;
        recommendation: ReturnType<typeof recommendRentalFleet>;
        effectiveCounts: RentalFleetCounts;
        isManualOverride: boolean;
        fit: ReturnType<typeof evaluateFleetFit>;
        bigmamaOverload: boolean;
      }
    >;

    FLEET_DCS.forEach(({ key: dc }) => {
      const draft = drafts[dc];
      const baseItems = activeBalancesByDc[dc];

      const prelim = baseItems.map((item) => {
        const spec = specsByCode[item.productCode];
        const saldoMetrics = computeProductFleetMetrics(item.saldoIb, spec);
        const keepIb = Math.min(item.saldoIb, Math.max(0, Math.round(draft.keepIbByProd[item.productCode] || 0)));
        const keepShare = item.saldoIb > 0 ? keepIb / item.saldoIb : 0;
        const keepM3 = round3(saldoMetrics.m3 * keepShare);
        const tomorrowIb = Math.max(0, item.saldoIb - keepIb);
        const tomorrowMetrics = computeProductFleetMetrics(tomorrowIb, spec);

        return {
          productCode: item.productCode,
          productName: item.productName,
          saldoIb: item.saldoIb,
          saldoM3: saldoMetrics.m3,
          keepIb,
          keepM3,
          tomorrowIb,
          tomorrowM3: tomorrowMetrics.m3,
          tomorrowPallets: tomorrowMetrics.bigmamaPallets,
          releaseBatches: rackReleaseCountByProd[item.productCode] || 0,
          color: getCrateColor(item.productCode),
        };
      });

      const effectiveBigmamaMax = Math.max(
        0,
        draft.bigmamaMaxPallets * Math.max(1, draft.bigmamaCount || 1)
      );
      const hasExplicitBmMap =
        draft.hydratedFromDb || Object.keys(draft.bigmamaPalletsByProd).length > 0;
      const autoBmMap =
        draft.bigmamaEnabled && !hasExplicitBmMap
          ? autoAssignBigmama(
              prelim.map((p) => ({
                productCode: p.productCode,
                tomorrowPallets: p.tomorrowPallets,
                tomorrowM3: p.tomorrowM3,
              })),
              effectiveBigmamaMax
            )
          : draft.bigmamaPalletsByProd;

      let totalSaldoIb = 0;
      let totalSaldoM3 = 0;
      let totalKeepIb = 0;
      let totalKeepM3 = 0;
      let totalTomorrowM3 = 0;
      let bigmamaPalletsUsed = 0;
      let bigmamaM3 = 0;
      let rentalM3 = 0;

      const rows = prelim.map((p) => {
        const rawBmPlt = draft.bigmamaEnabled
          ? Math.max(0, Math.round(autoBmMap[p.productCode] || 0))
          : 0;
        const bmPlt = Math.min(p.tomorrowPallets, rawBmPlt);
        const bmShare = p.tomorrowPallets > 0 ? Math.min(1, bmPlt / p.tomorrowPallets) : 0;
        const bmM3 = round3(p.tomorrowM3 * bmShare);
        const bmIb = Math.round(p.tomorrowIb * bmShare);
        const rM3 = round3(Math.max(0, p.tomorrowM3 - bmM3));
        const rIb = Math.max(0, p.tomorrowIb - bmIb);

        totalSaldoIb += p.saldoIb;
        totalSaldoM3 += p.saldoM3;
        totalKeepIb += p.keepIb;
        totalKeepM3 += p.keepM3;
        totalTomorrowM3 += p.tomorrowM3;
        bigmamaPalletsUsed += bmPlt;
        bigmamaM3 += bmM3;
        rentalM3 += rM3;

        return {
          ...p,
          bigmamaPallets: bmPlt,
          bigmamaIb: bmIb,
          bigmamaM3: bmM3,
          rentalIb: rIb,
          rentalM3: rM3,
        };
      });

      const recommendation = recommendRentalFleet(round3(rentalM3));
      const effectiveCounts = draft.manualCounts ?? recommendation.counts;
      const fit = evaluateFleetFit(round3(rentalM3), effectiveCounts);
      const effectiveBmCount =
        draft.bigmamaEnabled && (totalTomorrowM3 > 0.01 || draft.hydratedFromDb)
          ? Math.max(1, draft.bigmamaCount)
          : 0;

      result[dc] = {
        rows,
        totalSaldoIb,
        totalSaldoM3: round3(totalSaldoM3),
        totalKeepIb,
        totalKeepM3: round3(totalKeepM3),
        totalTomorrowM3: round3(totalTomorrowM3),
        bigmamaEnabled: draft.bigmamaEnabled,
        bigmamaMaxPallets: effectiveBigmamaMax,
        bigmamaCount: effectiveBmCount,
        bigmamaPalletsUsed,
        bigmamaM3: round3(bigmamaM3),
        rentalM3: round3(rentalM3),
        recommendation,
        effectiveCounts,
        isManualOverride: draft.manualCounts !== null,
        fit,
        bigmamaOverload: draft.bigmamaEnabled && bigmamaPalletsUsed > effectiveBigmamaMax,
      };
    });

    return result;
  }, [activeBalancesByDc, drafts, specsByCode, rackReleaseCountByProd]);

  const activeData = dcComputed[activeDc];
  const activeDraft = drafts[activeDc];

  // Hanya tampilkan peti produk yang masih punya sisa besok (tomorrowIb > 0)
  const crateRows = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return activeData.rows
      .filter((r) => r.tomorrowIb > 0)
      .filter((r) => (!q ? true : r.productCode.includes(q)))
      .sort((a, b) => {
        if (b.bigmamaPallets > 0 !== a.bigmamaPallets > 0) {
          return b.bigmamaPallets > 0 ? 1 : -1;
        }
        return b.tomorrowM3 - a.tomorrowM3;
      });
  }, [activeData.rows, searchQuery]);

  // Visual blocks inside the Bigmama 36-slot (or 72-slot) trailer bay!
  const bigmamaSlotBlocks = useMemo(() => {
    const blocks: Array<{ code: string; color: string; index: number }> = [];
    activeData.rows.forEach((r) => {
      for (let i = 0; i < r.bigmamaPallets; i++) {
        blocks.push({ code: r.productCode, color: r.color, index: i + 1 });
      }
    });
    return blocks;
  }, [activeData.rows]);

  const updateDcDraft = (dc: FleetDcKey, updater: (prev: DcPlanDraft) => DcPlanDraft) => {
    setDrafts((prev) => ({ ...prev, [dc]: updater(prev[dc]) }));
  };

  const setBigmamaPalletsForProduct = (code: string, nextPlt: number, maxPlt: number) => {
    if (!canWrite) return;
    const clamped = Math.max(0, Math.min(maxPlt, Math.round(nextPlt || 0)));
    const snap: Record<string, number> = {};
    activeData.rows.forEach((r) => {
      if (r.bigmamaPallets > 0) snap[r.productCode] = r.bigmamaPallets;
    });
    if (clamped <= 0) delete snap[code];
    else snap[code] = clamped;

    updateDcDraft(activeDc, (prev) => ({
      ...prev,
      bigmamaEnabled: true,
      bigmamaCount: Math.max(1, prev.bigmamaCount),
      hydratedFromDb: true,
      bigmamaPalletsByProd: snap,
      manualCounts: null,
    }));
  };

  // 1-TAP GAME INTERACTION: Ketuk peti -> masuk ke Bigmama (sejauh sisa slot) atau keluarkan!
  const handleTapCrate = (row: (typeof activeData.rows)[number]) => {
    if (!canWrite) return;
    if (!activeData.bigmamaEnabled) {
      onShowToast('Bigmama Nonaktif', 'Aktifkan dulu truk Bigmama di sebelah kanan untuk memuat palet.', 'info');
      return;
    }
    if (row.bigmamaPallets > 0) {
      setBigmamaPalletsForProduct(row.productCode, 0, row.tomorrowPallets);
      return;
    }
    const freeSlots = Math.max(0, activeData.bigmamaMaxPallets - activeData.bigmamaPalletsUsed);
    if (freeSlots <= 0) {
      onShowToast('Bigmama Sudah Penuh', `Kapasitas ${activeData.bigmamaMaxPallets} palet sudah penuh.`, 'info');
      return;
    }
    const loadNow = Math.min(row.tomorrowPallets, freeSlots);
    setBigmamaPalletsForProduct(row.productCode, loadNow, row.tomorrowPallets);
  };

  const handleAutoFillBigmama = () => {
    if (!canWrite) return;
    const maxPlt = Math.max(
      DEFAULT_BIGMAMA_MAX_PALLETS,
      activeDraft.bigmamaMaxPallets * Math.max(1, activeDraft.bigmamaCount || 1)
    );
    const optimal = autoAssignBigmama(
      activeData.rows.map((r) => ({
        productCode: r.productCode,
        tomorrowPallets: r.tomorrowPallets,
        tomorrowM3: r.tomorrowM3,
      })),
      maxPlt
    );
    updateDcDraft(activeDc, (prev) => ({
      ...prev,
      bigmamaEnabled: true,
      bigmamaCount: Math.max(1, prev.bigmamaCount),
      hydratedFromDb: true,
      bigmamaPalletsByProd: optimal,
      manualCounts: null,
    }));
    onShowToast('Bigmama Terisi Otomatis', `Slot diisi optimal hingga ${maxPlt} palet.`, 'ok');
  };

  const handleClearBigmama = () => {
    if (!canWrite) return;
    updateDcDraft(activeDc, (prev) => ({
      ...prev,
      hydratedFromDb: true,
      bigmamaPalletsByProd: {},
      manualCounts: null,
    }));
  };

  // Hitung ulang otomatis Bigmama (36 plt) + kombinasi mobil sewa optimal untuk SEMUA DC sekaligus
  const handleAutoRecommendAllDcs = () => {
    if (!canWrite) return;
    setDrafts((prev) => {
      const next = { ...prev };
      FLEET_DCS.forEach(({ key: dc, defaultBigmama }) => {
        const current = prev[dc];
        const comp = dcComputed[dc];
        const hasCargo = comp.totalTomorrowM3 > 0.01;
        const useBm = hasCargo && (current.bigmamaEnabled || Boolean(defaultBigmama));
        const bmCount = useBm ? Math.max(1, current.bigmamaCount || 1) : 0;
        const maxPlt = Math.max(
          DEFAULT_BIGMAMA_MAX_PALLETS,
          (current.bigmamaMaxPallets || DEFAULT_BIGMAMA_MAX_PALLETS) * Math.max(1, bmCount)
        );
        const optimalBm = useBm
          ? autoAssignBigmama(
              comp.rows.map((r) => ({
                productCode: r.productCode,
                tomorrowPallets: r.tomorrowPallets,
                tomorrowM3: r.tomorrowM3,
              })),
              maxPlt
            )
          : {};
        next[dc] = {
          ...current,
          bigmamaEnabled: useBm,
          bigmamaCount: bmCount,
          hydratedFromDb: false,
          bigmamaPalletsByProd: optimalBm,
          manualCounts: null,
        };
      });
      return next;
    });
    onShowToast(
      'Rekomendasi Semua DC Siap',
      'Bigmama & kombinasi mobil sewa optimal semua DC sudah dihitung otomatis.',
      'ok'
    );
  };

  const handleAdjustRental = (key: keyof RentalFleetCounts, delta: number) => {
    if (!canWrite) return;
    const base = activeData.effectiveCounts;
    updateDcDraft(activeDc, (prev) => ({
      ...prev,
      manualCounts: {
        ...base,
        [key]: Math.max(0, Math.min(20, (base[key] || 0) + delta)),
      },
    }));
  };

  const buildSavePayload = (dc: FleetDcKey) => {
    const comp = dcComputed[dc];
    const draft = drafts[dc];
    const counts = {
      bigmama: comp.bigmamaCount,
      cdd: comp.effectiveCounts.cdd,
      fuso: comp.effectiveCounts.fuso,
      bup: comp.effectiveCounts.bup,
    };

    return {
      plan_date: planDate,
      destination: dc,
      bigmama_enabled: comp.bigmamaEnabled,
      bigmama_max_pallets: draft.bigmamaMaxPallets,
      bigmama_pallets_used: comp.bigmamaPalletsUsed,
      bigmama_m3: comp.bigmamaM3,
      total_balance_ib: comp.totalSaldoIb,
      total_balance_m3: comp.totalSaldoM3,
      keep_today_ib: comp.totalKeepIb,
      keep_today_m3: comp.totalKeepM3,
      remaining_m3: comp.rentalM3,
      count_bigmama: counts.bigmama,
      count_cdd: counts.cdd,
      count_fuso: counts.fuso,
      count_bup: counts.bup,
      trucks_detail: buildTruckSlotsFromCounts(dc, counts, draft.bigmamaMaxPallets),
      bigmama_items: comp.rows
        .filter((r) => r.bigmamaPallets > 0)
        .map((r) => ({
          product_code: r.productCode,
          qty_ib: r.bigmamaIb,
          pallets: r.bigmamaPallets,
          m3: r.bigmamaM3,
        })),
      keep_items:
        draft.rawKeepItems.length > 0
          ? draft.rawKeepItems
          : comp.rows
              .filter((r) => r.keepIb > 0)
              .map((r) => ({
                product_code: r.productCode,
                qty_ib: r.keepIb,
                m3: r.keepM3,
              })),
      notes: draft.notes.trim() || null,
      updated_by: currentUserName || 'Logistik',
      updated_by_id: currentUserId || null,
      updated_at: new Date().toISOString(),
    };
  };

  const handleSavePlans = async (target: FleetDcKey | 'ALL') => {
    if (!canWrite) return;
    setSavingDc(target);
    try {
      const targets: FleetDcKey[] =
        target === 'ALL' ? FLEET_DCS.map((d) => d.key) : [target];
      const { error } = await supabase
        .from('fleet_dispatch_plans')
        .upsert(targets.map(buildSavePayload), { onConflict: 'plan_date,destination' });
      if (error) throw error;
      onShowToast(
        'Order Mobil Dikunci',
        target === 'ALL'
          ? `Semua pesanan DC (${formatIsoToDMY(planDate)}) tersimpan.`
          : `Pesanan ${target} (${formatIsoToDMY(planDate)}) tersimpan.`,
        'ok'
      );
      await fetchAllData();
    } catch (err: any) {
      onShowToast('Gagal Simpan', err?.message || 'Cek koneksi.', 'error');
    } finally {
      setSavingDc(null);
    }
  };

  const handleCopyWhatsApp = async (scope: FleetDcKey | 'ALL') => {
    const dcList = scope === 'ALL' ? FLEET_DCS : FLEET_DCS.filter((d) => d.key === scope);
    const text = formatWhatsAppFleetOrder(
      formatIsoToDMY(planDate) || planDate,
      dcList.map((m) => {
        const c = dcComputed[m.key];
        return {
          dc: m.key,
          label: m.label,
          bigmamaCount: c.bigmamaCount,
          bigmamaPalletsUsed: c.bigmamaPalletsUsed,
          bigmamaMaxPallets: c.bigmamaMaxPallets,
          bigmamaM3: c.bigmamaM3,
          rentalM3: c.rentalM3,
          counts: c.effectiveCounts,
          notes: drafts[m.key].notes,
        };
      })
    );
    try {
      await navigator.clipboard.writeText(text);
      onShowToast('Pesan WA Disalin', 'Ringkasan order siap ditempel ke WhatsApp.', 'ok');
    } catch {
      onShowToast('Gagal Salin', 'Browser memblokir clipboard.', 'error');
    }
  };

  const grandTotals = useMemo(() => {
    let bm = 0;
    let bup = 0;
    let fuso = 0;
    let cdd = 0;
    let totalTomorrowM3 = 0;
    let totalRentalM3 = 0;
    let totalKeepM3 = 0;
    FLEET_DCS.forEach(({ key }) => {
      const c = dcComputed[key];
      bm += c.bigmamaCount;
      bup += c.effectiveCounts.bup;
      fuso += c.effectiveCounts.fuso;
      cdd += c.effectiveCounts.cdd;
      totalTomorrowM3 += c.totalTomorrowM3;
      totalRentalM3 += c.rentalM3;
      totalKeepM3 += c.totalKeepM3;
    });
    return {
      bm,
      bup,
      fuso,
      cdd,
      totalTomorrowM3: round3(totalTomorrowM3),
      totalRentalM3: round3(totalRentalM3),
      totalKeepM3: round3(totalKeepM3),
    };
  }, [dcComputed]);

  const bmSlotCount = Math.max(DEFAULT_BIGMAMA_MAX_PALLETS, activeData.bigmamaMaxPallets || 36);
  const bmFillPct =
    activeData.bigmamaMaxPallets > 0
      ? Math.min(100, Math.round((activeData.bigmamaPalletsUsed / activeData.bigmamaMaxPallets) * 100))
      : 0;

  const rentalCapMax = activeData.fit.maxM3;
  const rentalGaugePct =
    rentalCapMax > 0
      ? Math.min(100, Math.round((activeData.rentalM3 / rentalCapMax) * 100))
      : activeData.rentalM3 > 0
      ? 100
      : 0;

  return (
    <main className="flex h-full w-full flex-col overflow-y-auto bg-[#F7F8FA] p-2.5 sm:p-4 lg:overflow-hidden">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 pb-4 lg:min-h-0 lg:flex-1 lg:pb-0">
        {/* TOP BAR & 4 DC GAME TABS */}
        <section className="shrink-0 rounded-2xl border border-[#E4E7EC] bg-white px-3.5 py-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="m-0 text-base font-bold text-[#101828]">Pesan Mobil Besok</h1>
              <div className="flex h-8 items-center rounded-xl border border-[#D0D5DD] bg-[#F9FAFB] px-2.5">
                <DateInputDMY
                  id="fleet-plan-date"
                  value={planDate}
                  allowEmpty={false}
                  ariaLabel="Tanggal pesan mobil (dd/mm/yyyy)"
                  onChange={setPlanDate}
                  inputClassName="text-xs font-semibold text-[#101828]"
                />
              </div>
              <span className="hidden rounded-full bg-[#ECFDF3] px-2.5 py-1 text-xs font-semibold text-[#166534] md:inline-block">
                {formatFleetSummaryShort({
                  bigmama: grandTotals.bm,
                  bup: grandTotals.bup,
                  fuso: grandTotals.fuso,
                  cdd: grandTotals.cdd,
                })}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {grandTotals.totalKeepM3 > 0 && onGoToKeepMobil && (
                <button
                  type="button"
                  onClick={onGoToKeepMobil}
                  className="min-h-[36px] cursor-pointer rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 text-xs font-semibold text-[#92400E] hover:bg-[#FEF3C7]"
                >
                  −{grandTotals.totalKeepM3.toFixed(1)} m³ Keep
                </button>
              )}
              {canWrite && (
                <button
                  type="button"
                  onClick={handleAutoRecommendAllDcs}
                  className="min-h-[36px] cursor-pointer rounded-xl border border-[#A6F4C5] bg-[#ECFDF3] px-3 text-xs font-bold text-[#15803D] transition hover:bg-[#D1FADF]"
                >
                  Auto Semua DC
                </button>
              )}
              <button
                type="button"
                onClick={() => handleCopyWhatsApp('ALL')}
                className="min-h-[36px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs font-semibold text-[#344054] transition hover:bg-[#F9FAFB]"
              >
                Salin WA
              </button>
              <button
                type="button"
                disabled={!canWrite || savingDc !== null}
                onClick={() => handleSavePlans('ALL')}
                className="min-h-[36px] cursor-pointer rounded-xl bg-[#15803D] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#166534] disabled:opacity-45"
              >
                {savingDc ? 'Menyimpan...' : 'Kunci Order'}
              </button>
            </div>
          </div>

          {/* REKOMENDASI OTOMATIS PESAN SEMUA MOBIL DC (Klik baris DC untuk atur detail di bawah) */}
          <div className="mt-2.5 overflow-x-auto rounded-xl border border-[#E4E7EC]">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-[10.5px] font-semibold text-[#475467]">
                <tr>
                  <th className="px-3 py-1.5">Tujuan DC</th>
                  <th className="px-2.5 py-1.5 text-right">Muatan Besok</th>
                  <th className="px-2.5 py-1.5 text-right">Bigmama</th>
                  <th className="px-2.5 py-1.5 text-right">Sisa Sewa</th>
                  <th className="px-3 py-1.5">Rekomendasi Pesan Mobil</th>
                  <th className="px-2.5 py-1.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {FLEET_DCS.map((dc) => {
                  const c = dcComputed[dc.key];
                  const isSelected = activeDc === dc.key;
                  const summaryStr = formatFleetSummaryShort({
                    bigmama: c.bigmamaCount,
                    bup: c.effectiveCounts.bup,
                    fuso: c.effectiveCounts.fuso,
                    cdd: c.effectiveCounts.cdd,
                  }).replace('Tidak ada mobil', '-');

                  return (
                    <tr
                      key={dc.key}
                      onClick={() => setActiveDc(dc.key)}
                      className={`cursor-pointer border-b border-[#EAECF0] transition last:border-b-0 ${
                        isSelected
                          ? 'bg-[#ECFDF3]/85'
                          : 'bg-white hover:bg-[#F9FAFB]'
                      }`}
                    >
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              isSelected ? 'bg-[#15803D]' : 'bg-[#D0D5DD]'
                            }`}
                          />
                          <span
                            className={`font-bold ${
                              isSelected ? 'text-[#166534]' : 'text-[#101828]'
                            }`}
                          >
                            {dc.label}
                          </span>
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-right font-bold text-[#101828] tabular-nums">
                        {c.totalTomorrowM3.toFixed(1)} m³
                        {c.totalKeepM3 > 0 && (
                          <span className="ml-1.5 rounded bg-[#FEF3C7] px-1 py-0.2 text-[9.5px] font-bold text-[#92400E]">
                            −{c.totalKeepM3.toFixed(1)}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-right text-[#475467] tabular-nums">
                        {c.bigmamaEnabled
                          ? `${c.bigmamaPalletsUsed}/${c.bigmamaMaxPallets} plt (${c.bigmamaM3.toFixed(1)} m³)`
                          : '-'}
                      </td>
                      <td className="px-2.5 py-2 text-right font-semibold text-[#344054] tabular-nums">
                        {c.rentalM3.toFixed(1)} m³
                      </td>
                      <td className="px-3 py-2 font-extrabold text-[#101828]">
                        {summaryStr}
                      </td>
                      <td className="px-2.5 py-2 text-center">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            c.fit.status === 'OVERLOAD'
                              ? 'bg-[#FEF3F2] text-[#B42318]'
                              : c.fit.status === 'UNDERLOAD' || c.fit.status === 'HOLD'
                              ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                              : 'bg-[#ECFDF3] text-[#166534]'
                          }`}
                        >
                          {c.fit.status === 'OVERLOAD'
                            ? 'Kurang'
                            : c.fit.status === 'UNDERLOAD'
                            ? 'Longgar'
                            : c.fit.status === 'HOLD'
                            ? 'Tahan'
                            : c.fit.status === 'NONE'
                            ? c.bigmamaCount > 0
                              ? 'Cukup BM'
                              : '-'
                            : 'Pas'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#D0D5DD] bg-[#F8FAFC] font-bold text-[#101828]">
                  <td className="px-3 py-2 text-[11px] uppercase">Total Pesan Semua DC</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">
                    {grandTotals.totalTomorrowM3.toFixed(1)} m³
                  </td>
                  <td className="px-2.5 py-2 text-right tabular-nums">
                    {grandTotals.bm > 0 ? `${grandTotals.bm} Bigmama` : '-'}
                  </td>
                  <td className="px-2.5 py-2 text-right tabular-nums">
                    {grandTotals.totalRentalM3.toFixed(1)} m³
                  </td>
                  <td colSpan={2} className="px-3 py-2">
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#475467]">Pesan Sewa:</span>
                      <span className="rounded-lg bg-[#15803D] px-2.5 py-0.5 text-xs font-extrabold text-white">
                        {formatFleetSummaryShort({
                          bigmama: 0,
                          bup: grandTotals.bup,
                          fuso: grandTotals.fuso,
                          cdd: grandTotals.cdd,
                        })}
                      </span>
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {loadError && (
          <div className="shrink-0 rounded-xl border border-[#FDA29B] bg-[#FEF3F2] px-4 py-2 text-xs font-semibold text-[#B42318]">
            {loadError}
          </div>
        )}

        {/* WORKSPACE DETAIL DC: KIRI = MUATAN, KANAN = BIGMAMA 36-SLOT + ARMADA SEWA */}
        <div className="grid grid-cols-1 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-12 lg:overflow-hidden">
          {/* LEFT STAGE: TAP-TO-LOAD CARGO CRATE POOL */}
          <section className="flex min-h-[300px] flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white shadow-xs lg:col-span-6 lg:min-h-0">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] bg-[#F9FAFB] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#101828]">
                  Muatan {activeDc} ({crateRows.length})
                </span>
                <span className="hidden rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#667085] ring-1 ring-[#E4E7EC] sm:inline">
                  Ketuk peti → Bigmama
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kode..."
                  className="h-8 w-28 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-medium text-[#101828] focus:border-[#15803D] focus:outline-none sm:w-32"
                />
                {canWrite && (
                  <>
                    <button
                      type="button"
                      onClick={handleAutoFillBigmama}
                      className="h-8 cursor-pointer rounded-lg bg-[#15803D] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#166534]"
                    >
                      Auto 36 Plt
                    </button>
                    {activeData.bigmamaPalletsUsed > 0 && (
                      <button
                        type="button"
                        onClick={handleClearBigmama}
                        className="h-8 cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-[11px] font-semibold text-[#475467] hover:bg-[#F2F4F7]"
                      >
                        Reset
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {loading && crateRows.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#667085]">
                  Memuat peti muatan...
                </div>
              ) : crateRows.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-10 text-center text-xs text-[#667085]">
                  <span className="font-semibold text-[#101828]">Tidak ada muatan tersisa untuk {activeDc}</span>
                  <span className="mt-1">Semua alokasi PPIC sudah terkirim atau di-keep hari ini.</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {crateRows.map((row) => {
                    const inBm = row.bigmamaPallets > 0;
                    const fullInBm = inBm && row.bigmamaPallets >= row.tomorrowPallets;
                    return (
                      <div
                        key={row.productCode}
                        className={`group relative flex flex-col justify-between overflow-hidden rounded-xl border transition ${
                          inBm
                            ? 'border-[#15803D] bg-[#ECFDF3]/75 shadow-xs ring-1 ring-[#A6F4C5]'
                            : 'border-[#E4E7EC] bg-white hover:border-[#98A2B3] hover:shadow-xs'
                        }`}
                      >
                        {/* Colored crate strip matching Bigmama blocks */}
                        <div
                          className="h-1.5 w-full"
                          style={{ backgroundColor: inBm ? row.color : '#E4E7EC' }}
                        />

                        <button
                          type="button"
                          disabled={!canWrite}
                          title={`${row.productName} · Ketuk untuk ${inBm ? 'keluarkan dari' : 'muat ke'} Bigmama`}
                          onClick={() => handleTapCrate(row)}
                          className="flex flex-1 cursor-pointer flex-col justify-between p-2.5 text-left"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-sm font-bold text-[#101828]">
                              {row.productCode}
                            </span>
                            {row.releaseBatches > 0 && (
                              <span
                                title={`${row.releaseBatches} batch Release di rak`}
                                className="h-2 w-2 rounded-full bg-[#16A34A]"
                              />
                            )}
                          </div>

                          <div className="mt-2 flex items-baseline justify-between tabular-nums">
                            <span className="text-base font-bold text-[#101828]">
                              {row.tomorrowPallets}
                              <span className="ml-0.5 text-[11px] font-medium text-[#667085]">plt</span>
                            </span>
                            <span className="text-xs font-semibold text-[#475467]">
                              {row.tomorrowM3.toFixed(1)} m³
                            </span>
                          </div>

                          <div className="mt-2 flex items-center justify-between gap-1">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                fullInBm
                                  ? 'bg-[#15803D] text-white'
                                  : inBm
                                  ? 'bg-[#D1FADF] text-[#166534]'
                                  : 'bg-[#F2F4F7] text-[#475467]'
                              }`}
                            >
                              {inBm ? `BM ${row.bigmamaPallets}/${row.tomorrowPallets}` : 'Sewa'}
                            </span>
                            <span className="text-[10px] font-medium text-[#667085] tabular-nums">
                              {row.tomorrowIb.toLocaleString('id-ID')} IB
                            </span>
                          </div>
                        </button>

                        {/* Partial Pallet Stepper saat sedang di Bigmama */}
                        {inBm && canWrite && row.tomorrowPallets > 1 && (
                          <div className="flex items-center justify-between border-t border-[#A6F4C5] bg-white/80 px-2 py-1 text-xs">
                            <button
                              type="button"
                              aria-label={`Kurangi palet ${row.productCode}`}
                              onClick={() =>
                                setBigmamaPalletsForProduct(
                                  row.productCode,
                                  row.bigmamaPallets - 1,
                                  row.tomorrowPallets
                                )
                              }
                              className="flex h-6 w-7 cursor-pointer items-center justify-center rounded-md border border-[#D0D5DD] bg-white font-bold text-[#344054] hover:bg-[#F2F4F7]"
                            >
                              −
                            </button>
                            <span className="font-mono text-[11px] font-bold text-[#166534] tabular-nums">
                              {row.bigmamaPallets} plt
                            </span>
                            <button
                              type="button"
                              aria-label={`Tambah palet ${row.productCode}`}
                              onClick={() =>
                                setBigmamaPalletsForProduct(
                                  row.productCode,
                                  row.bigmamaPallets + 1,
                                  row.tomorrowPallets
                                )
                              }
                              className="flex h-6 w-7 cursor-pointer items-center justify-center rounded-md border border-[#15803D] bg-[#ECFDF3] font-bold text-[#15803D] hover:bg-[#D1FADF]"
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* RIGHT STAGE: VISUAL BIGMAMA 36-SLOT TRAILER + RENTAL GARAGE */}
          <section className="flex min-h-0 flex-col gap-3 lg:col-span-6 lg:overflow-y-auto">
            {/* PANEL 1: TRUK BIGMAMA DEDICATED (36 VISUAL PALLET SLOTS) */}
            <div className="rounded-2xl border border-[#E4E7EC] bg-white p-3.5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!canWrite}
                    onClick={() =>
                      updateDcDraft(activeDc, (prev) => ({
                        ...prev,
                        bigmamaEnabled: !prev.bigmamaEnabled,
                        bigmamaCount: !prev.bigmamaEnabled ? Math.max(1, prev.bigmamaCount) : 0,
                        hydratedFromDb: true,
                        manualCounts: null,
                      }))
                    }
                    className={`min-h-[32px] cursor-pointer rounded-xl px-3 text-xs font-bold transition ${
                      activeData.bigmamaEnabled
                        ? 'bg-[#15803D] text-white'
                        : 'border border-[#D0D5DD] bg-[#F9FAFB] text-[#667085]'
                    }`}
                  >
                    Bigmama: {activeData.bigmamaEnabled ? 'Aktif' : 'Mati'}
                  </button>

                  {activeData.bigmamaEnabled && canWrite && (
                    <div className="inline-flex items-center gap-1 rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-1.5 py-0.5 text-xs font-bold">
                      <button
                        type="button"
                        onClick={() =>
                          updateDcDraft(activeDc, (prev) => ({
                            ...prev,
                            bigmamaCount: Math.max(1, prev.bigmamaCount - 1),
                          }))
                        }
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg hover:bg-white"
                      >
                        −
                      </button>
                      <span className="px-1 tabular-nums">{activeData.bigmamaCount} unit</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDcDraft(activeDc, (prev) => ({
                            ...prev,
                            bigmamaCount: Math.min(3, prev.bigmamaCount + 1),
                          }))
                        }
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg hover:bg-white"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>

                {activeData.bigmamaEnabled && (
                  <div className="text-right tabular-nums">
                    <span
                      className={`text-sm font-bold ${
                        activeData.bigmamaOverload ? 'text-[#DC2626]' : 'text-[#15803D]'
                      }`}
                    >
                      {activeData.bigmamaPalletsUsed} / {activeData.bigmamaMaxPallets} Palet
                    </span>
                    <span className="ml-2 text-xs font-medium text-[#667085]">
                      ({activeData.bigmamaM3.toFixed(1)} m³)
                    </span>
                  </div>
                )}
              </div>

              {activeData.bigmamaEnabled && (
                <>
                  {/* Progress Bar */}
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#EAECF0]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${bmFillPct}%`,
                        backgroundColor: activeData.bigmamaOverload
                          ? '#DC2626'
                          : bmFillPct >= 90
                          ? '#15803D'
                          : '#22C55E',
                      }}
                    />
                  </div>

                  {/* Grid Slot Palet Bigmama (36 Slot) */}
                  <div className="mt-2.5 rounded-xl border border-[#D0D5DD] bg-[#F8FAFC] p-2">
                    <div className="grid grid-cols-9 gap-1">
                      {Array.from({ length: Math.min(72, bmSlotCount) }, (_, idx) => {
                        const blk = bigmamaSlotBlocks[idx];
                        const isOver = idx >= activeData.bigmamaMaxPallets;
                        return blk ? (
                          <button
                            key={idx}
                            type="button"
                            disabled={!canWrite}
                            title={`${blk.code} (Palet #${blk.index}) · Klik untuk keluarkan 1 palet`}
                            onClick={() => {
                              const targetRow = activeData.rows.find((r) => r.productCode === blk.code);
                              if (targetRow) {
                                setBigmamaPalletsForProduct(
                                  blk.code,
                                  targetRow.bigmamaPallets - 1,
                                  targetRow.tomorrowPallets
                                );
                              }
                            }}
                            className="flex h-6 cursor-pointer items-center justify-center rounded-md text-[8.5px] font-bold text-white shadow-2xs transition hover:scale-105 hover:opacity-85"
                            style={{ backgroundColor: isOver ? '#DC2626' : blk.color }}
                          >
                            {blk.code.slice(0, 3)}
                          </button>
                        ) : (
                          <div
                            key={idx}
                            className="h-6 rounded-md border border-dashed border-[#D0D5DD] bg-white/80"
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Loaded Chips */}
                  {activeData.rows.some((r) => r.bigmamaPallets > 0) && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {activeData.rows
                        .filter((r) => r.bigmamaPallets > 0)
                        .map((r) => (
                          <button
                            key={r.productCode}
                            type="button"
                            disabled={!canWrite}
                            onClick={() =>
                              setBigmamaPalletsForProduct(r.productCode, 0, r.tomorrowPallets)
                            }
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold text-white transition hover:opacity-85"
                            style={{ backgroundColor: r.color }}
                          >
                            <span>{r.productCode}</span>
                            <span className="opacity-90">{r.bigmamaPallets}p</span>
                            <span className="ml-0.5 opacity-80">✕</span>
                          </button>
                        ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* PANEL 2: GARASI ARMADA SEWA (CDD · FUSO · BUP GAME CARDS) */}
            <div className="flex flex-1 flex-col justify-between rounded-2xl border border-[#E4E7EC] bg-white p-3.5 shadow-xs">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-[#667085]">Sisa Kubikasi Armada Sewa</div>
                    <div className="flex items-baseline gap-2 tabular-nums">
                      <span className="text-2xl font-bold text-[#101828]">
                        {activeData.rentalM3.toFixed(1)} m³
                      </span>
                      <span className="text-xs font-semibold text-[#667085]">
                        / Kapasitas {activeData.fit.minM3}–{activeData.fit.maxM3} m³
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                        activeData.fit.status === 'OVERLOAD'
                          ? 'bg-[#FEF3F2] text-[#B42318]'
                          : activeData.fit.status === 'UNDERLOAD' || activeData.fit.status === 'HOLD'
                          ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                          : 'bg-[#ECFDF3] text-[#166534]'
                      }`}
                    >
                      {activeData.fit.status === 'OVERLOAD'
                        ? 'Kurang Truk!'
                        : activeData.fit.status === 'UNDERLOAD'
                        ? 'Masih Longgar'
                        : activeData.fit.status === 'HOLD'
                        ? 'Belum Penuh 1 CDD'
                        : activeData.fit.status === 'NONE'
                        ? 'Cukup Bigmama'
                        : 'Pas!'}
                    </span>

                    {canWrite && activeData.isManualOverride && (
                      <button
                        type="button"
                        onClick={() =>
                          updateDcDraft(activeDc, (prev) => ({ ...prev, manualCounts: null }))
                        }
                        className="h-8 cursor-pointer rounded-xl border border-[#A6F4C5] bg-[#ECFDF3] px-2.5 text-xs font-semibold text-[#166534]"
                      >
                        Auto Rekomendasi
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Kubikasi Meter Bar */}
                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#EAECF0]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${rentalGaugePct}%`,
                      backgroundColor:
                        activeData.fit.status === 'OVERLOAD'
                          ? '#DC2626'
                          : activeData.fit.status === 'UNDERLOAD' || activeData.fit.status === 'HOLD'
                          ? '#2563EB'
                          : '#15803D',
                    }}
                  />
                </div>

                {/* 3 Kartu Stepper Armada Sewa (Tanpa Gambar Mobil Dekoratif) */}
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      { key: 'cdd', type: 'CDD', range: '10–15 m³' },
                      { key: 'fuso', type: 'FUSO', range: '20–25 m³' },
                      { key: 'bup', type: 'BUP', range: '25–35 m³' },
                    ] as const
                  ).map((v) => {
                    const count = activeData.effectiveCounts[v.key];
                    const active = count > 0;
                    return (
                      <div
                        key={v.key}
                        className={`flex flex-col items-center justify-between gap-2 rounded-2xl border p-3 transition ${
                          active
                            ? 'border-[#15803D] bg-[#ECFDF3]/60 ring-1 ring-[#A6F4C5]'
                            : 'border-[#E4E7EC] bg-[#F9FAFB]'
                        }`}
                      >
                        <div className="text-center">
                          <div className="text-sm font-bold text-[#101828]">{v.type}</div>
                          <div className="text-[11px] font-medium text-[#667085]">{v.range}</div>
                        </div>

                        <div className="flex w-full items-center justify-between gap-1.5 pt-1">
                          <button
                            type="button"
                            disabled={!canWrite || count <= 0}
                            aria-label={`Kurangi ${v.type}`}
                            onClick={() => handleAdjustRental(v.key, -1)}
                            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-[#D0D5DD] bg-white text-base font-bold text-[#344054] transition hover:bg-[#F2F4F7] disabled:opacity-35"
                          >
                            −
                          </button>
                          <span className="font-mono text-lg font-bold text-[#101828] tabular-nums">
                            {count}
                          </span>
                          <button
                            type="button"
                            disabled={!canWrite}
                            aria-label={`Tambah ${v.type}`}
                            onClick={() => handleAdjustRental(v.key, 1)}
                            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl bg-[#15803D] text-base font-bold text-white shadow-xs transition hover:bg-[#166534] disabled:opacity-35"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Compact Bottom Note & Per-DC Quick Action */}
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#EAECF0] pt-3">
                <input
                  type="text"
                  disabled={!canWrite}
                  value={activeDraft.notes}
                  onChange={(e) =>
                    updateDcDraft(activeDc, (prev) => ({ ...prev, notes: e.target.value }))
                  }
                  placeholder={`Catatan ${activeDc} untuk WA (opsional)...`}
                  className="h-9 min-w-[160px] flex-1 rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs text-[#101828] focus:border-[#15803D] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleCopyWhatsApp(activeDc)}
                  className="h-9 cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs font-semibold text-[#344054] hover:bg-[#F9FAFB]"
                >
                  WA {activeDc}
                </button>
                <button
                  type="button"
                  disabled={!canWrite || savingDc !== null}
                  onClick={() => handleSavePlans(activeDc)}
                  className="h-9 cursor-pointer rounded-xl bg-[#101828] px-3.5 text-xs font-semibold text-white hover:bg-[#1D2939] disabled:opacity-45"
                >
                  Simpan {activeDc}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
