'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { extractProductCode5 } from './muat/types';
import { compareBatchRowAZ } from '@/lib/ppicAutosave';
import {
  DEFAULT_BIGMAMA_MAX_PALLETS,
  FLEET_DCS,
  RENTAL_VEHICLE_SPECS,
  buildTruckSlotsFromCounts,
  computeProductFleetMetrics,
  normalizeFleetDc,
  round3,
  type FleetDcKey,
  type FleetVehicleType,
  type KeepItemRecord,
  type ProductFleetSpec,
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

interface SpvReadyLite {
  id: string;
  ready_date: string;
  product_code: string;
  product_name: string | null;
  batch_id: string;
  qty_ib: number;
  rack_location: string | null;
  status: string;
  allocated_destination: string | null;
}

interface LoadingSessionLite {
  id: string;
  destination: string;
  vehicle_type: string | null;
  no_kendaraan: string | null;
  total_kubikasi: number | null;
  status: string;
}

interface KeepMobilPanelProps {
  pallets: PalletLite[];
  masterCodeNames: Record<string, string>;
  currentUserId: string;
  currentUserName: string;
  canWrite: boolean;
  onGoToOrderMobil?: () => void;
  onShowToast: (title: string, message: string, type?: 'ok' | 'error' | 'info') => void;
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

function parseOptionalFleetDc(raw: unknown): FleetDcKey | null {
  const up = cleanCode(raw);
  if (!up || up === '-' || up === 'KOSONG') return null;
  if (up === 'DC1' || up === 'DC 1' || up.includes('JAKARTA')) return 'DC1';
  if (up === 'DC2' || up === 'DC 2' || up.includes('SURABAYA')) return 'DC2';
  if (up === 'DC3' || up === 'DC 3' || up.includes('CIKARANG')) return 'DC3';
  if (up === 'DD' || up === 'STF' || up.includes('STUFFING') || up.includes('EXPORT')) {
    return 'STUFFING';
  }
  return null;
}

function makeEmptyKeepBatchMap(): Record<FleetDcKey, Record<string, KeepItemRecord>> {
  return { DC1: {}, DC2: {}, DC3: {}, STUFFING: {} };
}

export default function KeepMobilPanel({
  pallets,
  masterCodeNames,
  currentUserId,
  currentUserName,
  canWrite,
  onGoToOrderMobil,
  onShowToast,
}: KeepMobilPanelProps) {
  const todayIso = useMemo(() => getOffsetIsoDate(0), []);
  const tomorrowIso = useMemo(() => getOffsetIsoDate(1), []);

  const [activeDc, setActiveDc] = useState<FleetDcKey>('DC1');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingTrucks, setSavingTrucks] = useState(false);
  const [savingKeep, setSavingKeep] = useState(false);

  const [ledgerRows, setLedgerRows] = useState<LedgerRowLite[]>([]);
  const [spvReadyRows, setSpvReadyRows] = useState<SpvReadyLite[]>([]);
  const [specsByCode, setSpecsByCode] = useState<Record<string, ProductFleetSpec>>({});
  const [todayPlanByDc, setTodayPlanByDc] = useState<
    Partial<Record<FleetDcKey, FleetDispatchPlanRow>>
  >({});
  const [tomorrowPlanByDc, setTomorrowPlanByDc] = useState<
    Partial<Record<FleetDcKey, FleetDispatchPlanRow>>
  >({});
  const [todayLoadedSessions, setTodayLoadedSessions] = useState<LoadingSessionLite[]>([]);

  // Draft batch yang dicentang untuk di-keep per DC (keyed by batch_id)
  const [keepBatchByDc, setKeepBatchByDc] = useState<
    Record<FleetDcKey, Record<string, KeepItemRecord>>
  >(makeEmptyKeepBatchMap);
  const [dirtyDcs, setDirtyDcs] = useState<Set<FleetDcKey>>(new Set());

  const fetchAllData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [
        { data: ledData, error: ledErr },
        { data: spvData, error: spvErr },
        { data: specData, error: specErr },
        { data: mcData, error: mcErr },
        { data: todayData, error: todayErr },
        { data: tmrData, error: tmrErr },
        { data: sessData },
      ] = await Promise.all([
        supabase
          .from('ppic_allocation_ledger')
          .select('entry_date, destination, product_code, product_name, entry_type, delta_ib')
          .order('created_at', { ascending: false })
          .limit(4000),
        supabase
          .from('spv_ready_shipments')
          .select(
            'id, ready_date, product_code, product_name, batch_id, qty_ib, rack_location, status, allocated_destination'
          )
          .neq('status', 'CANCELLED')
          .order('ready_date', { ascending: false })
          .limit(600),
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
        supabase.from('fleet_dispatch_plans').select('*').eq('plan_date', todayIso),
        supabase.from('fleet_dispatch_plans').select('*').eq('plan_date', tomorrowIso),
        supabase
          .from('loading_sessions')
          .select('id, destination, vehicle_type, no_kendaraan, total_kubikasi, status')
          .eq('loading_date', todayIso)
          .eq('status', 'SAVED'),
      ]);

      if (ledErr) throw ledErr;
      if (spvErr) throw spvErr;
      if (specErr) throw specErr;
      if (mcErr) throw mcErr;
      if (todayErr) throw todayErr;
      if (tmrErr) throw tmrErr;

      setLedgerRows((ledData || []) as LedgerRowLite[]);
      setSpvReadyRows((spvData || []) as SpvReadyLite[]);
      setTodayLoadedSessions((sessData || []) as LoadingSessionLite[]);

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

      const nextToday: Partial<Record<FleetDcKey, FleetDispatchPlanRow>> = {};
      (todayData || []).forEach((row: any) => {
        nextToday[normalizeFleetDc(row.destination)] = row as FleetDispatchPlanRow;
      });
      setTodayPlanByDc(nextToday);

      const nextTmr: Partial<Record<FleetDcKey, FleetDispatchPlanRow>> = {};
      const nextKeepMap = makeEmptyKeepBatchMap();
      (tmrData || []).forEach((row: any) => {
        const dc = normalizeFleetDc(row.destination);
        nextTmr[dc] = row as FleetDispatchPlanRow;
        (row.keep_items || []).forEach((it: any) => {
          const bId = cleanCode(it.batch_id);
          const pCode = cleanCode(it.product_code);
          const qty = Math.max(0, Math.round(Number(it.qty_ib) || 0));
          if (!pCode || qty <= 0) return;
          if (bId) {
            nextKeepMap[dc][bId] = {
              batch_id: bId,
              product_code: pCode,
              qty_ib: qty,
              m3: round3(Number(it.m3) || 0),
              pallets: Math.max(0, Math.round(Number(it.pallets) || 0)),
            };
          }
        });
      });
      setTomorrowPlanByDc(nextTmr);
      setKeepBatchByDc(nextKeepMap);
      setDirtyDcs(new Set());
    } catch (err: any) {
      setLoadError(err?.message || 'Gagal memuat data Keep Mobil Hari Ini.');
    } finally {
      setLoading(false);
    }
  }, [todayIso, tomorrowIso]);

  useEffect(() => {
    fetchAllData();
    const ch = supabase
      .channel('realtime_keep_mobil_v2')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'fleet_dispatch_plans' },
        () => fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ppic_allocation_ledger' },
        () => fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'spv_ready_shipments' },
        () => fetchAllData()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [fetchAllData]);

  // Saldo aktif PPIC per (DC, product_code) untuk filter batch yang relevan & perhitungan total saldo
  const saldoByDcProd = useMemo(() => {
    const raw: Record<FleetDcKey, Map<string, number>> = {
      DC1: new Map(),
      DC2: new Map(),
      DC3: new Map(),
      STUFFING: new Map(),
    };
    ledgerRows.forEach((row) => {
      const code = cleanCode(row.product_code);
      if (!code) return;
      const dc = normalizeFleetDc(row.destination);
      const delta =
        row.entry_type === 'SHIPPED'
          ? -Math.abs(Number(row.delta_ib || 0))
          : Number(row.delta_ib || 0);
      raw[dc].set(code, (raw[dc].get(code) || 0) + delta);
    });
    const clean: Record<FleetDcKey, Map<string, number>> = {
      DC1: new Map(),
      DC2: new Map(),
      DC3: new Map(),
      STUFFING: new Map(),
    };
    FLEET_DCS.forEach(({ key: dc }) => {
      raw[dc].forEach((val, code) => {
        const safe = Math.max(0, Math.round(val));
        if (safe > 0) clean[dc].set(code, safe);
      });
    });
    return clean;
  }, [ledgerRows]);

  // Katalog batch dari gudang (inventory_pallets) + SPV siap kirim (spv_ready_shipments)
  const batchCatalog = useMemo(() => {
    const map = new Map<
      string,
      {
        batchId: string;
        productCode: string;
        productName: string;
        qcStatus: 'Release' | 'Quarantine' | 'SPV';
        rackLocations: Set<string>;
        rackPalletCount: number;
        explicitDc: FleetDcKey | null;
        spvQtyIb: number;
      }
    >();

    pallets.forEach((p) => {
      const b = cleanCode(p.batch_id);
      if (!b) return;
      const code = extractProductCode5(b);
      const isRel = String(p.status || '').trim().toLowerCase() === 'release';
      if (!map.has(b)) {
        map.set(b, {
          batchId: b,
          productCode: code,
          productName: specsByCode[code]?.product_name || masterCodeNames[code] || code,
          qcStatus: isRel ? 'Release' : 'Quarantine',
          rackLocations: new Set(),
          rackPalletCount: 0,
          explicitDc: parseOptionalFleetDc(p.destination),
          spvQtyIb: 0,
        });
      }
      const entry = map.get(b)!;
      entry.rackPalletCount += 1;
      if (isRel) entry.qcStatus = 'Release';
      const loc =
        String(p.lane || '').toLowerCase() === 'staging' ||
        String(p.level || '').toLowerCase() === 'staging'
          ? 'Staging'
          : `Rak ${p.lane}-${p.level}`;
      entry.rackLocations.add(loc);
      const parsedDest = parseOptionalFleetDc(p.destination);
      if (parsedDest) entry.explicitDc = parsedDest;
    });

    spvReadyRows.forEach((r) => {
      const b = cleanCode(r.batch_id);
      if (!b) return;
      const code = cleanCode(r.product_code) || extractProductCode5(b);
      const spvDc = parseOptionalFleetDc(r.allocated_destination);
      if (!map.has(b)) {
        map.set(b, {
          batchId: b,
          productCode: code,
          productName: r.product_name || specsByCode[code]?.product_name || masterCodeNames[code] || code,
          qcStatus: 'SPV',
          rackLocations: new Set(r.rack_location ? [r.rack_location] : []),
          rackPalletCount: 0,
          explicitDc: spvDc,
          spvQtyIb: Math.max(0, Math.round(Number(r.qty_ib) || 0)),
        });
      } else {
        const entry = map.get(b)!;
        if (spvDc) entry.explicitDc = spvDc;
        if (entry.spvQtyIb <= 0 && Number(r.qty_ib) > 0) {
          entry.spvQtyIb = Math.round(Number(r.qty_ib));
        }
      }
    });

    return map;
  }, [pallets, spvReadyRows, specsByCode, masterCodeNames]);

  // Daftar batch per DC yang bisa dicentang untuk di-keep (urut A-Z agar tidak lompat saat diklik)
  const batchesByDc = useMemo(() => {
    const out = {} as Record<
      FleetDcKey,
      Array<{
        batchId: string;
        productCode: string;
        productName: string;
        qcStatus: 'Release' | 'Quarantine' | 'SPV';
        rackLocation: string;
        rackPalletCount: number;
        explicitDc: FleetDcKey | null;
        qtyIb: number;
        m3: number;
        pallets: number;
        isKept: boolean;
      }>
    >;

    FLEET_DCS.forEach(({ key: dc }) => {
      const keptMap = keepBatchByDc[dc] || {};
      const dcSaldo = saldoByDcProd[dc];
      const seen = new Set<string>();
      const list: (typeof out)[FleetDcKey] = [];

      const pushBatch = (
        batchId: string,
        productCode: string,
        productName: string,
        qcStatus: 'Release' | 'Quarantine' | 'SPV',
        rackLocation: string,
        rackPalletCount: number,
        explicitDc: FleetDcKey | null,
        spvQtyIb: number
      ) => {
        if (seen.has(batchId)) return;
        seen.add(batchId);
        const keptItem = keptMap[batchId];
        const spec = specsByCode[productCode];
        const qtyIb =
          spec && spec.ib_per_batch > 0
            ? Math.round(spec.ib_per_batch)
            : spvQtyIb > 0
            ? spvQtyIb
            : spec && spec.default_ob_per_batch > 0 && spec.ib_per_ob > 0
            ? Math.round(spec.default_ob_per_batch * spec.ib_per_ob)
            : keptItem?.qty_ib || 0;
        const metrics = computeProductFleetMetrics(qtyIb, spec);
        const m3 = metrics.m3 > 0 ? metrics.m3 : keptItem?.m3 || 0;
        const bmPallets =
          metrics.bigmamaPallets > 0
            ? metrics.bigmamaPallets
            : rackPalletCount > 0
            ? rackPalletCount
            : keptItem?.pallets || 0;

        list.push({
          batchId,
          productCode,
          productName,
          qcStatus,
          rackLocation,
          rackPalletCount,
          explicitDc,
          qtyIb,
          m3,
          pallets: bmPallets,
          isKept: Boolean(keptItem),
        });
      };

      batchCatalog.forEach((item) => {
        const isKept = Boolean(keptMap[item.batchId]);
        const matchesExplicitDc = item.explicitDc === dc;
        const matchesPoolByProduct =
          item.explicitDc === null && (dcSaldo.get(item.productCode) || 0) > 0;

        if (isKept || matchesExplicitDc || matchesPoolByProduct) {
          pushBatch(
            item.batchId,
            item.productCode,
            item.productName,
            item.qcStatus,
            Array.from(item.rackLocations).slice(0, 2).join(', ') || 'Belum di Rak',
            item.rackPalletCount,
            item.explicitDc,
            item.spvQtyIb
          );
        }
      });

      // Pastikan batch yang sudah terlanjur di-keep (walau sudah keluar rak) tetap muncul
      Object.values(keptMap).forEach((k) => {
        const bId = cleanCode(k.batch_id);
        if (!bId || seen.has(bId)) return;
        const code = cleanCode(k.product_code) || extractProductCode5(bId);
        pushBatch(
          bId,
          code,
          specsByCode[code]?.product_name || masterCodeNames[code] || code,
          'SPV',
          'Sudah di-Keep',
          0,
          dc,
          k.qty_ib
        );
      });

      list.sort(compareBatchRowAZ);
      out[dc] = list;
    });

    return out;
  }, [batchCatalog, keepBatchByDc, saldoByDcProd, specsByCode, masterCodeNames]);

  const activeBatches = batchesByDc[activeDc] || [];
  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    if (!q) return activeBatches;
    return activeBatches.filter(
      (b) => b.batchId.includes(q) || b.productCode.includes(q)
    );
  }, [activeBatches, searchQuery]);

  const activeKeepSummary = useMemo(() => {
    let count = 0;
    let totalIb = 0;
    let totalM3 = 0;
    let totalPlt = 0;
    activeBatches.forEach((b) => {
      if (b.isKept) {
        count += 1;
        totalIb += b.qtyIb;
        totalM3 += b.m3;
        totalPlt += b.pallets;
      }
    });
    return { count, totalIb, totalM3: round3(totalM3), totalPlt };
  }, [activeBatches]);

  const todayTrucks = useMemo(() => {
    const plan = todayPlanByDc[activeDc];
    const trucks: TruckSlotRecord[] = Array.isArray(plan?.trucks_detail) ? plan.trucks_detail : [];
    const pending = trucks.filter((t) => t.status !== 'DONE');
    const pendingM3 = pending.reduce(
      (s, t) => s + (t.vehicle_type === 'BIGMAMA' ? 0 : Number(t.capacity_m3 || 0)),
      0
    );
    const pendingBmPlt = pending.reduce(
      (s, t) => s + (t.vehicle_type === 'BIGMAMA' ? Number(t.max_pallets || 36) : 0),
      0
    );
    const doneSessions = todayLoadedSessions.filter(
      (s) => normalizeFleetDc(s.destination) === activeDc
    ).length;
    return { trucks, pending, pendingM3, pendingBmPlt, doneSessions };
  }, [todayPlanByDc, activeDc, todayLoadedSessions]);

  const saveTodayTrucks = async (nextTrucks: TruckSlotRecord[]) => {
    if (!canWrite) return;
    setSavingTrucks(true);
    try {
      const existing = todayPlanByDc[activeDc];
      const countBm = nextTrucks.filter((t) => t.vehicle_type === 'BIGMAMA').length;
      const countCdd = nextTrucks.filter((t) => t.vehicle_type === 'CDD').length;
      const countFuso = nextTrucks.filter((t) => t.vehicle_type === 'FUSO').length;
      const countBup = nextTrucks.filter((t) => t.vehicle_type === 'BUP').length;

      const { error } = await supabase.from('fleet_dispatch_plans').upsert(
        {
          plan_date: todayIso,
          destination: activeDc,
          bigmama_enabled: countBm > 0,
          bigmama_max_pallets: existing?.bigmama_max_pallets ?? DEFAULT_BIGMAMA_MAX_PALLETS,
          bigmama_pallets_used: existing?.bigmama_pallets_used ?? 0,
          bigmama_m3: existing?.bigmama_m3 ?? 0,
          total_balance_ib: existing?.total_balance_ib ?? 0,
          total_balance_m3: existing?.total_balance_m3 ?? 0,
          keep_today_ib: existing?.keep_today_ib ?? 0,
          keep_today_m3: existing?.keep_today_m3 ?? 0,
          remaining_m3: existing?.remaining_m3 ?? 0,
          count_bigmama: countBm,
          count_cdd: countCdd,
          count_fuso: countFuso,
          count_bup: countBup,
          trucks_detail: nextTrucks,
          bigmama_items: existing?.bigmama_items ?? [],
          keep_items: existing?.keep_items ?? [],
          notes: existing?.notes ?? null,
          updated_by: currentUserName || 'Logistik',
          updated_by_id: currentUserId || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'plan_date,destination' }
      );
      if (error) throw error;
      await fetchAllData();
    } catch (err: any) {
      onShowToast('Gagal Update Mobil', err?.message || 'Periksa koneksi.', 'error');
    } finally {
      setSavingTrucks(false);
    }
  };

  const handleAddTruck = (vType: FleetVehicleType) => {
    const existing = [...todayTrucks.trucks];
    const same = existing.filter((t) => t.vehicle_type === vType).length + 1;
    const dcShort = FLEET_DCS.find((d) => d.key === activeDc)?.short || activeDc;
    existing.push({
      id: `${activeDc}-${vType}-${Date.now()}`,
      vehicle_type: vType,
      label: `${vType === 'BIGMAMA' ? 'Bigmama' : vType} #${same} (${dcShort})`,
      capacity_m3: vType === 'BIGMAMA' ? 0 : RENTAL_VEHICLE_SPECS[vType].keepDefaultM3,
      max_pallets: vType === 'BIGMAMA' ? DEFAULT_BIGMAMA_MAX_PALLETS : 0,
      status: 'PENDING',
    });
    saveTodayTrucks(existing);
  };

  const handleToggleTruckDone = (id: string) => {
    const next = todayTrucks.trucks.map((t) =>
      t.id === id ? { ...t, status: t.status === 'DONE' ? 'PENDING' : 'DONE' } : t
    ) as TruckSlotRecord[];
    saveTodayTrucks(next);
  };

  const handleRemoveTruck = (id: string) => {
    saveTodayTrucks(todayTrucks.trucks.filter((t) => t.id !== id));
  };

  const handleToggleKeepBatch = (batch: (typeof activeBatches)[number]) => {
    if (!canWrite) return;
    setKeepBatchByDc((prev) => {
      const dcMap = { ...(prev[activeDc] || {}) };
      if (dcMap[batch.batchId]) {
        delete dcMap[batch.batchId];
      } else {
        dcMap[batch.batchId] = {
          batch_id: batch.batchId,
          product_code: batch.productCode,
          qty_ib: batch.qtyIb,
          m3: batch.m3,
          pallets: batch.pallets,
        };
      }
      return { ...prev, [activeDc]: dcMap };
    });
    setDirtyDcs((prev) => new Set(prev).add(activeDc));
  };

  const handleResetActiveKeep = () => {
    if (!canWrite) return;
    setKeepBatchByDc((prev) => ({ ...prev, [activeDc]: {} }));
    setDirtyDcs((prev) => new Set(prev).add(activeDc));
  };

  const handleSaveKeep = async () => {
    if (!canWrite) return;
    setSavingKeep(true);
    try {
      const targetDcs: FleetDcKey[] =
        dirtyDcs.size > 0 ? Array.from(dirtyDcs) : [activeDc];

      const payloads = targetDcs.map((dc) => {
        const existing = tomorrowPlanByDc[dc];
        const dcMeta = FLEET_DCS.find((d) => d.key === dc);
        const dcBatches = batchesByDc[dc] || [];
        const keptBatches = dcBatches.filter((b) => b.isKept);
        const keepItems: KeepItemRecord[] = keptBatches.map((b) => ({
          batch_id: b.batchId,
          product_code: b.productCode,
          qty_ib: b.qtyIb,
          m3: b.m3,
          pallets: b.pallets,
        }));

        let totalBalIb = 0;
        let totalBalM3 = 0;
        saldoByDcProd[dc].forEach((ib, code) => {
          totalBalIb += ib;
          totalBalM3 += computeProductFleetMetrics(ib, specsByCode[code]).m3;
        });
        totalBalM3 = round3(totalBalM3);

        const keepTodayIb = keptBatches.reduce((s, b) => s + b.qtyIb, 0);
        const keepTodayM3 = round3(keptBatches.reduce((s, b) => s + b.m3, 0));
        const defaultBm = existing ? existing.bigmama_enabled : Boolean(dcMeta?.defaultBigmama);
        const bmCount = existing ? existing.count_bigmama : defaultBm ? 1 : 0;

        return {
          plan_date: tomorrowIso,
          destination: dc,
          bigmama_enabled: defaultBm,
          bigmama_max_pallets: existing?.bigmama_max_pallets ?? DEFAULT_BIGMAMA_MAX_PALLETS,
          bigmama_pallets_used: existing?.bigmama_pallets_used ?? 0,
          bigmama_m3: existing?.bigmama_m3 ?? 0,
          total_balance_ib: totalBalIb,
          total_balance_m3: totalBalM3,
          keep_today_ib: keepTodayIb,
          keep_today_m3: keepTodayM3,
          remaining_m3: round3(Math.max(0, totalBalM3 - keepTodayM3)),
          count_bigmama: bmCount,
          count_cdd: existing?.count_cdd ?? 0,
          count_fuso: existing?.count_fuso ?? 0,
          count_bup: existing?.count_bup ?? 0,
          trucks_detail:
            existing?.trucks_detail ??
            buildTruckSlotsFromCounts(
              dc,
              { bigmama: bmCount, cdd: 0, fuso: 0, bup: 0 },
              DEFAULT_BIGMAMA_MAX_PALLETS
            ),
          bigmama_items: existing?.bigmama_items ?? [],
          keep_items: keepItems,
          notes: existing?.notes ?? null,
          updated_by: currentUserName || 'Logistik',
          updated_by_id: currentUserId || null,
          updated_at: new Date().toISOString(),
        };
      });

      const { error } = await supabase
        .from('fleet_dispatch_plans')
        .upsert(payloads, { onConflict: 'plan_date,destination' });
      if (error) throw error;

      onShowToast(
        'Keep Batch Tersimpan',
        targetDcs.length > 1
          ? `Daftar keep untuk ${targetDcs.join(', ')} tersimpan.`
          : `${activeKeepSummary.count} batch (${activeKeepSummary.totalM3.toFixed(1)} m³) di-keep untuk ${activeDc}.`,
        'ok'
      );
      await fetchAllData();
    } catch (err: any) {
      onShowToast('Gagal Simpan Keep', err?.message || 'Cek koneksi.', 'error');
    } finally {
      setSavingKeep(false);
    }
  };

  return (
    <main className="flex h-full w-full flex-col overflow-y-auto bg-[#F7F8FA] p-3 sm:p-4 lg:overflow-hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 pb-4 lg:min-h-0 lg:flex-1 lg:pb-0">
        {/* Top Bar + DC Pills */}
        <section className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E4E7EC] bg-white px-4 py-3 shadow-xs">
          <div>
            <h1 className="m-0 text-base font-bold text-[#101828]">Keep Mobil Hari Ini</h1>
            <p className="mt-0.5 mb-0 text-xs text-[#667085]">
              Centang per batch untuk sisa mobil hari ini agar otomatis terpotong dari hitungan pesan mobil besok.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onGoToOrderMobil && (
              <button
                type="button"
                onClick={onGoToOrderMobil}
                className="min-h-[38px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-3.5 text-xs font-semibold text-[#344054] transition hover:bg-[#F9FAFB]"
              >
                Lanjut Pesan Mobil →
              </button>
            )}
            <button
              type="button"
              disabled={!canWrite || savingKeep}
              onClick={handleSaveKeep}
              className="min-h-[38px] cursor-pointer rounded-xl bg-[#15803D] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#166534] disabled:opacity-45"
            >
              {savingKeep
                ? 'Menyimpan...'
                : dirtyDcs.size > 1
                ? `Simpan Keep (${dirtyDcs.size} DC)`
                : `Simpan Keep ${activeDc}`}
            </button>
          </div>

          {/* 4 DC Tabs */}
          <div className="grid w-full grid-cols-2 gap-2 border-t border-[#EAECF0] pt-2.5 sm:grid-cols-4">
            {FLEET_DCS.map((dc) => {
              const isActive = activeDc === dc.key;
              const pendingCnt = (todayPlanByDc[dc.key]?.trucks_detail || []).filter(
                (t) => t.status !== 'DONE'
              ).length;
              const keptList = (batchesByDc[dc.key] || []).filter((b) => b.isKept);
              const keptM3 = keptList.reduce((s, b) => s + b.m3, 0);
              return (
                <button
                  key={dc.key}
                  type="button"
                  onClick={() => setActiveDc(dc.key)}
                  className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                    isActive
                      ? 'border-[#15803D] bg-[#ECFDF3] ring-1 ring-[#A6F4C5]'
                      : 'border-[#E4E7EC] bg-[#F9FAFB] hover:bg-white'
                  }`}
                >
                  <div>
                    <div
                      className={`text-xs font-bold ${
                        isActive ? 'text-[#166534]' : 'text-[#101828]'
                      }`}
                    >
                      <span className="sm:hidden">{dc.short}</span>
                      <span className="hidden sm:inline">{dc.label}</span>
                    </div>
                    <div className="text-[11px] text-[#667085] tabular-nums">
                      {pendingCnt > 0 ? `${pendingCnt} mobil belum` : 'Semua selesai'}
                    </div>
                  </div>
                  {keptList.length > 0 && (
                    <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10.5px] font-bold text-[#92400E] tabular-nums">
                      {keptList.length} bth · {keptM3.toFixed(1)} m³
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {loadError && (
          <div className="shrink-0 rounded-xl border border-[#FDA29B] bg-[#FEF3F2] px-4 py-2.5 text-xs font-semibold text-[#B42318]">
            {loadError}
          </div>
        )}

        {/* 2-Panel Workspace: Mobil Hari Ini (Kiri) + Checklist Batch Keep (Kanan) */}
        <div className="grid grid-cols-1 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-12 lg:overflow-hidden">
          {/* Kiri: Sisa Mobil Hari Ini */}
          <section className="flex flex-col gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-4 shadow-xs lg:col-span-5 lg:overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="m-0 text-sm font-bold text-[#101828]">
                  Mobil Hari Ini ({activeDc})
                </h2>
                <span className="text-[11px] text-[#667085]">
                  Muat selesai di aplikasi: {todayTrucks.doneSessions} sesi
                </span>
              </div>
              <span className="rounded-full bg-[#FFF7ED] px-2.5 py-0.5 text-xs font-bold text-[#C2410C] tabular-nums">
                {todayTrucks.pending.length} Belum Muat
              </span>
            </div>

            {todayTrucks.trucks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D0D5DD] bg-[#F9FAFB] p-4 text-center text-xs text-[#667085]">
                Belum ada daftar mobil hari ini untuk {activeDc}. Tambahkan di bawah bila masih ada truk belum berangkat.
              </div>
            ) : (
              <div className="space-y-2">
                {todayTrucks.trucks.map((tr) => {
                  const isDone = tr.status === 'DONE';
                  return (
                    <div
                      key={tr.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition ${
                        isDone
                          ? 'border-[#A6F4C5] bg-[#ECFDF3]/70'
                          : 'border-[#FDBA74] bg-[#FFF7ED]'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!canWrite || savingTrucks}
                        onClick={() => handleToggleTruckDone(tr.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            isDone
                              ? 'bg-[#15803D] text-white'
                              : 'border-2 border-[#EA580C] bg-white text-[#EA580C]'
                          }`}
                        >
                          {isDone ? '✓' : ''}
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`truncate text-xs font-bold ${
                              isDone ? 'text-[#166534] line-through' : 'text-[#101828]'
                            }`}
                          >
                            {tr.label}
                          </div>
                          <div className="text-[11px] text-[#667085]">
                            {tr.vehicle_type === 'BIGMAMA'
                              ? `Maks ${tr.max_pallets || 36} palet`
                              : `Kapasitas ~${tr.capacity_m3 || 24} m³`}{' '}
                            · {isDone ? 'Sudah Muat' : 'Belum Muat'}
                          </div>
                        </div>
                      </button>
                      {canWrite && (
                        <button
                          type="button"
                          aria-label={`Hapus ${tr.label}`}
                          onClick={() => handleRemoveTruck(tr.id)}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-xs font-bold text-[#667085] hover:bg-white hover:text-[#B42318]"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick Add Truck Today */}
            {canWrite && (
              <div className="border-t border-[#EAECF0] pt-3">
                <div className="mb-1.5 text-[11px] font-semibold text-[#475467]">
                  + Tambah Sisa Mobil Hari Ini
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['BIGMAMA', 'CDD', 'FUSO', 'BUP'] as FleetVehicleType[]).map((vt) => (
                    <button
                      key={vt}
                      type="button"
                      disabled={savingTrucks}
                      onClick={() => handleAddTruck(vt)}
                      className="min-h-[34px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-[#F9FAFB] px-2 text-[11px] font-bold text-[#344054] transition hover:border-[#15803D] hover:bg-[#ECFDF3] hover:text-[#15803D]"
                    >
                      + {vt === 'BIGMAMA' ? 'BM' : vt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Target Keep Summary Box */}
            <div className="mt-auto rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] p-3 text-xs">
              <div className="flex items-center justify-between font-semibold text-[#475467]">
                <span>Kapasitas Sisa Mobil Hari Ini</span>
                <span className="font-bold text-[#101828] tabular-nums">
                  {todayTrucks.pendingBmPlt > 0 ? `${todayTrucks.pendingBmPlt} plt · ` : ''}
                  {todayTrucks.pendingM3} m³
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between font-semibold text-[#475467]">
                <span>Total Batch Di-Keep</span>
                <span className="font-bold text-[#C2410C] tabular-nums">
                  {activeKeepSummary.count} bth · {activeKeepSummary.totalPlt} plt ·{' '}
                  {activeKeepSummary.totalM3.toFixed(1)} m³
                </span>
              </div>
            </div>
          </section>

          {/* Kanan: Checklist Per Batch untuk Di-Keep (Urut A-Z, 1-Klik Centang) */}
          <section className="flex min-h-[360px] flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white shadow-xs lg:col-span-7 lg:min-h-0">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] bg-[#F9FAFB] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#101828]">
                  Centang Batch di-Keep ({activeKeepSummary.count}/{activeBatches.length})
                </span>
                <span className="text-[11px] font-medium text-[#667085]">· Urut A-Z</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari batch / kode..."
                  className="h-8 w-44 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-medium text-[#101828] focus:border-[#15803D] focus:outline-none"
                />
                {activeKeepSummary.count > 0 && canWrite && (
                  <button
                    type="button"
                    onClick={handleResetActiveKeep}
                    className="h-8 cursor-pointer rounded-lg border border-[#FDA29B] bg-[#FEF3F2] px-2.5 text-xs font-semibold text-[#B42318]"
                  >
                    Reset Keep
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {loading && activeBatches.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#667085]">
                  Memuat daftar batch...
                </div>
              ) : filteredBatches.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#667085]">
                  Belum ada batch tersedia untuk {activeDc}.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {filteredBatches.map((b) => (
                    <button
                      key={b.batchId}
                      type="button"
                      disabled={!canWrite}
                      aria-pressed={b.isKept}
                      onClick={() => handleToggleKeepBatch(b)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 text-left transition active:scale-[0.99] disabled:cursor-not-allowed ${
                        b.isKept
                          ? 'border-[#F59E0B] bg-[#FFFBEB] ring-1 ring-[#FDE68A]'
                          : 'border-[#E4E7EC] bg-white hover:border-[#D0D5DD] hover:bg-[#F9FAFB]'
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                            b.isKept
                              ? 'border-[#D97706] bg-[#D97706] text-white'
                              : 'border-[#D0D5DD] bg-white text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              title={b.productName}
                              className="font-mono text-xs font-extrabold text-[#101828]"
                            >
                              {b.batchId}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.2 text-[9.5px] font-bold ${
                                b.qcStatus === 'Release'
                                  ? 'bg-[#ECFDF3] text-[#15803D]'
                                  : b.qcStatus === 'Quarantine'
                                  ? 'bg-[#FFF7ED] text-[#C2410C]'
                                  : 'bg-[#EFF6FF] text-[#1D4ED8]'
                              }`}
                            >
                              {b.qcStatus === 'Release'
                                ? 'Rilis'
                                : b.qcStatus === 'Quarantine'
                                ? 'Karantina'
                                : 'SPV'}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#667085] tabular-nums">
                            <span className="font-semibold text-[#344054]">{b.productCode}</span>
                            <span>·</span>
                            <span>{b.rackLocation}</span>
                            {b.explicitDc && (
                              <span className="rounded bg-[#EFF6FF] px-1 py-0.2 text-[9.5px] font-bold text-[#1D4ED8]">
                                {b.explicitDc === 'STUFFING' ? 'DD/STF' : b.explicitDc}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[10.5px] text-[#667085] tabular-nums">
                            {b.qtyIb.toLocaleString('id-ID')} IB · {b.pallets} plt
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-sm font-bold text-[#101828]">
                          {b.m3.toFixed(2)} m³
                        </div>
                        {b.isKept && (
                          <div className="text-[10px] font-bold text-[#B45309]">Di-Keep</div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
