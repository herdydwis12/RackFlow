'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { extractProductCode5 } from './muat/types';
import type { SpvReadyShipmentRow } from './SpvReadyShipPanel';
import DateInputDMY, { formatIsoToDMY } from './DateInputDMY';
import {
  SPLIT_DCS,
  buildDraftFromBaseline,
  compareBatchRowAZ,
  compareProductCodeAZ,
  computeBatchDcSwitchDeltas,
  computePpicAllocationDeltas,
  hasPendingDraftChanges,
  parseIbDraft,
  readPpicDraftStorage,
  removePpicDraftKeyFromStorage,
  writePpicDraftStorage,
  type DcNumberMap,
  type DcStringMap,
  type SplitDcKey,
} from '@/lib/ppicAutosave';

// Registry module-level agar saat user pindah tab lalu cepat kembali ke PPIC,
// fetch baru menunggu autosave unmount selesai (mencegah double-insert).
const inflightPpicSaves = new Map<string, Promise<void>>();

export interface PpicLedgerRow {
  id: string;
  entry_date: string;
  destination: string;
  product_code: string;
  product_name: string | null;
  entry_type: 'ALLOCATE' | 'SHIPPED' | 'ADJUST' | string;
  delta_batches: number;
  delta_ib: number;
  ref_doc_code: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

interface PalletLite {
  batch_id: string;
  level: number | string;
  lane: string;
  deep: number;
  status: string;
  destination: string;
}

interface PpicAllocationPanelProps {
  pallets: PalletLite[];
  masterCodeNames: Record<string, string>;
  currentUserId: string;
  currentUserName: string;
  canWrite: boolean;
  onShowToast: (title: string, message: string, type?: 'ok' | 'error' | 'info') => void;
  onBatchDestinationUpdated?: (batchId: string, nextDestination: string) => void;
}

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateDMY(iso?: string | null): string {
  if (!iso) return '-';
  return formatIsoToDMY(iso) || iso;
}

function cleanCode(val: unknown): string {
  return String(val ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim()
    .toUpperCase();
}

function normalizeDcBucket(raw: string): SplitDcKey {
  const up = cleanCode(raw);
  if (up === 'DC1' || up === 'DC 1' || up === 'JAKARTA') return 'DC1';
  if (up === 'DC2' || up === 'DC 2' || up === 'SURABAYA') return 'DC2';
  if (up === 'DC3' || up === 'DC 3' || up === 'CIKARANG') return 'DC3';
  return 'STUFFING';
}

function parseOptionalDcBucket(raw: unknown): SplitDcKey | null {
  const up = cleanCode(raw);
  if (!up || up === '-' || up === 'KOSONG') return null;
  return normalizeDcBucket(up);
}

export default function PpicAllocationPanel({
  pallets,
  masterCodeNames,
  currentUserId,
  currentUserName,
  canWrite,
  onShowToast,
  onBatchDestinationUpdated,
}: PpicAllocationPanelProps) {
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIso());
  const [subTab, setSubTab] = useState<'MATRIX' | 'BALANCE' | 'LEDGER'>('MATRIX');
  const [allocMode, setAllocMode] = useState<'PRODUCT' | 'BATCH'>('PRODUCT');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [dataReady, setDataReady] = useState(false);
  const [rowSaveState, setRowSaveState] = useState<
    Record<string, 'pending' | 'saving' | 'saved' | 'error'>
  >({});
  const [savingBatchIds, setSavingBatchIds] = useState<Record<string, boolean>>({});

  const [ledgerRows, setLedgerRows] = useState<PpicLedgerRow[]>([]);
  const [spvReadyRows, setSpvReadyRows] = useState<SpvReadyShipmentRow[]>([]);
  const [ibPerBatchByProd, setIbPerBatchByProd] = useState<Record<string, number>>({});
  const [pendingSoRows, setPendingSoRows] = useState<
    Array<{ product_code: string; destination: string; remaining_qty_ib: number }>
  >([]);

  // Draft angka pecah alokasi (IB) per kode produk pada tanggal aktif: { [productCode]: { DC1, DC2, DC3, STUFFING } }
  const [draftSplits, setDraftSplits] = useState<Record<string, DcStringMap>>({});
  const [manualProducts, setManualProducts] = useState<string[]>([]);
  const [newManualCode, setNewManualCode] = useState('');
  const [newManualBatch, setNewManualBatch] = useState('');
  const [addingBatch, setAddingBatch] = useState(false);
  const [showDdColumn, setShowDdColumn] = useState(false);

  // Refs untuk auto-save tanpa stale closure (aman saat pindah tab / ganti tanggal / unmount)
  const mountedRef = useRef(true);
  const selectedDateRef = useRef(selectedDate);
  const draftSplitsRef = useRef<Record<string, DcStringMap>>({});
  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const resavePendingRef = useRef<Set<string>>(new Set());
  const inflightBatchOpsRef = useRef<Set<string>>(new Set());
  const baselineRef = useRef<Map<string, { ib: DcNumberMap; batches: DcNumberMap }>>(new Map());
  const rowMetaRef = useRef<Map<string, { productName: string; avgIbPerBatch: number }>>(new Map());
  const spvReadyRowsRef = useRef<SpvReadyShipmentRow[]>([]);
  const masterCodeNamesRef = useRef(masterCodeNames);
  const ibPerBatchRef = useRef<Record<string, number>>({});
  const onShowToastRef = useRef(onShowToast);
  const onBatchDestinationUpdatedRef = useRef(onBatchDestinationUpdated);
  const currentUserIdRef = useRef(currentUserId);
  const currentUserNameRef = useRef(currentUserName);
  const canWriteRef = useRef(canWrite);
  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  selectedDateRef.current = selectedDate;
  spvReadyRowsRef.current = spvReadyRows;
  masterCodeNamesRef.current = masterCodeNames;
  ibPerBatchRef.current = ibPerBatchByProd;
  onShowToastRef.current = onShowToast;
  onBatchDestinationUpdatedRef.current = onBatchDestinationUpdated;
  currentUserIdRef.current = currentUserId;
  currentUserNameRef.current = currentUserName;
  canWriteRef.current = canWrite;

  // Auto zoom-out responsif agar tabel PPIC selalu pas 1 layar tanpa scroll kanan-kiri pada layar kecil
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(1200);

  useEffect(() => {
    const el = tableContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [subTab]);

  const visibleDcs = useMemo(
    () => (showDdColumn ? SPLIT_DCS : SPLIT_DCS.filter((d) => d.key !== 'STUFFING')),
    [showDdColumn]
  );
  const matrixBaseWidth = allocMode === 'BATCH' ? 780 : showDdColumn ? 960 : 820;
  const matrixColSpan = (canWrite ? 5 : 4) + visibleDcs.length;

  const matrixAutoZoom =
    containerWidth > 0 && containerWidth < matrixBaseWidth
      ? Math.max(0.38, Math.floor(((containerWidth - 4) / matrixBaseWidth) * 1000) / 1000)
      : 1;
  const subTableAutoZoom =
    containerWidth > 0 && containerWidth < 760
      ? Math.max(0.45, Math.floor(((containerWidth - 4) / 760) * 1000) / 1000)
      : 1;

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      // Tunggu autosave yang masih berjalan (misal dari unmount sebelumnya) sebelum tarik data DB
      if (inflightPpicSaves.size > 0) {
        await Promise.allSettled(Array.from(inflightPpicSaves.values()));
      }
      const [{ data: ledData }, { data: spvData }, { data: soData }, { data: specData }, { data: mcData }] =
        await Promise.all([
          supabase
            .from('ppic_allocation_ledger')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(3000),
          supabase
            .from('spv_ready_shipments')
            .select('*')
            .neq('status', 'CANCELLED')
            .order('ready_date', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(800),
          supabase
            .from('pending_so_summary')
            .select('product_code, destination, remaining_qty_ib')
            .limit(1500),
          supabase
            .from('muat_product_specs')
            .select('product_code, ib_per_batch, default_ob_per_batch, ib_per_ob')
            .limit(1500),
          supabase.from('master_codes').select('unique_code, raw_specs').limit(1500),
        ]);
      if (!mountedRef.current) return;
      if (ledData) setLedgerRows(ledData as PpicLedgerRow[]);
      if (spvData) setSpvReadyRows(spvData as SpvReadyShipmentRow[]);
      if (soData) setPendingSoRows(soData as any[]);

      const ibMap: Record<string, number> = {};
      (mcData || []).forEach((m: any) => {
        const code = cleanCode(m.unique_code);
        const rawIb = Number(m?.raw_specs?.ib_per_batch || 0);
        if (code && rawIb > 0) ibMap[code] = Math.round(rawIb);
      });
      (specData || []).forEach((s: any) => {
        const code = cleanCode(s.product_code);
        if (!code) return;
        const colL = Number(s.ib_per_batch || 0);
        if (colL > 0) ibMap[code] = Math.round(colL);
        else if (!ibMap[code]) {
          const defOb = Number(s.default_ob_per_batch || 0);
          const ibOb = Number(s.ib_per_ob || 0);
          if (defOb > 0 && ibOb > 0) ibMap[code] = Math.round(defOb * ibOb);
        }
      });
      setIbPerBatchByProd(ibMap);
      setDataReady(true);
    } catch {
      // Abaikan sementara
    } finally {
      if (mountedRef.current && !silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    fetchData(false);
    const scheduleSilentRefresh = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        realtimeTimerRef.current = null;
        if (mountedRef.current) void fetchData(true);
      }, 500);
    };
    const ch = supabase
      .channel('realtime_ppic_matrix_v2')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ppic_allocation_ledger' },
        scheduleSilentRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'spv_ready_shipments' },
        scheduleSilentRefresh
      )
      .subscribe();
    return () => {
      if (realtimeTimerRef.current) {
        clearTimeout(realtimeTimerRef.current);
        realtimeTimerRef.current = null;
      }
      supabase.removeChannel(ch);
    };
  }, [fetchData]);

  // Jumlah batch Release di rak saat ini per kode produk + lookup posisi & status tiap batch
  const { releaseBatchCountByProd, palletLookupByBatch, palletBatchOptions } = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    const lookup = new Map<
      string,
      {
        batchId: string;
        productCode: string;
        qcStatus: 'Release' | 'Quarantine';
        rackLocations: Set<string>;
        palletCount: number;
        currentDest: string;
      }
    >();

    pallets.forEach((p) => {
      const b = cleanCode(p.batch_id);
      if (!b) return;
      const code = extractProductCode5(b);
      const isRel = String(p.status || '').trim().toLowerCase() === 'release';
      if (isRel) {
        if (!sets.has(code)) sets.set(code, new Set());
        sets.get(code)!.add(b);
      }

      if (!lookup.has(b)) {
        lookup.set(b, {
          batchId: b,
          productCode: code,
          qcStatus: isRel ? 'Release' : 'Quarantine',
          rackLocations: new Set(),
          palletCount: 0,
          currentDest: cleanCode(p.destination) || '-',
        });
      }
      const entry = lookup.get(b)!;
      entry.palletCount += 1;
      if (isRel) entry.qcStatus = 'Release';
      const loc =
        String(p.lane || '').toLowerCase() === 'staging' ||
        String(p.level || '').toLowerCase() === 'staging'
          ? 'Staging'
          : `Rak ${p.lane}-${p.level}`;
      entry.rackLocations.add(loc);
      const d = cleanCode(p.destination);
      if (d && d !== '-') entry.currentDest = d;
    });

    const countOut = new Map<string, number>();
    sets.forEach((s, code) => countOut.set(code, s.size));

    const lookupOut = new Map<
      string,
      {
        batchId: string;
        productCode: string;
        qcStatus: 'Release' | 'Quarantine';
        rackLocation: string;
        palletCount: number;
        currentDest: string;
      }
    >();
    lookup.forEach((val, b) => {
      lookupOut.set(b, {
        batchId: val.batchId,
        productCode: val.productCode,
        qcStatus: val.qcStatus,
        rackLocation: Array.from(val.rackLocations).slice(0, 2).join(', ') || 'Belum di Rak',
        palletCount: val.palletCount,
        currentDest: val.currentDest,
      });
    });

    const options = Array.from(lookupOut.values()).sort(compareBatchRowAZ);
    return {
      releaseBatchCountByProd: countOut,
      palletLookupByBatch: lookupOut,
      palletBatchOptions: options,
    };
  }, [pallets]);

  // Stock Pending SO (IB) per (DC, product_code)
  const soIbByDcProd = useMemo(() => {
    const map = new Map<string, number>();
    pendingSoRows.forEach((r) => {
      const dc = normalizeDcBucket(r.destination);
      const code = cleanCode(r.product_code);
      if (!code) return;
      const key = `${dc}||${code}`;
      map.set(key, (map.get(key) || 0) + Math.max(0, Number(r.remaining_qty_ib || 0)));
    });
    return map;
  }, [pendingSoRows]);

  // Agregasi input SPV pada tanggal terpilih (selectedDate) per kode produk (skala IB & jumlah batch)
  const spvDateSummaryByProd = useMemo(() => {
    const map = new Map<
      string,
      {
        productCode: string;
        productName: string;
        totalIb: number;
        batchCount: number;
        batches: SpvReadyShipmentRow[];
      }
    >();
    spvReadyRows.forEach((r) => {
      if (r.ready_date !== selectedDate) return;
      const code = cleanCode(r.product_code);
      if (!code) return;
      if (!map.has(code)) {
        map.set(code, {
          productCode: code,
          productName: r.product_name || masterCodeNames[code] || code,
          totalIb: 0,
          batchCount: 0,
          batches: [],
        });
      }
      const entry = map.get(code)!;
      const colL = ibPerBatchByProd[code] || 0;
      const effIb = colL > 0 ? colL : Math.max(0, Number(r.qty_ib || 0));
      entry.totalIb += effIb;
      entry.batchCount += 1;
      entry.batches.push(r);
    });
    return map;
  }, [spvReadyRows, selectedDate, masterCodeNames, ibPerBatchByProd]);

  // Kalkulasi Carry-Over (sebelum selectedDate), Alokasi Hari Ini (=== selectedDate), dan Terkirim (=== selectedDate) per (DC, product_code)
  const ledgerStatsByProd = useMemo(() => {
    type DcStats = {
      carryIb: number;
      carryBatches: number;
      todayAllocIb: number;
      todayAllocBatches: number;
      todayShippedIb: number;
      todayShippedBatches: number;
      activeIb: number;
      activeBatches: number;
    };
    const emptyDc = (): DcStats => ({
      carryIb: 0,
      carryBatches: 0,
      todayAllocIb: 0,
      todayAllocBatches: 0,
      todayShippedIb: 0,
      todayShippedBatches: 0,
      activeIb: 0,
      activeBatches: 0,
    });

    const map = new Map<string, Record<SplitDcKey, DcStats>>();
    const ensureProd = (code: string) => {
      if (!map.has(code)) {
        map.set(code, {
          DC1: emptyDc(),
          DC2: emptyDc(),
          DC3: emptyDc(),
          STUFFING: emptyDc(),
        });
      }
      return map.get(code)!;
    };

    ledgerRows.forEach((row) => {
      const dt = String(row.entry_date || '').slice(0, 10);
      if (dt > selectedDate) return;
      const code = cleanCode(row.product_code);
      if (!code) return;
      const dc = normalizeDcBucket(row.destination);
      const cell = ensureProd(code)[dc];
      const dIb = Number(row.delta_ib || 0);
      const dB = Number(row.delta_batches || 0);

      if (dt < selectedDate) {
        cell.carryIb += dIb;
        cell.carryBatches += dB;
      } else if (row.entry_type === 'SHIPPED') {
        cell.todayShippedIb += Math.abs(dIb);
        cell.todayShippedBatches += Math.abs(dB);
      } else {
        cell.todayAllocIb += dIb;
        cell.todayAllocBatches += dB;
      }
    });

    map.forEach((dcObj) => {
      SPLIT_DCS.forEach(({ key }) => {
        const c = dcObj[key];
        c.carryIb = Math.max(0, c.carryIb);
        c.carryBatches = Math.max(0, c.carryBatches);
        c.activeIb = Math.max(0, c.carryIb + c.todayAllocIb - c.todayShippedIb);
        c.activeBatches = Math.max(0, c.carryBatches + c.todayAllocBatches - c.todayShippedBatches);
      });
    });

    return map;
  }, [ledgerRows, selectedDate]);

  // Baris Tabel Matriks PPIC (otomatis terisi dari input SPV tanggal ini + produk yg punya carry-over + produk manual)
  const matrixRows = useMemo(() => {
    const codeSet = new Set<string>();
    spvDateSummaryByProd.forEach((_v, code) => codeSet.add(code));
    ledgerStatsByProd.forEach((dcObj, code) => {
      const hasAny = SPLIT_DCS.some(
        ({ key }) =>
          dcObj[key].activeIb > 0 ||
          dcObj[key].activeBatches > 0 ||
          dcObj[key].todayAllocIb > 0 ||
          dcObj[key].carryIb > 0
      );
      if (hasAny) codeSet.add(code);
    });
    manualProducts.forEach((c) => codeSet.add(cleanCode(c)));

    const q = searchQuery.trim().toUpperCase();
    return Array.from(codeSet)
      .filter((code) => {
        if (!code) return false;
        if (!q) return true;
        const nm = (masterCodeNames[code] || '').toUpperCase();
        return code.includes(q) || nm.includes(q);
      })
      .map((code) => {
        const spv = spvDateSummaryByProd.get(code);
        const led = ledgerStatsByProd.get(code);
        const carryIbTotal = led
          ? SPLIT_DCS.reduce((s, d) => s + led[d.key].carryIb, 0)
          : 0;
        const savedTodayByDc: Record<SplitDcKey, number> = {
          DC1: led?.DC1.todayAllocIb || 0,
          DC2: led?.DC2.todayAllocIb || 0,
          DC3: led?.DC3.todayAllocIb || 0,
          STUFFING: led?.STUFFING.todayAllocIb || 0,
        };
        const activeByDc: Record<SplitDcKey, { ib: number; batches: number }> = {
          DC1: { ib: led?.DC1.activeIb || 0, batches: led?.DC1.activeBatches || 0 },
          DC2: { ib: led?.DC2.activeIb || 0, batches: led?.DC2.activeBatches || 0 },
          DC3: { ib: led?.DC3.activeIb || 0, batches: led?.DC3.activeBatches || 0 },
          STUFFING: {
            ib: led?.STUFFING.activeIb || 0,
            batches: led?.STUFFING.activeBatches || 0,
          },
        };
        const spvIb = spv?.totalIb || 0;
        const spvBatches = spv?.batchCount || 0;
        const avgIbPerBatch = spvBatches > 0 && spvIb > 0 ? spvIb / spvBatches : 0;

        return {
          productCode: code,
          productName: spv?.productName || masterCodeNames[code] || code,
          spvIb,
          spvBatches,
          spvBatchIds: (spv?.batches || []).map((b) => b.batch_id),
          avgIbPerBatch,
          carryIbTotal,
          releaseBatches: releaseBatchCountByProd.get(code) || 0,
          savedTodayByDc,
          activeByDc,
          soByDc: {
            DC1: soIbByDcProd.get(`DC1||${code}`) || 0,
            DC2: soIbByDcProd.get(`DC2||${code}`) || 0,
            DC3: soIbByDcProd.get(`DC3||${code}`) || 0,
            STUFFING: soIbByDcProd.get(`STUFFING||${code}`) || 0,
          },
        };
      })
      .sort((a, b) => compareProductCodeAZ(a.productCode, b.productCode));
  }, [
    spvDateSummaryByProd,
    ledgerStatsByProd,
    manualProducts,
    searchQuery,
    masterCodeNames,
    releaseBatchCountByProd,
    soIbByDcProd,
  ]);

  // Sinkronkan baseline DB & metadata per (tanggal, produk) untuk auto-save tanpa double-count
  useEffect(() => {
    const nextMeta = new Map<string, { productName: string; avgIbPerBatch: number }>();
    matrixRows.forEach((row) => {
      nextMeta.set(row.productCode, {
        productName: row.productName,
        avgIbPerBatch: row.avgIbPerBatch || ibPerBatchByProd[row.productCode] || 0,
      });
      const key = `${selectedDate}||${row.productCode}`;
      if (!inflightPpicSaves.has(key)) {
        const led = ledgerStatsByProd.get(row.productCode);
        baselineRef.current.set(key, {
          ib: {
            DC1: led?.DC1.todayAllocIb || 0,
            DC2: led?.DC2.todayAllocIb || 0,
            DC3: led?.DC3.todayAllocIb || 0,
            STUFFING: led?.STUFFING.todayAllocIb || 0,
          },
          batches: {
            DC1: led?.DC1.todayAllocBatches || 0,
            DC2: led?.DC2.todayAllocBatches || 0,
            DC3: led?.DC3.todayAllocBatches || 0,
            STUFFING: led?.STUFFING.todayAllocBatches || 0,
          },
        });
      }
    });
    rowMetaRef.current = nextMeta;
  }, [matrixRows, ledgerStatsByProd, selectedDate, ibPerBatchByProd]);

  const flushRow = useCallback(async (productCode: string, explicitDate?: string) => {
    if (!canWriteRef.current) return;
    const entryDate = explicitDate || selectedDateRef.current;
    const key = `${entryDate}||${productCode}`;

    if (timersRef.current[key]) {
      clearTimeout(timersRef.current[key]);
      delete timersRef.current[key];
    }

    if (inflightPpicSaves.has(key)) {
      resavePendingRef.current.add(key);
      return;
    }

    const currentDraft =
      entryDate === selectedDateRef.current
        ? draftSplitsRef.current[productCode]
        : readPpicDraftStorage(entryDate)[productCode];
    if (!currentDraft) return;

    const base = baselineRef.current.get(key) || {
      ib: { DC1: 0, DC2: 0, DC3: 0, STUFFING: 0 },
      batches: { DC1: 0, DC2: 0, DC3: 0, STUFFING: 0 },
    };
    const meta = rowMetaRef.current.get(productCode) || {
      productName: masterCodeNamesRef.current[productCode] || productCode,
      avgIbPerBatch: ibPerBatchRef.current[productCode] || 0,
    };

    const { inserts, nextBaselineIb, nextBaselineBatches, primaryDc, totalTargetIb } =
      computePpicAllocationDeltas({
        entryDate,
        productCode,
        productName: meta.productName,
        avgIbPerBatch: meta.avgIbPerBatch,
        draft: currentDraft,
        baselineIb: base.ib,
        baselineBatches: base.batches,
        createdBy: currentUserNameRef.current || 'PPIC',
        createdById: currentUserIdRef.current || null,
      });

    if (inserts.length === 0) {
      removePpicDraftKeyFromStorage(entryDate, productCode);
      if (mountedRef.current && entryDate === selectedDateRef.current) {
        const nextDrafts = { ...draftSplitsRef.current };
        delete nextDrafts[productCode];
        draftSplitsRef.current = nextDrafts;
        setDraftSplits(nextDrafts);
        setRowSaveState((prev) => {
          if (!prev[productCode] || prev[productCode] === 'saved') return prev;
          const copy = { ...prev };
          delete copy[productCode];
          return copy;
        });
      }
      return;
    }

    if (mountedRef.current && entryDate === selectedDateRef.current) {
      setRowSaveState((prev) => ({ ...prev, [productCode]: 'saving' }));
    }

    const savePromise = (async () => {
      try {
        const { data: insertedRows, error } = await supabase
          .from('ppic_allocation_ledger')
          .insert(inserts)
          .select('*');
        if (error) throw error;

        // Update baseline seketika agar perubahan susulan menghitung selisih terhadap angka terbaru
        baselineRef.current.set(key, {
          ib: nextBaselineIb,
          batches: nextBaselineBatches,
        });

        if (mountedRef.current && insertedRows && insertedRows.length > 0) {
          setLedgerRows((prev) => {
            const existingIds = new Set(prev.map((r) => r.id));
            const fresh = (insertedRows as PpicLedgerRow[]).filter(
              (r) => !existingIds.has(r.id)
            );
            return fresh.length > 0 ? [...fresh, ...prev] : prev;
          });
        }

        // Tandai batch SPV tanggal ini sebagai ALLOCATED (tanpa menimpa allocated_destination per batch)
        if (totalTargetIb > 0 && primaryDc) {
          const readyIds = spvReadyRowsRef.current
            .filter(
              (r) =>
                r.ready_date === entryDate &&
                cleanCode(r.product_code) === productCode &&
                r.status === 'READY'
            )
            .map((r) => r.id);
          if (readyIds.length > 0) {
            await supabase
              .from('spv_ready_shipments')
              .update({
                status: 'ALLOCATED',
                updated_at: new Date().toISOString(),
              })
              .in('id', readyIds);
            if (mountedRef.current) {
              const readySet = new Set(readyIds);
              setSpvReadyRows((prev) =>
                prev.map((r) => (readySet.has(r.id) ? { ...r, status: 'ALLOCATED' } : r))
              );
            }
          }
        }

        const latestDraft =
          entryDate === selectedDateRef.current
            ? draftSplitsRef.current[productCode]
            : undefined;
        const stillDirty =
          latestDraft !== undefined &&
          hasPendingDraftChanges(latestDraft, nextBaselineIb);

        if (!stillDirty) {
          removePpicDraftKeyFromStorage(entryDate, productCode);
          if (mountedRef.current && entryDate === selectedDateRef.current) {
            const nextDrafts = { ...draftSplitsRef.current };
            delete nextDrafts[productCode];
            draftSplitsRef.current = nextDrafts;
            setDraftSplits(nextDrafts);
            setRowSaveState((prev) => ({ ...prev, [productCode]: 'saved' }));
          }
        } else {
          resavePendingRef.current.add(key);
        }
      } catch (err: any) {
        if (mountedRef.current) {
          if (entryDate === selectedDateRef.current) {
            setRowSaveState((prev) => ({ ...prev, [productCode]: 'error' }));
          }
          onShowToastRef.current(
            'Gagal Auto-Simpan',
            `${productCode}: ${err?.message || 'Cek koneksi internet.'}`,
            'error'
          );
        }
      } finally {
        inflightPpicSaves.delete(key);
        if (resavePendingRef.current.has(key)) {
          resavePendingRef.current.delete(key);
          void flushRow(productCode, entryDate);
        }
      }
    })();

    inflightPpicSaves.set(key, savePromise);
    await savePromise;
  }, []);

  const flushAllDirty = useCallback(
    (explicitDate?: string) => {
      if (!canWriteRef.current) return;
      const targetDate = explicitDate || selectedDateRef.current;
      const codes = Object.keys(draftSplitsRef.current);
      codes.forEach((code) => {
        void flushRow(code, targetDate);
      });
    },
    [flushRow]
  );

  // Pulihkan draft yang belum sempat tersimpan (misal sempat offline / refresh) begitu data DB siap
  useEffect(() => {
    if (!dataReady || !canWrite) return;
    const stored = readPpicDraftStorage(selectedDate);
    const storedCodes = Object.keys(stored);
    if (storedCodes.length === 0) return;

    const toRestore: Record<string, DcStringMap> = {};
    const extraManual: string[] = [];

    storedCodes.forEach((code) => {
      const key = `${selectedDate}||${code}`;
      if (inflightPpicSaves.has(key)) return;
      const led = ledgerStatsByProd.get(code);
      const dbBaseline: DcNumberMap = {
        DC1: led?.DC1.todayAllocIb || 0,
        DC2: led?.DC2.todayAllocIb || 0,
        DC3: led?.DC3.todayAllocIb || 0,
        STUFFING: led?.STUFFING.todayAllocIb || 0,
      };
      if (hasPendingDraftChanges(stored[code], dbBaseline)) {
        toRestore[code] = stored[code];
        baselineRef.current.set(key, {
          ib: dbBaseline,
          batches: {
            DC1: led?.DC1.todayAllocBatches || 0,
            DC2: led?.DC2.todayAllocBatches || 0,
            DC3: led?.DC3.todayAllocBatches || 0,
            STUFFING: led?.STUFFING.todayAllocBatches || 0,
          },
        });
        if (!spvDateSummaryByProd.has(code) && !led) {
          extraManual.push(code);
        }
      } else {
        removePpicDraftKeyFromStorage(selectedDate, code);
      }
    });

    const restoreCodes = Object.keys(toRestore);
    if (restoreCodes.length === 0) return;

    if (extraManual.length > 0) {
      setManualProducts((prev) => {
        const merged = new Set([...prev, ...extraManual]);
        return Array.from(merged);
      });
    }

    const mergedDrafts = { ...draftSplitsRef.current, ...toRestore };
    draftSplitsRef.current = mergedDrafts;
    setDraftSplits(mergedDrafts);
    restoreCodes.forEach((code) => {
      void flushRow(code, selectedDate);
    });
  }, [dataReady, selectedDate, canWrite, ledgerStatsByProd, spvDateSummaryByProd, flushRow]);

  // Auto-flush semua draft saat user pindah tab aplikasi (unmount) atau menutup/berpindah layar HP
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushAllDirty(selectedDateRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      mountedRef.current = false;
      Object.values(timersRef.current).forEach((t) => clearTimeout(t));
      timersRef.current = {};
      flushAllDirty(selectedDateRef.current);
    };
  }, [flushAllDirty]);

  const handleDateChange = (nextDate: string) => {
    if (nextDate === selectedDate) return;
    flushAllDirty(selectedDate);
    draftSplitsRef.current = {};
    setDraftSplits({});
    setRowSaveState({});
    setSelectedDate(nextDate);
  };

  const handleSubTabChange = (nextTab: 'MATRIX' | 'BALANCE' | 'LEDGER') => {
    if (nextTab !== subTab) {
      flushAllDirty(selectedDate);
      setSubTab(nextTab);
    }
  };

  const handleAllocModeChange = (nextMode: 'PRODUCT' | 'BATCH') => {
    if (nextMode === allocMode) return;
    flushAllDirty(selectedDate);
    setAllocMode(nextMode);
  };

  // Baris Tabel Mode PER BATCH (urut A-Z berdasarkan kode produk lalu nomor batch)
  const batchMatrixRows = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return spvReadyRows
      .filter((r) => r.ready_date === selectedDate)
      .map((r) => {
        const batchId = cleanCode(r.batch_id);
        const productCode = cleanCode(r.product_code) || extractProductCode5(batchId);
        const productName = r.product_name || masterCodeNames[productCode] || productCode;
        const colL = ibPerBatchByProd[productCode] || 0;
        const qtyIb = colL > 0 ? colL : Math.max(0, Math.round(Number(r.qty_ib || 0)));
        const live = palletLookupByBatch.get(batchId);
        return {
          id: r.id,
          batchId,
          productCode,
          productName,
          qtyIb,
          allocatedDc: parseOptionalDcBucket(r.allocated_destination),
          status: r.status,
          rackLocation: live?.rackLocation || r.rack_location || 'Belum di Rak',
          palletCount: live?.palletCount || 0,
          qcStatus: live ? live.qcStatus : ('Belum di Rak' as const),
          rackDest: live?.currentDest || '-',
          soByDc: {
            DC1: soIbByDcProd.get(`DC1||${productCode}`) || 0,
            DC2: soIbByDcProd.get(`DC2||${productCode}`) || 0,
            DC3: soIbByDcProd.get(`DC3||${productCode}`) || 0,
            STUFFING: soIbByDcProd.get(`STUFFING||${productCode}`) || 0,
          },
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.productCode.includes(q) ||
          row.batchId.includes(q) ||
          row.productName.toUpperCase().includes(q)
        );
      })
      .sort(compareBatchRowAZ);
  }, [
    spvReadyRows,
    selectedDate,
    searchQuery,
    masterCodeNames,
    ibPerBatchByProd,
    palletLookupByBatch,
    soIbByDcProd,
  ]);

  // Auto-simpan 1-klik pemilihan DC per batch: update spv_ready_shipments + ppic_allocation_ledger + label DC rak
  const handleSelectBatchDc = useCallback(
    async (
      row: {
        id: string;
        batchId: string;
        productCode: string;
        productName: string;
        qtyIb: number;
        allocatedDc: SplitDcKey | null;
        status: string;
      },
      clickedDc: SplitDcKey
    ) => {
      if (!canWriteRef.current) return;
      if (inflightBatchOpsRef.current.has(row.id)) return;

      const entryDate = selectedDateRef.current;
      const prodKey = `${entryDate}||${row.productCode}`;
      const prevDc = row.allocatedDc;
      const nextDc: SplitDcKey | null = prevDc === clickedDc ? null : clickedDc;
      const nextStatus = nextDc ? 'ALLOCATED' : 'READY';

      inflightBatchOpsRef.current.add(row.id);
      setSavingBatchIds((prev) => ({ ...prev, [row.id]: true }));

      // Tunggu bila ada autosave mode Per Produk pada produk yang sama
      const pendingProdSave = inflightPpicSaves.get(prodKey);
      if (pendingProdSave) {
        await pendingProdSave.catch(() => {});
      }

      // Update optimistik UI tombol DC
      const prevRowStatus = row.status;
      setSpvReadyRows((prev) =>
        prev.map((r) =>
          r.id === row.id
            ? { ...r, allocated_destination: nextDc, status: nextStatus }
            : r
        )
      );

      const opPromise = (async () => {
        try {
          const led = ledgerStatsByProd.get(row.productCode);
          const currentBase = baselineRef.current.get(prodKey) || {
            ib: {
              DC1: led?.DC1.todayAllocIb || 0,
              DC2: led?.DC2.todayAllocIb || 0,
              DC3: led?.DC3.todayAllocIb || 0,
              STUFFING: led?.STUFFING.todayAllocIb || 0,
            },
            batches: {
              DC1: led?.DC1.todayAllocBatches || 0,
              DC2: led?.DC2.todayAllocBatches || 0,
              DC3: led?.DC3.todayAllocBatches || 0,
              STUFFING: led?.STUFFING.todayAllocBatches || 0,
            },
          };

          const { inserts, nextBaselineIb, nextBaselineBatches } =
            computeBatchDcSwitchDeltas({
              entryDate,
              productCode: row.productCode,
              productName: row.productName,
              batchId: row.batchId,
              batchIb: row.qtyIb,
              prevDc,
              nextDc,
              baselineIb: currentBase.ib,
              baselineBatches: currentBase.batches,
              createdBy: currentUserNameRef.current || 'PPIC',
              createdById: currentUserIdRef.current || null,
            });

          // 1. Simpan pilihan DC pada batch SPV
          const { error: spvErr } = await supabase
            .from('spv_ready_shipments')
            .update({
              allocated_destination: nextDc,
              status: nextStatus,
              updated_at: new Date().toISOString(),
            })
            .eq('id', row.id);
          if (spvErr) throw spvErr;

          // 2. Sinkronkan saldo kuota IB & batch ke ppic_allocation_ledger
          if (inserts.length > 0) {
            const { data: insertedRows, error: ledErr } = await supabase
              .from('ppic_allocation_ledger')
              .insert(inserts)
              .select('*');
            if (ledErr) throw ledErr;

            baselineRef.current.set(prodKey, {
              ib: nextBaselineIb,
              batches: nextBaselineBatches,
            });

            if (mountedRef.current && insertedRows && insertedRows.length > 0) {
              setLedgerRows((prev) => {
                const existingIds = new Set(prev.map((r) => r.id));
                const fresh = (insertedRows as PpicLedgerRow[]).filter(
                  (r) => !existingIds.has(r.id)
                );
                return fresh.length > 0 ? [...fresh, ...prev] : prev;
              });
            }
          }

          // 3. Perbarui label DC batch di rak (inventory_pallets & release_suggestions)
          const rackDestValue = nextDc || '-';
          const { error: rpcErr } = await supabase.rpc('rpc_update_batch_destination', {
            p_batch_id: row.batchId,
            p_destination: rackDestValue,
            p_user_name: currentUserNameRef.current || 'PPIC',
          });
          if (rpcErr) {
            onShowToastRef.current(
              'Alokasi Tersimpan (Rak Perlu Refresh)',
              `${row.batchId}: ${rpcErr.message}`,
              'info'
            );
          } else {
            onBatchDestinationUpdatedRef.current?.(row.batchId, rackDestValue);
          }
        } catch (err: any) {
          // Kembalikan tampilan optimistik jika gagal
          if (mountedRef.current) {
            setSpvReadyRows((prev) =>
              prev.map((r) =>
                r.id === row.id
                  ? {
                      ...r,
                      allocated_destination: prevDc,
                      status: prevRowStatus,
                    }
                  : r
              )
            );
            onShowToastRef.current(
              'Gagal Pilih DC Batch',
              `${row.batchId}: ${err?.message || 'Cek koneksi internet.'}`,
              'error'
            );
          }
        } finally {
          inflightBatchOpsRef.current.delete(row.id);
          inflightPpicSaves.delete(prodKey);
          if (mountedRef.current) {
            setSavingBatchIds((prev) => {
              const copy = { ...prev };
              delete copy[row.id];
              return copy;
            });
          }
        }
      })();

      inflightPpicSaves.set(prodKey, opPromise);
      await opPromise;
    },
    [ledgerStatsByProd]
  );

  const handleAddManualBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteRef.current || addingBatch) return;
    const batchId = cleanCode(newManualBatch);
    if (!batchId) return;

    const alreadyToday = spvReadyRows.some(
      (r) => r.ready_date === selectedDate && cleanCode(r.batch_id) === batchId
    );
    if (alreadyToday) {
      onShowToast('Batch Sudah Ada', `${batchId} sudah masuk daftar tanggal ini.`, 'info');
      setNewManualBatch('');
      return;
    }

    const productCode = extractProductCode5(batchId);
    const productName = masterCodeNames[productCode] || productCode;
    const live = palletLookupByBatch.get(batchId);
    const qtyIb = ibPerBatchByProd[productCode] || 0;

    setAddingBatch(true);
    try {
      const { data, error } = await supabase
        .from('spv_ready_shipments')
        .insert({
          ready_date: selectedDate,
          product_code: productCode,
          product_name: productName,
          batch_id: batchId,
          qty_ib: qtyIb,
          qty_ob: 0,
          rack_location: live?.rackLocation || null,
          status: 'READY',
          allocated_destination: null,
          notes: 'Ditambahkan dari PPIC Per Batch',
          submitted_by: currentUserName || 'PPIC',
          submitted_by_id: currentUserId || null,
        })
        .select('*')
        .single();
      if (error) throw error;
      if (data && mountedRef.current) {
        setSpvReadyRows((prev) => [data as SpvReadyShipmentRow, ...prev]);
      }
      setNewManualBatch('');
    } catch (err: any) {
      onShowToast('Gagal Tambah Batch', err?.message || 'Cek koneksi.', 'error');
    } finally {
      if (mountedRef.current) setAddingBatch(false);
    }
  };

  const getCellValue = (code: string, dc: SplitDcKey, savedVal: number): string => {
    if (draftSplits[code] && draftSplits[code][dc] !== undefined) {
      return draftSplits[code][dc];
    }
    return savedVal > 0 ? String(savedVal) : '';
  };

  const setCellValue = (
    code: string,
    dc: SplitDcKey,
    val: string,
    savedRow: DcNumberMap
  ) => {
    if (!canWrite) return;
    const entryDate = selectedDateRef.current;
    const key = `${entryDate}||${code}`;
    const baseline = baselineRef.current.get(key)?.ib || savedRow;
    const existing = draftSplitsRef.current[code] || buildDraftFromBaseline(baseline);
    const updatedRow: DcStringMap = { ...existing, [dc]: val };

    const nextDrafts = { ...draftSplitsRef.current };
    if (hasPendingDraftChanges(updatedRow, baseline)) {
      nextDrafts[code] = updatedRow;
      setRowSaveState((prev) => ({ ...prev, [code]: 'pending' }));
    } else {
      delete nextDrafts[code];
      setRowSaveState((prev) => {
        if (!prev[code] || prev[code] === 'saved') return prev;
        const copy = { ...prev };
        delete copy[code];
        return copy;
      });
    }

    draftSplitsRef.current = nextDrafts;
    setDraftSplits(nextDrafts);
    writePpicDraftStorage(entryDate, nextDrafts);

    if (timersRef.current[key]) {
      clearTimeout(timersRef.current[key]);
      delete timersRef.current[key];
    }

    if (nextDrafts[code]) {
      timersRef.current[key] = setTimeout(() => {
        delete timersRef.current[key];
        void flushRow(code, entryDate);
      }, 650);
    }
  };

  const handleCellBlur = (
    code: string,
    e: React.FocusEvent<HTMLInputElement>
  ) => {
    // Jika fokus masih di kotak DC lain pada produk yang sama, tunggu 650ms agar 1x insert sekaligus
    const nextEl = e.relatedTarget as HTMLElement | null;
    if (nextEl?.dataset?.ppicRow === code) return;
    if (draftSplitsRef.current[code]) {
      void flushRow(code, selectedDateRef.current);
    }
  };

  const handleAddManualProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const code = cleanCode(newManualCode);
    if (!code) return;
    setManualProducts((prev) => (prev.includes(code) ? prev : [...prev, code]));
    setNewManualCode('');
  };

  // Daftar saldo carry-over aktif per (DC, produk) untuk sub-tab BALANCE
  const balanceFlatRows = useMemo(() => {
    const rows: Array<{
      key: string;
      dc: SplitDcKey;
      productCode: string;
      productName: string;
      soIb: number;
      carryIb: number;
      todayAllocIb: number;
      todayShippedIb: number;
      activeIb: number;
      activeBatches: number;
    }> = [];
    ledgerStatsByProd.forEach((dcObj, code) => {
      SPLIT_DCS.forEach(({ key: dc }) => {
        const c = dcObj[dc];
        if (c.activeIb > 0 || c.activeBatches > 0 || c.todayAllocIb > 0 || c.todayShippedIb > 0) {
          rows.push({
            key: `${dc}||${code}`,
            dc,
            productCode: code,
            productName: masterCodeNames[code] || code,
            soIb: soIbByDcProd.get(`${dc}||${code}`) || 0,
            carryIb: c.carryIb,
            todayAllocIb: c.todayAllocIb,
            todayShippedIb: c.todayShippedIb,
            activeIb: c.activeIb,
            activeBatches: c.activeBatches,
          });
        }
      });
    });
    return rows.sort((a, b) => {
      if (a.dc !== b.dc) return a.dc.localeCompare(b.dc);
      return compareProductCodeAZ(a.productCode, b.productCode);
    });
  }, [ledgerStatsByProd, masterCodeNames, soIbByDcProd]);

  const kpi = useMemo(() => {
    let totalSpvIb = 0;
    let totalCarryIb = 0;
    let totalTodayAllocatedIb = 0;
    let totalActiveIb = 0;
    matrixRows.forEach((r) => {
      totalSpvIb += r.spvIb;
      totalCarryIb += r.carryIbTotal;
      SPLIT_DCS.forEach(({ key }) => {
        const draftVal = draftSplits[r.productCode]?.[key];
        const liveToday =
          draftVal !== undefined ? parseIbDraft(draftVal) : r.savedTodayByDc[key];
        const deltaLive = liveToday - r.savedTodayByDc[key];
        totalTodayAllocatedIb += liveToday;
        totalActiveIb += Math.max(0, r.activeByDc[key].ib + deltaLive);
      });
    });
    return { totalSpvIb, totalCarryIb, totalTodayAllocatedIb, totalActiveIb };
  }, [matrixRows, draftSplits]);

  const autosaveSummary = useMemo(() => {
    const states = Object.values(rowSaveState);
    const hasError = states.includes('error');
    const isBusy =
      states.includes('saving') ||
      states.includes('pending') ||
      Object.keys(draftSplits).length > 0 ||
      Object.keys(savingBatchIds).length > 0;
    return { hasError, isBusy };
  }, [rowSaveState, draftSplits, savingBatchIds]);

  const ddActiveCount = useMemo(() => {
    if (allocMode === 'BATCH') {
      return batchMatrixRows.filter((r) => r.allocatedDc === 'STUFFING').length;
    }
    return matrixRows.filter((r) => {
      const draftStf = draftSplits[r.productCode]?.STUFFING;
      const liveStf =
        draftStf !== undefined ? parseIbDraft(draftStf) : r.savedTodayByDc.STUFFING;
      return liveStf > 0 || r.activeByDc.STUFFING.ib > 0;
    }).length;
  }, [allocMode, batchMatrixRows, matrixRows, draftSplits]);

  return (
    <main className="flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA] p-3 sm:p-4">
      <div className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col gap-3">
        {/* Top Bar: Pilih Tanggal + Sub-Tab + KPI Skala IB */}
        <section className="shrink-0 rounded-2xl border border-[#E4E7EC] bg-white px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h1 className="m-0 text-base font-semibold text-[#101828]">
                Bagi Alokasi (PPIC)
              </h1>
              <p className="mt-0.5 mb-0 text-xs text-[#667085]">
                Langkah 2 · Bagi stok siap kirim ke tiap DC (sisa kemarin otomatis terbawa).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-xl border border-[#D0D5DD] bg-[#F9FAFB] px-2.5 py-1.5">
                <label
                  htmlFor="ppic-matrix-date"
                  className="text-xs font-medium text-[#475467]"
                >
                  Tanggal
                </label>
                <DateInputDMY
                  id="ppic-matrix-date"
                  value={selectedDate}
                  allowEmpty={false}
                  ariaLabel="Tanggal Alokasi PPIC (dd/mm/yyyy)"
                  onChange={handleDateChange}
                  inputClassName="text-[#101828]"
                />
              </div>

              <div className="inline-flex rounded-xl border border-[#E4E7EC] bg-[#F2F4F7] p-0.5">
                {(
                  [
                    { id: 'MATRIX', label: 'Bagi per DC' },
                    { id: 'BALANCE', label: `Saldo Aktif (${balanceFlatRows.length})` },
                    { id: 'LEDGER', label: 'Riwayat' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={subTab === t.id}
                    onClick={() => handleSubTabChange(t.id)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      subTab === t.id
                        ? 'bg-white text-[#101828] shadow-xs'
                        : 'text-[#667085] hover:text-[#101828]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kode..."
                className="h-9 w-36 rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#101828] placeholder:text-[#98A2B3] focus:border-[#15803D] focus:outline-none"
              />
            </div>
          </div>

          {/* KPI Strip Skala IB */}
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-2">
              <div className="text-[11px] font-medium text-[#667085]">
                Dari SPV ({formatDateDMY(selectedDate)})
              </div>
              <div className="mt-0.5 text-base font-bold text-[#101828] tabular-nums">
                {kpi.totalSpvIb.toLocaleString('id-ID')} IB
              </div>
            </div>
            <div className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-2">
              <div className="text-[11px] font-medium text-[#667085]">Sisa Kemarin</div>
              <div className="mt-0.5 text-base font-bold text-[#101828] tabular-nums">
                {kpi.totalCarryIb.toLocaleString('id-ID')} IB
              </div>
            </div>
            <div className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-2">
              <div className="text-[11px] font-medium text-[#667085]">Dibagi Hari Ini</div>
              <div className="mt-0.5 text-base font-bold text-[#101828] tabular-nums">
                {kpi.totalTodayAllocatedIb.toLocaleString('id-ID')} IB
              </div>
            </div>
            <div className="rounded-xl border border-[#86EFAC] bg-[#ECFDF3] px-3 py-2">
              <div className="text-[11px] font-medium text-[#15803D]">Total Saldo Aktif</div>
              <div className="mt-0.5 text-base font-bold text-[#15803D] tabular-nums">
                {kpi.totalActiveIb.toLocaleString('id-ID')} IB
              </div>
            </div>
          </div>
        </section>

        {/* SUB-TAB 1: TABEL MATRIKS PECAH ALOKASI PER DC (SKALA IB) */}
        {subTab === 'MATRIX' && (
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] shadow-sm">
            {/* Bar mode Per Produk/Per Batch + status auto-simpan + toggle kolom DD/STF + tambah baris */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#D1D5DB] bg-[#F8FAFC] px-3.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                {/* Switch Mode: Default Per Produk | Per Batch */}
                <div
                  className="inline-flex rounded-lg border border-[#D0D5DD] bg-[#ECEFF3] p-0.5"
                  role="group"
                  aria-label="Mode input alokasi PPIC"
                >
                  <button
                    type="button"
                    aria-pressed={allocMode === 'PRODUCT'}
                    onClick={() => handleAllocModeChange('PRODUCT')}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      allocMode === 'PRODUCT'
                        ? 'bg-white text-[#101828] shadow-xs'
                        : 'text-[#667085] hover:text-[#101828]'
                    }`}
                  >
                    Per Produk
                  </button>
                  <button
                    type="button"
                    aria-pressed={allocMode === 'BATCH'}
                    onClick={() => handleAllocModeChange('BATCH')}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      allocMode === 'BATCH'
                        ? 'bg-white text-[#101828] shadow-xs'
                        : 'text-[#667085] hover:text-[#101828]'
                    }`}
                  >
                    Per Batch ({batchMatrixRows.length})
                  </button>
                </div>

                <span className="text-[11px] font-bold text-[#525252]">
                  {allocMode === 'PRODUCT'
                    ? `${matrixRows.length} produk`
                    : `${batchMatrixRows.length} batch`}{' '}
                  ({formatDateDMY(selectedDate)}) · Urut A-Z
                </span>
                {canWrite &&
                  (autosaveSummary.hasError ? (
                    <button
                      type="button"
                      onClick={() => flushAllDirty(selectedDate)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#FCA5A5] bg-[#FEF2F2] px-2 py-0.5 text-[10.5px] font-bold text-[#B91C1C] hover:bg-[#FEE2E2]"
                    >
                      Gagal simpan · Ulangi
                    </button>
                  ) : autosaveSummary.isBusy ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#FCD34D] bg-[#FFFBEB] px-2 py-0.5 text-[10.5px] font-bold text-[#92400E]">
                      Menyimpan otomatis...
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#ECFDF3] px-2 py-0.5 text-[10.5px] font-bold text-[#15803D]">
                      Auto-simpan aktif
                    </span>
                  ))}
                <button
                  type="button"
                  aria-pressed={showDdColumn}
                  onClick={() => setShowDdColumn((v) => !v)}
                  title="Tampilkan atau sembunyikan opsi DD / STF"
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold transition ${
                    showDdColumn
                      ? 'border-[#333333] bg-[#333333] text-white hover:bg-black'
                      : ddActiveCount > 0
                      ? 'border-[#93C5FD] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]'
                      : 'border-[#D0D5DD] bg-white text-[#475467] hover:border-[#98A2B3] hover:text-[#101828]'
                  }`}
                >
                  {showDdColumn
                    ? 'Sembunyikan DD/STF'
                    : ddActiveCount > 0
                    ? `+ DD/STF (${ddActiveCount})`
                    : '+ DD/STF'}
                </button>
              </div>
              {canWrite &&
                (allocMode === 'PRODUCT' ? (
                  <form onSubmit={handleAddManualProduct} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      maxLength={10}
                      value={newManualCode}
                      onChange={(e) => setNewManualCode(e.target.value.toUpperCase())}
                      placeholder="Kode produk..."
                      className="h-8 w-40 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-bold uppercase focus:border-[#333333] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!newManualCode.trim()}
                      className="h-8 cursor-pointer rounded-lg bg-[#333333] px-3 text-[11px] font-black text-white uppercase hover:bg-black disabled:opacity-40"
                    >
                      + Baris
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleAddManualBatch} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      list="ppic-rack-batch-list"
                      maxLength={24}
                      value={newManualBatch}
                      onChange={(e) => setNewManualBatch(e.target.value.toUpperCase())}
                      placeholder="Tambah no. batch..."
                      className="h-8 w-44 rounded-lg border border-[#D1D5DB] bg-white px-2.5 font-mono text-xs font-bold uppercase focus:border-[#333333] focus:outline-none"
                    />
                    <datalist id="ppic-rack-batch-list">
                      {palletBatchOptions.slice(0, 200).map((opt) => (
                        <option key={opt.batchId} value={opt.batchId}>
                          {opt.productCode} · {opt.qcStatus} · {opt.rackLocation}
                        </option>
                      ))}
                    </datalist>
                    <button
                      type="submit"
                      disabled={!newManualBatch.trim() || addingBatch}
                      className="h-8 cursor-pointer rounded-lg bg-[#333333] px-3 text-[11px] font-black text-white uppercase hover:bg-black disabled:opacity-40"
                    >
                      {addingBatch ? '...' : '+ Batch'}
                    </button>
                  </form>
                ))}
            </div>

            <div ref={tableContainerRef} className="flex-1 overflow-x-hidden overflow-y-auto">
              {allocMode === 'BATCH' ? (
                <table
                  className="w-full min-w-[780px] border-collapse text-left text-xs"
                  style={{ zoom: matrixAutoZoom } as React.CSSProperties}
                >
                  <thead className="sticky top-0 z-10 border-b border-[#E4E7EC] bg-[#F9FAFB] text-[#475467]">
                    <tr className="text-[11px] font-semibold">
                      <th className="px-3 py-2.5">Produk &amp; Batch (A-Z)</th>
                      <th className="px-2.5 py-2.5 text-right">Qty (IB)</th>
                      <th className="px-2.5 py-2.5">Stock SO (IB)</th>
                      <th className="px-2.5 py-2.5 text-center">Pilih DC (Auto-Simpan &amp; Isi Rak)</th>
                      <th className="w-28 px-2.5 py-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading && batchMatrixRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-12 text-center text-xs text-[#6B7280]">
                          Memuat...
                        </td>
                      </tr>
                    ) : batchMatrixRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-12 text-center text-xs text-[#6B7280]">
                          Belum ada daftar batch SPV pada {formatDateDMY(selectedDate)}. Tambahkan lewat menu Alokasi SPV atau kolom &ldquo;+ Batch&rdquo; di kanan atas.
                        </td>
                      </tr>
                    ) : (
                      batchMatrixRows.map((row, idx) => {
                        const isSaving = Boolean(savingBatchIds[row.id]);
                        const rowDcButtons = SPLIT_DCS.filter(
                          (d) =>
                            d.key !== 'STUFFING' ||
                            showDdColumn ||
                            row.allocatedDc === 'STUFFING'
                        );
                        return (
                          <tr
                            key={row.id}
                            className={`border-b border-[#E5E7EB] align-middle ${
                              row.allocatedDc
                                ? 'bg-[#ECFDF3]/40'
                                : idx % 2 === 1
                                ? 'bg-[#F8FAFC]/60'
                                : 'bg-white'
                            }`}
                          >
                            {/* Produk + Batch + Lokasi Rak + Status QC */}
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  title={row.productName}
                                  className="text-sm font-bold text-[#101828]"
                                >
                                  {row.productCode}
                                </span>
                                <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-xs font-bold text-[#111827]">
                                  {row.batchId}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    row.qcStatus === 'Release'
                                      ? 'bg-[#ECFDF3] text-[#15803D]'
                                      : row.qcStatus === 'Quarantine'
                                      ? 'bg-[#FFF7ED] text-[#C2410C]'
                                      : 'bg-[#F2F4F7] text-[#667085]'
                                  }`}
                                >
                                  {row.qcStatus === 'Release'
                                    ? 'Rilis'
                                    : row.qcStatus === 'Quarantine'
                                    ? 'Karantina'
                                    : 'Belum di Rak'}
                                </span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px] font-medium text-[#667085]">
                                <span>
                                  {row.rackLocation}
                                  {row.palletCount > 0 ? ` · ${row.palletCount} plt` : ''}
                                </span>
                                {row.rackDest && row.rackDest !== '-' && (
                                  <span className="rounded bg-[#EFF6FF] px-1.5 py-0.2 font-bold text-[#1D4ED8]">
                                    Tag Rak: {row.rackDest}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Qty IB */}
                            <td className="px-2.5 py-2.5 text-right tabular-nums">
                              <span className="text-sm font-black text-[#1F2937]">
                                {row.qtyIb.toLocaleString('id-ID')}
                              </span>
                              <div className="text-[10px] text-[#667085]">IB / batch</div>
                            </td>

                            {/* Stock SO per DC */}
                            <td className="px-2.5 py-2.5 tabular-nums">
                              <div className="flex flex-wrap gap-1.5 text-[10.5px] font-bold">
                                {rowDcButtons.map((d) => {
                                  const so = row.soByDc[d.key];
                                  return (
                                    <span
                                      key={d.key}
                                      className={`rounded px-1.5 py-0.5 ${
                                        so > 0
                                          ? 'bg-[#ECFDF3] text-[#166534]'
                                          : 'bg-[#F2F4F7] text-[#98A2B3]'
                                      }`}
                                    >
                                      {d.short}: {so.toLocaleString('id-ID')}
                                    </span>
                                  );
                                })}
                              </div>
                            </td>

                            {/* Tombol 1-Klik Pilih DC */}
                            <td className="px-2.5 py-2 text-center">
                              <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                                {rowDcButtons.map((d) => {
                                  const isSelected = row.allocatedDc === d.key;
                                  return (
                                    <button
                                      key={d.key}
                                      type="button"
                                      disabled={!canWrite || isSaving}
                                      aria-pressed={isSelected}
                                      onClick={() => void handleSelectBatchDc(row, d.key)}
                                      title={
                                        isSelected
                                          ? `Klik lagi untuk batal pilih ${d.short}`
                                          : `Pilih ${d.label} untuk batch ${row.batchId}`
                                      }
                                      className={`min-h-[34px] min-w-[58px] cursor-pointer rounded-lg border px-2.5 text-xs font-extrabold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 ${
                                        isSelected
                                          ? d.key === 'STUFFING'
                                            ? 'border-[#333333] bg-[#333333] text-white shadow-xs'
                                            : 'border-[#15803D] bg-[#15803D] text-white shadow-xs hover:bg-[#166534]'
                                          : 'border-[#D0D5DD] bg-white text-[#344054] hover:border-[#15803D] hover:bg-[#ECFDF3] hover:text-[#15803D]'
                                      }`}
                                    >
                                      {d.short}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>

                            {/* Status Batch */}
                            <td className="px-2.5 py-2.5 text-center">
                              {isSaving ? (
                                <span className="inline-flex items-center justify-center rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#92400E]">
                                  Menyimpan...
                                </span>
                              ) : row.allocatedDc ? (
                                <span className="inline-flex items-center justify-center rounded-full bg-[#ECFDF3] px-2.5 py-0.5 text-[10.5px] font-bold text-[#15803D]">
                                  ✓ {row.allocatedDc === 'STUFFING' ? 'DD/STF' : row.allocatedDc}
                                </span>
                              ) : (
                                <span className="text-[11px] font-medium text-[#98A2B3]">
                                  Belum dipilih
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              ) : (
                <table
                  className={`w-full border-collapse text-left text-xs ${
                    showDdColumn ? 'min-w-[960px]' : 'min-w-[820px]'
                  }`}
                  style={{ zoom: matrixAutoZoom } as React.CSSProperties}
                >
                <thead className="sticky top-0 z-10 border-b border-[#E4E7EC] bg-[#F9FAFB] text-[#475467]">
                  <tr className="text-[11px] font-semibold">
                    <th className="px-3 py-2.5">Kode Produk (A-Z)</th>
                    <th className="px-2.5 py-2.5 text-right">SPV Hari Ini (IB)</th>
                    <th className="px-2.5 py-2.5 text-right">Carry-Over</th>
                    {visibleDcs.map((d) => (
                      <th key={d.key} className="w-[128px] px-2 py-2.5 text-center">
                        {d.label} (IB)
                      </th>
                    ))}
                    <th className="px-2.5 py-2.5 text-right">Sisa</th>
                    {canWrite && <th className="w-24 px-2.5 py-2.5 text-center">Status</th>}
                  </tr>
                </thead>
                <tbody>
                  {loading && matrixRows.length === 0 ? (
                    <tr>
                      <td colSpan={matrixColSpan} className="py-12 text-center text-xs text-[#6B7280]">
                        Memuat...
                      </td>
                    </tr>
                  ) : matrixRows.length === 0 ? (
                    <tr>
                      <td colSpan={matrixColSpan} className="py-12 text-center text-xs text-[#6B7280]">
                        Belum ada data ({formatDateDMY(selectedDate)}).
                      </td>
                    </tr>
                  ) : (
                    matrixRows.map((row, idx) => {
                      const valDc1 = parseIbDraft(
                        getCellValue(row.productCode, 'DC1', row.savedTodayByDc.DC1)
                      );
                      const valDc2 = parseIbDraft(
                        getCellValue(row.productCode, 'DC2', row.savedTodayByDc.DC2)
                      );
                      const valDc3 = parseIbDraft(
                        getCellValue(row.productCode, 'DC3', row.savedTodayByDc.DC3)
                      );
                      const valStf = parseIbDraft(
                        getCellValue(row.productCode, 'STUFFING', row.savedTodayByDc.STUFFING)
                      );
                      const sumTodaySplit = valDc1 + valDc2 + valDc3 + valStf;
                      const sisaUnallocated = row.spvIb - sumTodaySplit;
                      const saveStatus = rowSaveState[row.productCode];
                      const isDirty = Boolean(draftSplits[row.productCode]);
                      const hasSavedToday =
                        row.savedTodayByDc.DC1 +
                          row.savedTodayByDc.DC2 +
                          row.savedTodayByDc.DC3 +
                          row.savedTodayByDc.STUFFING >
                        0;

                      return (
                        <tr
                          key={row.productCode}
                          className={`border-b border-[#E5E7EB] align-top ${
                            isDirty
                              ? 'bg-[#FFFBEB]/60'
                              : idx % 2 === 1
                              ? 'bg-[#F8FAFC]/60'
                              : 'bg-white'
                          }`}
                        >
                          {/* Kode Produk + Batch SPV */}
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <span
                                title={row.productName}
                                className="text-sm font-bold text-[#101828]"
                              >
                                {row.productCode}
                              </span>
                              <span className="rounded bg-[#ECFDF3] px-1.5 py-0.2 text-[10px] font-semibold text-[#166534]">
                                Rak Rls: {row.releaseBatches}
                              </span>
                            </div>
                            {row.spvBatchIds.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {row.spvBatchIds.slice(0, 4).map((b) => (
                                  <span
                                    key={b}
                                    className="rounded bg-[#F3F4F6] px-1 py-0.2 font-mono text-[9px] font-bold text-[#333333]"
                                  >
                                    {b}
                                  </span>
                                ))}
                                {row.spvBatchIds.length > 4 && (
                                  <span className="text-[9px] font-bold text-[#6B7280]">
                                    +{row.spvBatchIds.length - 4} lagi
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Total SPV Hari Ini (IB + jml batch) */}
                          <td className="px-2.5 py-2.5 text-right tabular-nums">
                            <div className="text-sm font-black text-[#1F2937]">
                              {row.spvIb.toLocaleString('id-ID')}
                            </div>
                            <div className="text-[10px] font-semibold text-[#525252]">
                              {row.spvBatches} batch SPV
                            </div>
                          </td>

                          {/* Carry-Over Kemarin */}
                          <td className="px-2.5 py-2.5 text-right tabular-nums">
                            <div className="font-bold text-[#525252]">
                              {row.carryIbTotal.toLocaleString('id-ID')} IB
                            </div>
                            <div className="text-[9.5px] text-[#6B7280]">sisa kemarin</div>
                          </td>

                          {/* Kolom Input Pecah Alokasi per DC (IB) + Hint Stock SO (IB) & Saldo Aktif */}
                          {visibleDcs.map(({ key: dc }) => {
                            const soVal = row.soByDc[dc];
                            const actVal = row.activeByDc[dc].ib;
                            const cellStr = getCellValue(
                              row.productCode,
                              dc,
                              row.savedTodayByDc[dc]
                            );
                            return (
                              <td key={dc} className="px-1.5 py-2">
                                <input
                                  type="number"
                                  min={0}
                                  disabled={!canWrite}
                                  data-ppic-row={row.productCode}
                                  aria-label={`Alokasi ${dc} untuk ${row.productCode} dalam IB`}
                                  value={cellStr}
                                  onChange={(e) =>
                                    setCellValue(
                                      row.productCode,
                                      dc,
                                      e.target.value,
                                      row.savedTodayByDc
                                    )
                                  }
                                  onBlur={(e) => handleCellBlur(row.productCode, e)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  placeholder="0"
                                  className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-2 text-right text-xs font-black text-[#333333] tabular-nums focus:border-[#333333] focus:outline-none disabled:bg-gray-100"
                                />
                                <div className="mt-1 flex items-center justify-between text-[9.5px] font-bold tabular-nums">
                                  <span
                                    className={
                                      soVal > 0 ? 'text-[#223F0B]' : 'text-[#9CA3AF]'
                                    }
                                    title={`Pending SO ${dc}: ${soVal.toLocaleString('id-ID')} IB`}
                                  >
                                    SO {soVal.toLocaleString('id-ID')}
                                  </span>
                                  {actVal > 0 && (
                                    <span
                                      className="text-[#1E40AF]"
                                      title={`Saldo aktif (termasuk carry-over) ${dc}`}
                                    >
                                      Akt {actVal.toLocaleString('id-ID')}
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          })}

                          {/* Sisa Belum Dibagi (IB) */}
                          <td className="px-2.5 py-2.5 text-right tabular-nums">
                            {row.spvIb > 0 ? (
                              <span
                                className={`inline-block rounded-full px-2 py-0.5 text-xs font-black ${
                                  sisaUnallocated === 0
                                    ? 'bg-[#EDF5E3] text-[#223F0B]'
                                    : sisaUnallocated < 0
                                    ? 'bg-[#FEE2E2] text-[#B91C1C]'
                                    : 'bg-[#FEF3C7] text-[#92400E]'
                                }`}
                              >
                                {sisaUnallocated.toLocaleString('id-ID')} IB
                              </span>
                            ) : (
                              <span className="text-[11px] font-bold text-[#6B7280]">
                                {sumTodaySplit.toLocaleString('id-ID')} IB
                              </span>
                            )}
                          </td>

                          {/* Status Auto-Simpan Baris */}
                          {canWrite && (
                            <td className="px-2.5 py-2.5 text-center align-middle">
                              {saveStatus === 'error' ? (
                                <button
                                  type="button"
                                  onClick={() => void flushRow(row.productCode, selectedDate)}
                                  className="min-h-[30px] w-full cursor-pointer rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-2 text-[10.5px] font-bold text-[#B91C1C] transition hover:bg-[#FEE2E2]"
                                >
                                  Ulangi
                                </button>
                              ) : saveStatus === 'saving' || saveStatus === 'pending' || isDirty ? (
                                <span className="inline-flex items-center justify-center rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#92400E]">
                                  Menyimpan...
                                </span>
                              ) : saveStatus === 'saved' || hasSavedToday ? (
                                <span className="inline-flex items-center justify-center rounded-full bg-[#ECFDF3] px-2 py-0.5 text-[10px] font-bold text-[#15803D]">
                                  ✓ Tersimpan
                                </span>
                              ) : (
                                <span className="text-[11px] text-[#98A2B3]">-</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
              )}
            </div>
          </section>
        )}

        {/* SUB-TAB 2: REKAP SALDO AKTIF PER DC (CARRY-OVER) */}
        {subTab === 'BALANCE' && (
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] shadow-sm">
            <div ref={tableContainerRef} className="flex-1 overflow-x-hidden overflow-y-auto">
              <table
                className="w-full min-w-[760px] border-collapse text-left text-xs"
                style={{ zoom: subTableAutoZoom } as React.CSSProperties}
              >
                <thead className="sticky top-0 z-10 border-b border-[#E4E7EC] bg-[#F9FAFB] text-[#475467]">
                  <tr className="text-[11px] font-semibold">
                    <th className="px-3 py-2">DC</th>
                    <th className="px-3 py-2">Kode Produk (A-Z)</th>
                    <th className="px-3 py-2 text-right">Stock SO (IB)</th>
                    <th className="px-3 py-2 text-right">Sisa Kemarin (IB)</th>
                    <th className="px-3 py-2 text-right">+ Hari Ini (IB)</th>
                    <th className="px-3 py-2 text-right">- Terkirim (IB)</th>
                    <th className="px-3 py-2 text-right">Sisa Aktif (IB)</th>
                    <th className="px-3 py-2 text-center">Est. Batch</th>
                  </tr>
                </thead>
                <tbody>
                  {balanceFlatRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-xs text-[#6B7280]">
                        Belum ada saldo alokasi aktif.
                      </td>
                    </tr>
                  ) : (
                    balanceFlatRows.map((r) => (
                      <tr key={r.key} className="border-b border-[#E5E7EB] hover:bg-[#F9FAFB]">
                        <td className="px-3 py-2">
                          <span className="rounded bg-[#333333] px-2 py-0.5 text-[10px] font-black text-white">
                            {r.dc}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <div
                            title={r.productName}
                            className="font-bold text-[#101828]"
                          >
                            {r.productCode}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums">
                          {r.soIb.toLocaleString('id-ID')} IB
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-[#525252] tabular-nums">
                          {r.carryIb.toLocaleString('id-ID')} IB
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-[#223F0B] tabular-nums">
                          +{r.todayAllocIb.toLocaleString('id-ID')} IB
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-[#1E40AF] tabular-nums">
                          -{r.todayShippedIb.toLocaleString('id-ID')} IB
                        </td>
                        <td className="px-3 py-2 text-right">
                          <span className="rounded-full bg-[#EDF5E3] px-2.5 py-0.5 font-black text-[#223F0B] tabular-nums">
                            {r.activeIb.toLocaleString('id-ID')} IB
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center font-bold text-[#333333] tabular-nums">
                          {r.activeBatches} bth
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* SUB-TAB 3: RIWAYAT LEDGER */}
        {subTab === 'LEDGER' && (
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] shadow-sm">
            <div ref={tableContainerRef} className="flex-1 overflow-x-hidden overflow-y-auto">
              <table
                className="w-full min-w-[760px] border-collapse text-left text-xs"
                style={{ zoom: subTableAutoZoom } as React.CSSProperties}
              >
                <thead className="sticky top-0 z-10 border-b border-[#E4E7EC] bg-[#F9FAFB] text-[#475467]">
                  <tr className="text-[11px] font-semibold">
                    <th className="px-3 py-2">Tanggal</th>
                    <th className="px-3 py-2">DC</th>
                    <th className="px-3 py-2">Produk</th>
                    <th className="px-3 py-2">Tipe</th>
                    <th className="px-3 py-2 text-right">Delta IB</th>
                    <th className="px-3 py-2 text-center">Delta Batch</th>
                    <th className="px-3 py-2">Catatan</th>
                    <th className="px-3 py-2">Oleh</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerRows.slice(0, 120).map((r) => (
                    <tr key={r.id} className="border-b border-[#E5E7EB]">
                      <td className="px-3 py-2 font-mono whitespace-nowrap text-[#525252] tabular-nums">
                        {formatDateDMY(r.entry_date)}
                      </td>
                      <td className="px-3 py-2 font-black text-[#333333]">{r.destination}</td>
                      <td className="px-3 py-2 font-bold text-[#333333]">{r.product_code}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9.5px] font-black uppercase ${
                            r.entry_type === 'SHIPPED'
                              ? 'bg-[#DBEAFE] text-[#1E40AF]'
                              : r.entry_type === 'ADJUST'
                              ? 'bg-[#FEF3C7] text-[#92400E]'
                              : 'bg-[#EDF5E3] text-[#223F0B]'
                          }`}
                        >
                          {r.entry_type}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-black tabular-nums">
                        {r.delta_ib > 0
                          ? `+${r.delta_ib.toLocaleString('id-ID')}`
                          : r.delta_ib.toLocaleString('id-ID')}{' '}
                        IB
                      </td>
                      <td className="px-3 py-2 text-center font-bold tabular-nums">
                        {r.delta_batches > 0 ? `+${r.delta_batches}` : r.delta_batches}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-[#525252]">
                        {r.notes || r.ref_doc_code || '-'}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-[#525252]">
                        {r.created_by || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
