'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import {
  MUAT_DESTINATIONS,
  VEHICLE_CAPACITY_LIMITS,
  computeRowStats,
  formatClock,
  formatShortDate,
  matchesDestination,
  type DestKey,
  type LoadingSessionItemRecord,
  type LoadingSessionRecord,
  type MuatTableRow,
  type PalletCheckSlot,
  type VehicleTypeKey,
} from './muat/types';
import { formatIsoToDMY } from './DateInputDMY';

interface LiveLoadingStateRow {
  destination: string;
  is_active: boolean;
  operator_name: string | null;
  no_kendaraan: string | null;
  vehicle_type?: string | null;
  kir_date?: string | null;
  loading_date?: string | null;
  total_batches: number;
  total_ob_planned: number;
  total_ob_loaded: number;
  total_ob_remaining: number;
  total_ib_planned?: number;
  total_ib_loaded?: number;
  total_pallets_planned: number;
  total_pallets_loaded: number;
  total_kubikasi?: number;
  rows_snapshot?: MuatTableRow[] | null;
  items_summary?: any[] | null;
  last_action_text: string | null;
  started_at: string | null;
  updated_at: string | null;
}

interface MonitorMuatAdminProps {
  onShowToast?: (title: string, message: string, type?: 'ok' | 'error' | 'info') => void;
}

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeLiveRows(raw: LiveLoadingStateRow | undefined): MuatTableRow[] {
  if (!raw) return [];
  if (Array.isArray(raw.rows_snapshot) && raw.rows_snapshot.length > 0) {
    return raw.rows_snapshot;
  }
  // Fallback kompatibilitas bila operator belum mengirim rows_snapshot
  if (Array.isArray(raw.items_summary) && raw.items_summary.length > 0) {
    return raw.items_summary.map((it: any, idx: number) => ({
      localId: `sum-${idx}-${it.batch_id || idx}`,
      product_code: String(it.product_code || '-'),
      batch_id: String(it.batch_id || '-'),
      suhu_pengiriman: '30 C',
      ob_per_batch: Number(it.ob_planned || 0),
      ib_per_ob: 0,
      ob_per_pallet: 20,
      eceran_planned: 0,
      eceran_loaded: 0,
      eceran_checked: Boolean(it.eceran_checked),
      eceran_checked_at: null,
      eceran_checked_by: null,
      eceran_load_seq: null,
      rack_location: '-',
      qc_status: 'Release',
      so_available: true,
      so_stock_snapshot: 0,
      pallets: Array.from(
        { length: Math.max(0, Number(it.pallets_total || 0)) },
        (_, pIdx): PalletCheckSlot => ({
          palletNo: pIdx + 1,
          plannedOb: 0,
          loadedOb: pIdx < Number(it.pallets_loaded || 0) ? 1 : 0,
          checked: pIdx < Number(it.pallets_loaded || 0),
          isPartial: false,
          checkedAt: null,
          checkedBy: null,
          loadSequence: null,
        })
      ),
    }));
  }
  return [];
}

function convertSavedItemsToRows(items: LoadingSessionItemRecord[]): MuatTableRow[] {
  return items.map((it) => ({
    localId: it.id,
    product_code: it.product_code,
    batch_id: it.batch_id,
    suhu_pengiriman: it.suhu_pengiriman || '30 C',
    ob_per_batch: it.ob_per_batch,
    ib_per_ob: it.ib_per_ob,
    ob_per_pallet: it.ob_per_pallet,
    eceran_planned: it.eceran_planned,
    eceran_loaded: it.eceran_loaded,
    eceran_checked: it.eceran_checked,
    eceran_checked_at: it.eceran_checked_at,
    eceran_checked_by: it.paraf_checker || null,
    eceran_load_seq: it.eceran_load_seq,
    rack_location: it.rack_location || '-',
    qc_status: it.qc_status || 'Release',
    so_available: Boolean(it.so_available),
    so_stock_snapshot: 0,
    pallets: Array.isArray(it.pallets_data) ? it.pallets_data : [],
  }));
}

export default function MonitorMuatAdmin({ onShowToast }: MonitorMuatAdminProps) {
  const [selectedDest, setSelectedDest] = useState<DestKey>('JAKARTA');
  const [viewMode, setViewMode] = useState<'LIVE' | 'SAVED_TODAY'>('LIVE');
  const [tableZoom, setTableZoom] = useState<number>(0.9);
  const [loading, setLoading] = useState(true);

  const [liveByDest, setLiveByDest] = useState<Record<string, LiveLoadingStateRow>>({});
  const [todaySessions, setTodaySessions] = useState<LoadingSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [savedSessionItems, setSavedSessionItems] = useState<LoadingSessionItemRecord[]>([]);
  const [loadingSavedItems, setLoadingSavedItems] = useState(false);

  const fetchLiveAndToday = useCallback(async () => {
    setLoading(true);
    try {
      const todayIso = getTodayIso();
      const [{ data: liveData }, { data: sessData }] = await Promise.all([
        supabase.from('live_loading_state').select('*'),
        supabase
          .from('loading_sessions')
          .select('*')
          .eq('loading_date', todayIso)
          .order('created_at', { ascending: false })
          .limit(40),
      ]);

      if (liveData) {
        const nextMap: Record<string, LiveLoadingStateRow> = {};
        (liveData as LiveLoadingStateRow[]).forEach((row) => {
          const key = String(row.destination || '').trim().toUpperCase();
          if (key) nextMap[key] = row;
        });
        setLiveByDest(nextMap);
      }
      if (sessData) {
        setTodaySessions(sessData as LoadingSessionRecord[]);
      }
    } catch {
      // Abaikan sementara
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLiveAndToday();

    const ch = supabase
      .channel('realtime_admin_monitor_muat_v1')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'live_loading_state' },
        (payload: any) => {
          const row = payload?.new as LiveLoadingStateRow | undefined;
          if (row?.destination) {
            const key = String(row.destination).trim().toUpperCase();
            setLiveByDest((prev) => ({ ...prev, [key]: row }));
          } else {
            fetchLiveAndToday();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'loading_sessions' },
        () => fetchLiveAndToday()
      )
      .subscribe();

    const timer = setInterval(fetchLiveAndToday, 12000);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(ch);
    };
  }, [fetchLiveAndToday]);

  // Sesi selesai hari ini untuk destinasi yang dipilih
  const destSavedToday = useMemo(
    () => todaySessions.filter((s) => matchesDestination(s.destination, selectedDest)),
    [todaySessions, selectedDest]
  );

  // Pilih sesi selesai terbaru secara otomatis saat pindah destinasi / mode SAVED_TODAY
  useEffect(() => {
    if (viewMode !== 'SAVED_TODAY') return;
    if (destSavedToday.length === 0) {
      setSelectedSessionId(null);
      setSavedSessionItems([]);
      return;
    }
    const stillValid = destSavedToday.some((s) => s.id === selectedSessionId);
    if (!stillValid) {
      setSelectedSessionId(destSavedToday[0].id);
    }
  }, [viewMode, destSavedToday, selectedSessionId]);

  useEffect(() => {
    if (viewMode !== 'SAVED_TODAY' || !selectedSessionId) {
      setSavedSessionItems([]);
      return;
    }
    let active = true;
    setLoadingSavedItems(true);
    supabase
      .from('loading_session_items')
      .select('*')
      .eq('session_id', selectedSessionId)
      .order('row_order', { ascending: true })
      .then(({ data }) => {
        if (!active) return;
        setSavedSessionItems((data || []) as LoadingSessionItemRecord[]);
        setLoadingSavedItems(false);
      });
    return () => {
      active = false;
    };
  }, [viewMode, selectedSessionId]);

  const currentLive = liveByDest[selectedDest];
  const currentSavedSession = useMemo(
    () => destSavedToday.find((s) => s.id === selectedSessionId) || null,
    [destSavedToday, selectedSessionId]
  );

  const displayRows = useMemo<MuatTableRow[]>(() => {
    if (viewMode === 'LIVE') {
      return normalizeLiveRows(currentLive);
    }
    return convertSavedItemsToRows(savedSessionItems);
  }, [viewMode, currentLive, savedSessionItems]);

  const palletColumnCount = useMemo(() => {
    let maxNeeded = 12;
    displayRows.forEach((r) => {
      if (r.pallets.length > maxNeeded) maxNeeded = r.pallets.length;
    });
    return maxNeeded;
  }, [displayRows]);

  const metaInfo = useMemo(() => {
    if (viewMode === 'LIVE') {
      const vt = (String(currentLive?.vehicle_type || 'CDD').toUpperCase() as VehicleTypeKey) || 'CDD';
      return {
        vehicleType: VEHICLE_CAPACITY_LIMITS[vt] ? vt : ('CDD' as VehicleTypeKey),
        plat: currentLive?.no_kendaraan || '-',
        kirDate: currentLive?.kir_date || null,
        loadingDate: currentLive?.loading_date || getTodayIso(),
        pic: currentLive?.operator_name || '-',
        startTime: currentLive?.started_at || null,
        endTime: null as string | null,
        updatedAt: currentLive?.updated_at || null,
        docCode: null as string | null,
        savedKubikasi: Number(currentLive?.total_kubikasi || 0),
        lastAction: currentLive?.last_action_text || null,
        isActive: Boolean(currentLive?.is_active && displayRows.length > 0),
      };
    }
    const vt =
      (String(currentSavedSession?.vehicle_type || 'CDD').toUpperCase() as VehicleTypeKey) || 'CDD';
    return {
      vehicleType: VEHICLE_CAPACITY_LIMITS[vt] ? vt : ('CDD' as VehicleTypeKey),
      plat: currentSavedSession?.no_kendaraan || '-',
      kirDate: currentSavedSession?.kir_date || null,
      loadingDate: currentSavedSession?.loading_date || getTodayIso(),
      pic: currentSavedSession?.operator_logistik || '-',
      startTime: currentSavedSession?.start_time || null,
      endTime: currentSavedSession?.end_time || null,
      updatedAt: currentSavedSession?.created_at || null,
      docCode: currentSavedSession?.doc_code || null,
      savedKubikasi: Number(currentSavedSession?.total_kubikasi || 0),
      lastAction: null as string | null,
      isActive: false,
    };
  }, [viewMode, currentLive, currentSavedSession, displayRows.length]);

  const footerStats = useMemo(() => {
    let totalJibLoaded = 0;
    let totalJibPlanned = 0;
    let totalObLoaded = 0;
    let totalObPlanned = 0;
    let totalPalletsLoaded = 0;
    let calcKubikasiM3 = 0;

    displayRows.forEach((r) => {
      const st = computeRowStats(r);
      totalJibLoaded += st.loadedIb;
      totalJibPlanned += st.plannedIb;
      totalObLoaded += st.loadedOb;
      totalObPlanned += r.ob_per_batch;
      totalPalletsLoaded += st.checkedPalletsCount;
      calcKubikasiM3 += st.loadedKubikasiM3 > 0 ? st.loadedKubikasiM3 : st.plannedKubikasiM3;
    });

    return {
      totalBatch: displayRows.length,
      totalJibLoaded,
      totalJibPlanned,
      totalObLoaded,
      totalObPlanned,
      totalSisaOb: Math.max(0, totalObPlanned - totalObLoaded),
      totalPalletsLoaded,
      kubikasiM3: calcKubikasiM3 > 0 ? calcKubikasiM3 : metaInfo.savedKubikasi,
    };
  }, [displayRows, metaInfo.savedKubikasi]);

  const handleCopySummaryForSj = async () => {
    if (displayRows.length === 0) return;
    const lines = [
      `MONITOR MUAT SURAT JALAN - ${selectedDest}`,
      `Armada: ${metaInfo.vehicleType} | Plat: ${metaInfo.plat} | KIR: ${metaInfo.kirDate ? formatIsoToDMY(metaInfo.kirDate) : '-'} | Tgl: ${formatIsoToDMY(metaInfo.loadingDate)}`,
      `PIC Muat: ${metaInfo.pic} | Kubikasi: ${footerStats.kubikasiM3.toFixed(2)} m3`,
      '----------------------------------------',
      ...displayRows.map((r, idx) => {
        const st = computeRowStats(r);
        const ecerLoaded = r.eceran_checked ? r.eceran_loaded : 0;
        return `${idx + 1}. ${r.product_code} | ${r.batch_id} | Masuk: ${st.loadedOb}/${r.ob_per_batch} OB | Ecer: ${ecerLoaded} IB | Jml IB: ${(st.loadedIb > 0 ? st.loadedIb : st.plannedIb).toLocaleString('id-ID')}`;
      }),
      '----------------------------------------',
      `TOTAL: ${footerStats.totalBatch} batch | ${footerStats.totalObLoaded}/${footerStats.totalObPlanned} OB | ${(footerStats.totalJibLoaded > 0 ? footerStats.totalJibLoaded : footerStats.totalJibPlanned).toLocaleString('id-ID')} IB | ${footerStats.totalPalletsLoaded} Palet`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onShowToast?.('Ringkasan Disalin', `Data muat ${selectedDest} disalin.`, 'ok');
    } catch {
      onShowToast?.('Gagal Salin', 'Browser tidak mengizinkan akses clipboard.', 'error');
    }
  };

  const cap = VEHICLE_CAPACITY_LIMITS[metaInfo.vehicleType] || VEHICLE_CAPACITY_LIMITS.CDD;
  const isOverKubikasi = footerStats.kubikasiM3 > cap.maxM3;

  return (
    <main className="flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA] text-[#101828]">
      {/* TOP BAR MONITOR MUAT (PILIH DESTINASI + MODE LIVE/SELESAI + INFO KENDARAAN READ-ONLY) */}
      <div className="shrink-0 border-b border-[#E4E7EC] bg-white px-3.5 py-2.5 lg:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Kiri: 4 Destinasi dengan Indikator LIVE */}
          <div className="flex flex-wrap items-center gap-1.5">
            {MUAT_DESTINATIONS.map((d) => {
              const lv = liveByDest[d.key];
              const isAct = Boolean(lv?.is_active && (lv.total_batches || 0) > 0);
              const selected = selectedDest === d.key;
              return (
                <button
                  key={d.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelectedDest(d.key)}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                    selected
                      ? 'border-[#15803D] bg-[#ECFDF3] text-[#15803D] ring-1 ring-[#86EFAC]'
                      : 'border-[#E4E7EC] bg-[#F9FAFB] text-[#344054] hover:border-[#D0D5DD]'
                  }`}
                >
                  {isAct && (
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[#16A34A]" />
                  )}
                  <span>{d.label}</span>
                  {isAct && (
                    <span className="rounded-full bg-[#D1FADF] px-1.5 py-0.2 text-[10px] font-bold text-[#15803D]">
                      {lv.total_batches}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Kanan: Toggle Live / Selesai Hari Ini + Salin Ringkasan SJ */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#E4E7EC] bg-[#F2F4F7] p-0.5">
              <button
                type="button"
                aria-pressed={viewMode === 'LIVE'}
                onClick={() => setViewMode('LIVE')}
                className={`h-7 cursor-pointer rounded-lg px-2.5 text-xs font-semibold transition ${
                  viewMode === 'LIVE'
                    ? 'bg-white text-[#101828] shadow-xs'
                    : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                Live
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'SAVED_TODAY'}
                onClick={() => setViewMode('SAVED_TODAY')}
                className={`h-7 cursor-pointer rounded-lg px-2.5 text-xs font-semibold transition ${
                  viewMode === 'SAVED_TODAY'
                    ? 'bg-white text-[#101828] shadow-xs'
                    : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                Selesai ({destSavedToday.length})
              </button>
            </div>

            {viewMode === 'SAVED_TODAY' && destSavedToday.length > 0 && (
              <select
                aria-label="Pilih dokumen muat hari ini"
                value={selectedSessionId || ''}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="rounded-xl border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs leading-tight font-semibold text-[#101828]"
              >
                {destSavedToday.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.doc_code} ({s.no_kendaraan || 'Tanpa Plat'} · {formatClock(s.end_time)})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              disabled={displayRows.length === 0}
              onClick={handleCopySummaryForSj}
              className="inline-flex h-8 cursor-pointer items-center rounded-xl bg-[#15803D] px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#166534] disabled:cursor-not-allowed disabled:bg-[#D0D5DD] disabled:text-[#667085]"
            >
              Salin Ringkasan SJ
            </button>
          </div>
        </div>

        {/* Strip Metadata Kendaraan (100% Read-Only) */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-1.5 text-xs text-[#475467]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              Tujuan: <b className="text-[#101828]">{selectedDest}</b>
            </span>
            <span>
              Mobil: <b className="text-[#101828]">{metaInfo.vehicleType} ({cap.rangeText})</b>
            </span>
            <span>
              Plat: <b className="font-mono text-[#101828]">{metaInfo.plat}</b>
            </span>
            <span>
              KIR: <b className="font-mono text-[#101828] tabular-nums">{metaInfo.kirDate ? formatShortDate(metaInfo.kirDate) : '-'}</b>
            </span>
            <span>
              Tgl: <b className="font-mono text-[#101828] tabular-nums">{formatIsoToDMY(metaInfo.loadingDate)}</b>
            </span>
            <span>
              PIC Muat: <b className="text-[#15803D]">{metaInfo.pic}</b>
            </span>
            {metaInfo.docCode && (
              <span>
                Dok: <b className="font-mono text-[#101828]">{metaInfo.docCode}</b>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-full border border-[#D0D5DD] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#475467]">
              Mode Pantau (Baca Saja)
            </span>
            {metaInfo.isActive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF3] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#16A34A]" />
                Sedang Muat
              </span>
            )}
          </div>
        </div>
      </div>

      {/* FULL-WIDTH SINGLE BOX: TABEL MUAT & CHECKING (READ-ONLY) */}
      <div className="flex min-h-0 flex-1 flex-col p-3 lg:px-5 lg:py-3.5">
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white shadow-xs">
          {/* Header Kotak Ceklis */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="m-0 text-sm font-semibold text-[#101828]">
                Pantau Muat &amp; Checking ({selectedDest})
              </h1>
              {metaInfo.startTime && (
                <span className="rounded-md bg-[#f6faf0] px-2 py-0.5 text-[10.5px] font-bold text-[#2f5225]">
                  Mulai {formatClock(metaInfo.startTime)}
                  {metaInfo.endTime ? ` - Selesai ${formatClock(metaInfo.endTime)}` : ''}
                </span>
              )}
              {metaInfo.lastAction && viewMode === 'LIVE' && (
                <span className="hidden rounded-md bg-[#eef6e4] px-2 py-0.5 text-[10.5px] font-semibold text-[#2f5225] md:inline">
                  Aktivitas: {metaInfo.lastAction}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div
                className="inline-flex items-center overflow-hidden rounded-full border border-[#e1e4d9] bg-[#f6faf0]"
                role="group"
                aria-label="Zoom Tabel Monitor Muat"
              >
                <button
                  type="button"
                  aria-label="Perkecil tabel"
                  disabled={tableZoom <= 0.6}
                  onClick={() =>
                    setTableZoom((z) => Math.max(0.6, Math.round((z - 0.1) * 100) / 100))
                  }
                  className="flex h-7 w-7 cursor-pointer items-center justify-center text-xs font-black text-[#1e3317] hover:bg-[#eef6e4] disabled:opacity-35"
                >
                  -
                </button>
                <button
                  type="button"
                  onClick={() => setTableZoom((z) => (z === 0.9 ? 1 : 0.9))}
                  className="h-7 cursor-pointer px-1.5 text-[10.5px] font-extrabold text-[#2f5225] tabular-nums hover:bg-[#eef6e4]"
                >
                  {Math.round(tableZoom * 100)}%
                </button>
                <button
                  type="button"
                  aria-label="Perbesar tabel"
                  disabled={tableZoom >= 1.2}
                  onClick={() =>
                    setTableZoom((z) => Math.min(1.2, Math.round((z + 0.1) * 100) / 100))
                  }
                  className="flex h-7 w-7 cursor-pointer items-center justify-center text-xs font-black text-[#1e3317] hover:bg-[#eef6e4] disabled:opacity-35"
                >
                  +
                </button>
              </div>
              <button
                type="button"
                onClick={fetchLiveAndToday}
                disabled={loading}
                className="h-7 cursor-pointer rounded-full border border-[#e1e4d9] bg-[#f6faf0] px-2.5 text-[11px] font-bold text-[#2f5225] hover:border-[#84ba49]"
              >
                {loading ? '...' : 'Refresh'}
              </button>
            </div>
          </div>

          {/* Tabel Ceklis Read-Only Full Width */}
          <div className="relative flex-1 overflow-auto">
            <table
              className="w-max min-w-full table-fixed border-separate border-spacing-0"
              style={{ zoom: tableZoom } as React.CSSProperties}
            >
              <thead>
                <tr>
                  <th className="sticky top-0 left-0 z-40 w-[32px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1 py-2 text-center text-[11px] font-semibold text-[#475467]">
                    No
                  </th>
                  <th className="sticky top-0 left-[32px] z-40 w-[56px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1.5 py-2 text-left text-[11px] font-semibold text-[#475467]">
                    Kode
                  </th>
                  <th className="sticky top-0 left-[88px] z-40 w-[108px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1.5 py-2 text-left text-[11px] font-semibold text-[#475467]">
                    No. Batch
                  </th>
                  <th className="sticky top-0 left-[196px] z-40 w-[46px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1 py-2 text-right text-[11px] font-semibold text-[#475467]">
                    OB
                  </th>
                  <th className="sticky top-0 left-[242px] z-40 w-[44px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1 py-2 text-right text-[11px] font-semibold text-[#475467]">
                    IB/OB
                  </th>
                  <th className="sticky top-0 left-[286px] z-40 w-[50px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1 py-2 text-center text-[11px] font-semibold text-[#475467]">
                    Ecer
                  </th>
                  <th className="sticky top-0 left-[336px] z-40 w-[64px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1.5 py-2 text-right text-[11px] font-semibold text-[#475467]">
                    Jml IB
                  </th>
                  <th className="sticky top-0 left-[400px] z-40 w-[76px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-1.5 py-2 text-left text-[11px] font-semibold text-[#475467] shadow-[2px_0_4px_rgba(16,24,40,0.06)]">
                    Cek Muat
                  </th>
                  {Array.from({ length: palletColumnCount }, (_, i) => (
                    <th
                      key={i}
                      className="sticky top-0 z-30 w-[38px] border-r border-b border-[#E4E7EC] bg-[#F9FAFB] px-0.5 py-2 text-center text-[11px] font-semibold text-[#475467]"
                    >
                      {i + 1}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {loadingSavedItems ? (
                  <tr>
                    <td
                      colSpan={8 + palletColumnCount}
                      className="py-12 text-center text-xs font-semibold text-[#5c6a53]"
                    >
                      Memuat detail sesi muat...
                    </td>
                  </tr>
                ) : displayRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8 + palletColumnCount}
                      className="py-12 text-center text-xs font-medium text-[#5c6a53]"
                    >
                      {viewMode === 'LIVE'
                        ? `Belum ada muatan aktif (${selectedDest}).`
                        : `Belum ada sesi selesai (${selectedDest}).`}
                    </td>
                  </tr>
                ) : (
                  displayRows.map((row, rowIdx) => {
                    const stats = computeRowStats(row);
                    const rowBg = rowIdx % 2 === 0 ? 'bg-white' : 'bg-[#f6faf0]';
                    const isAllLoaded =
                      (row.ob_per_batch > 0 && stats.loadedOb >= row.ob_per_batch) ||
                      (row.ob_per_batch === 0 && row.eceran_planned > 0 && row.eceran_checked);

                    return (
                      <tr key={row.localId || `${row.batch_id}-${rowIdx}`}>
                        <td
                          className={`sticky left-0 z-20 h-[36px] border-r border-b border-[#e1e4d9] px-1 text-center text-[11px] font-bold text-[#5c6a53] ${rowBg}`}
                        >
                          {rowIdx + 1}
                        </td>
                        <td
                          className={`sticky left-[32px] z-20 h-[36px] border-r border-b border-[#e1e4d9] px-1.5 ${rowBg}`}
                        >
                          <span className="text-[11px] font-extrabold text-[#2f5225]">
                            {row.product_code}
                          </span>
                        </td>
                        <td
                          className={`sticky left-[88px] z-20 h-[36px] border-r border-b border-[#e1e4d9] px-1.5 ${rowBg}`}
                        >
                          <span className="block truncate font-mono text-[11px] font-bold text-[#1c2418]">
                            {row.batch_id}
                          </span>
                        </td>
                        <td
                          className={`sticky left-[196px] z-20 h-[36px] border-r border-b border-[#e1e4d9] px-1.5 text-right text-[11px] font-bold text-[#1c2418] tabular-nums ${rowBg}`}
                        >
                          {row.ob_per_batch}
                        </td>
                        <td
                          className={`sticky left-[242px] z-20 h-[36px] border-r border-b border-[#e1e4d9] px-1.5 text-right text-[11px] font-bold text-[#1c2418] tabular-nums ${rowBg}`}
                        >
                          {row.ib_per_ob}
                        </td>
                        <td
                          className={`sticky left-[286px] z-20 h-[36px] border-r border-b border-[#e1e4d9] p-1 text-center ${rowBg}`}
                        >
                          <span
                            className={`flex h-[26px] w-full items-center justify-center rounded-md border text-[10px] font-extrabold tabular-nums ${
                              row.eceran_checked
                                ? row.eceran_loaded !== row.eceran_planned
                                  ? 'border-[#c98a24] bg-[#faf0dc] text-[#8a5a08]'
                                  : 'border-[#84ba49] bg-[#84ba49] text-[#1e3317]'
                                : 'border-[#e1e4d9] bg-white text-[#5c6a53]'
                            }`}
                          >
                            {row.eceran_checked
                              ? row.eceran_loaded !== row.eceran_planned
                                ? `${row.eceran_loaded}/${row.eceran_planned}`
                                : `v ${row.eceran_loaded}`
                              : row.eceran_planned}
                          </span>
                        </td>
                        <td
                          className={`sticky left-[336px] z-20 h-[36px] border-r border-b border-[#e1e4d9] px-1.5 text-right text-[11px] font-extrabold text-[#1e3317] tabular-nums ${rowBg}`}
                        >
                          {(stats.loadedIb > 0
                            ? stats.loadedIb
                            : stats.plannedIb
                          ).toLocaleString('id-ID')}
                        </td>
                        <td
                          className={`sticky left-[400px] z-20 h-[36px] border-r border-b border-[#e1e4d9] px-1.5 shadow-[2px_0_4px_rgba(30,51,23,0.06)] ${rowBg}`}
                        >
                          {stats.loadedOb === 0 && !isAllLoaded ? (
                            <span className="inline-flex items-center rounded-full bg-[#e1e4d9] px-1.5 py-0.5 text-[9.5px] font-bold text-[#5c6a53] tabular-nums">
                              0/{row.ob_per_batch}
                            </span>
                          ) : isAllLoaded ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#eef6e4] px-1.5 py-0.5 text-[9.5px] font-bold text-[#2f5225] tabular-nums">
                              {stats.loadedOb}/{row.ob_per_batch}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-[#faf0dc] px-1.5 py-0.5 text-[9.5px] font-bold text-[#8a5a08] tabular-nums">
                              {stats.loadedOb}/{row.ob_per_batch}
                            </span>
                          )}
                        </td>

                        {/* Kolom Palet 1..12+ (Murni Read-Only) */}
                        {Array.from({ length: palletColumnCount }, (_, pIdx) => {
                          const slot = row.pallets[pIdx];
                          if (!slot) {
                            return (
                              <td
                                key={pIdx}
                                className={`h-[36px] border-r border-b border-[#e1e4d9] p-1 text-center ${rowBg}`}
                              >
                                <span className="flex h-[26px] w-full items-center justify-center rounded-md border border-[#e1e4d9] bg-[#f0efe8] text-[10px] font-bold text-[#8b9782] opacity-45">
                                  -
                                </span>
                              </td>
                            );
                          }

                          return (
                            <td
                              key={pIdx}
                              className={`h-[36px] border-r border-b border-[#e1e4d9] p-1 text-center ${rowBg}`}
                              title={
                                slot.checked
                                  ? `Palet ${slot.palletNo}: ${slot.loadedOb}/${slot.plannedOb} OB (Urutan #${slot.loadSequence || '-'} · ${formatClock(slot.checkedAt)})`
                                  : `Palet ${slot.palletNo}: ${slot.plannedOb} OB (Belum masuk)`
                              }
                            >
                              <span
                                className={`flex h-[26px] w-full items-center justify-center rounded-md border text-[10px] font-extrabold tabular-nums ${
                                  slot.checked
                                    ? slot.isPartial
                                      ? 'border-[#c98a24] bg-[#faf0dc] text-[#8a5a08]'
                                      : 'border-[#84ba49] bg-[#84ba49] text-[#1e3317]'
                                    : 'border-[#e1e4d9] bg-white text-[#5c6a53]'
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
                              </span>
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

          {/* Footer Ringkasan (Identik Box Ceklis) */}
          <div className="flex shrink-0 flex-wrap items-center gap-4 border-t border-[#e1e4d9] bg-[#f6faf0] px-4 py-2 text-[11.5px] font-semibold text-[#5c6a53]">
            <span>
              Total batch: <b className="text-[#1e3317]">{footerStats.totalBatch}</b>
            </span>
            <span>
              Total Jumlah IB:{' '}
              <b className="text-[#1e3317]">
                {(footerStats.totalJibLoaded > 0
                  ? footerStats.totalJibLoaded
                  : footerStats.totalJibPlanned
                ).toLocaleString('id-ID')}
              </b>
            </span>
            <span>
              Total OB termuat:{' '}
              <b className="text-[#1e3317]">
                {footerStats.totalObLoaded.toLocaleString('id-ID')}
              </b>
              /{footerStats.totalObPlanned.toLocaleString('id-ID')}
            </span>
            <span>
              Sisa: <b className="text-[#8a5a08]">{footerStats.totalSisaOb} OB</b>
            </span>
            <span>
              Palet masuk: <b className="text-[#1e3317]">{footerStats.totalPalletsLoaded}</b>
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                isOverKubikasi
                  ? 'bg-[#FEE2E2] text-[#B91C1C]'
                  : 'bg-white text-[#1e3317] ring-1 ring-[#e1e4d9]'
              }`}
            >
              Kubikasi: {footerStats.kubikasiM3.toFixed(2)} / {cap.maxM3} m3 ({cap.label})
            </span>

            <div className="ml-auto flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#84ba49]" />
                masuk penuh
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#c98a24]" />
                parsial
              </span>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
