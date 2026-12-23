'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { extractProductCode5 } from './muat/types';
import DateInputDMY, { formatIsoToDMY } from './DateInputDMY';

export interface SpvReadyShipmentRow {
  id: string;
  ready_date: string;
  product_code: string;
  product_name: string | null;
  batch_id: string;
  qty_ib: number;
  qty_ob: number;
  rack_location: string | null;
  status: string;
  allocated_destination: string | null;
  notes: string | null;
  submitted_by: string | null;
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

interface ReleaseRefLite {
  batch_id: string;
  status?: string;
  destination?: string;
  product_name?: string;
}

interface SpvReadyShipPanelProps {
  pallets: PalletLite[];
  releaseRefs: ReleaseRefLite[];
  masterCodeNames: Record<string, string>;
  currentUserId: string;
  currentUserName: string;
  canWrite: boolean;
  onShowToast: (title: string, message: string, type?: 'ok' | 'error' | 'info') => void;
}

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateDMY(isoDate?: string | null): string {
  if (!isoDate) return '-';
  return formatIsoToDMY(isoDate) || isoDate;
}

function cleanBatchStr(val: unknown): string {
  return String(val ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim()
    .toUpperCase();
}

export default function SpvReadyShipPanel({
  pallets,
  releaseRefs,
  masterCodeNames,
  currentUserId,
  currentUserName,
  canWrite,
  onShowToast,
}: SpvReadyShipPanelProps) {
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIso());
  const [viewScope, setViewScope] = useState<'DATE' | 'ALL'>('DATE');
  const [tableSearch, setTableSearch] = useState('');
  const [readyRows, setReadyRows] = useState<SpvReadyShipmentRow[]>([]);
  const [ibPerBatchByProd, setIbPerBatchByProd] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Input baris cepat (IB otomatis dari Master Kode Kolom L)
  const [draftBatch, setDraftBatch] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const batchInputRef = useRef<HTMLInputElement>(null);

  // Modal peringatan duplikat (jika batch pernah diinput sebelumnya, termasuk kemarin)
  const [duplicateConfirm, setDuplicateConfirm] = useState<{
    batchId: string;
    productCode: string;
    productName: string;
    rackLocation: string;
    qtyIb: number;
    notes: string;
    previousEntries: SpvReadyShipmentRow[];
  } | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: rowsData }, { data: specData }, { data: mcData }] = await Promise.all([
        supabase
          .from('spv_ready_shipments')
          .select('*')
          .neq('status', 'CANCELLED')
          .order('ready_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(800),
        supabase
          .from('muat_product_specs')
          .select('product_code, ib_per_batch, default_ob_per_batch, ib_per_ob')
          .limit(1500),
        supabase
          .from('master_codes')
          .select('unique_code, raw_specs')
          .limit(1500),
      ]);
      if (rowsData) setReadyRows(rowsData as SpvReadyShipmentRow[]);

      // Susun peta Qty IB per batch dari Master Kode Kolom L (prioritas muat_product_specs.ib_per_batch -> raw_specs.ib_per_batch)
      const ibMap: Record<string, number> = {};
      (mcData || []).forEach((m: any) => {
        const code = cleanBatchStr(m.unique_code);
        if (!code) return;
        const rawIb = Number(m?.raw_specs?.ib_per_batch || 0);
        if (rawIb > 0) ibMap[code] = Math.round(rawIb);
      });
      (specData || []).forEach((s: any) => {
        const code = cleanBatchStr(s.product_code);
        if (!code) return;
        const colL = Number(s.ib_per_batch || 0);
        if (colL > 0) {
          ibMap[code] = Math.round(colL);
        } else if (!ibMap[code]) {
          const defOb = Number(s.default_ob_per_batch || 0);
          const ibOb = Number(s.ib_per_ob || 0);
          if (defOb > 0 && ibOb > 0) ibMap[code] = Math.round(defOb * ibOb);
        }
      });
      setIbPerBatchByProd(ibMap);
    } catch {
      // Abaikan sementara jika offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const ch = supabase
      .channel('realtime_spv_ready_table_v2')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'spv_ready_shipments' },
        () => fetchData()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [fetchData]);

  // Peta info gudang & Cek Rilis per batch (untuk auto-isi nama, status QC, & lokasi rak)
  const batchInfoLookup = useMemo(() => {
    const map = new Map<
      string,
      {
        batchId: string;
        productCode: string;
        productName: string;
        qcStatus: 'Release' | 'Quarantine' | 'Belum Cek Rilis';
        rackLocation: string;
      }
    >();

    releaseRefs.forEach((r) => {
      const b = cleanBatchStr(r.batch_id);
      if (!b) return;
      const code = extractProductCode5(b);
      const st =
        String(r.status || '').trim().toLowerCase() === 'release'
          ? 'Release'
          : 'Quarantine';
      map.set(b, {
        batchId: b,
        productCode: code,
        productName: r.product_name || masterCodeNames[code] || code,
        qcStatus: st,
        rackLocation: 'Belum di Rak',
      });
    });

    const lanesByBatch = new Map<string, { lanes: Set<string>; count: number; status: string }>();
    pallets.forEach((p) => {
      const b = cleanBatchStr(p.batch_id);
      if (!b) return;
      const lvl = String(p.level ?? '').toUpperCase();
      const ln = String(p.lane ?? '').toUpperCase();
      const isStg = lvl === '0' || lvl === 'STAGING' || ln === 'STAGING' || Number(p.deep) === 0;
      if (!lanesByBatch.has(b)) {
        lanesByBatch.set(b, { lanes: new Set(), count: 0, status: p.status || 'Quarantine' });
      }
      const entry = lanesByBatch.get(b)!;
      entry.count += 1;
      entry.lanes.add(isStg ? 'STAGING' : `${ln}-${lvl}`);
      if (String(p.status || '').toLowerCase() !== 'release') {
        entry.status = 'Quarantine';
      }
    });

    lanesByBatch.forEach((info, b) => {
      const code = extractProductCode5(b);
      const prev = map.get(b);
      const loc = `${Array.from(info.lanes).join(', ')} (${info.count} plt)`;
      const qc: 'Release' | 'Quarantine' | 'Belum Cek Rilis' =
        String(info.status).toLowerCase() === 'release' ? 'Release' : 'Quarantine';
      map.set(b, {
        batchId: b,
        productCode: code,
        productName: prev?.productName || masterCodeNames[code] || code,
        qcStatus: qc,
        rackLocation: loc,
      });
    });

    return map;
  }, [pallets, releaseRefs, masterCodeNames]);

  // Peta duplikat lintas tanggal
  const priorByBatch = useMemo(() => {
    const map = new Map<string, SpvReadyShipmentRow[]>();
    readyRows.forEach((row) => {
      const b = cleanBatchStr(row.batch_id);
      if (!b) return;
      const arr = map.get(b) || [];
      arr.push(row);
      map.set(b, arr);
    });
    return map;
  }, [readyRows]);

  // Saran datalist autocomplete saat SPV mengetik batch (tetap bebas ketik batch baru di luar daftar)
  const batchSuggestions = useMemo(() => {
    const q = cleanBatchStr(draftBatch);
    const list: string[] = [];
    batchInfoLookup.forEach((_v, k) => {
      if (!q || k.includes(q)) list.push(k);
    });
    return list.sort().slice(0, 40);
  }, [batchInfoLookup, draftBatch]);

  const draftCleanBatch = cleanBatchStr(draftBatch);
  const draftCode5 = draftCleanBatch ? extractProductCode5(draftCleanBatch) : '';
  const draftLookup = draftCleanBatch ? batchInfoLookup.get(draftCleanBatch) : undefined;
  const draftProdName =
    draftLookup?.productName || (draftCode5 ? masterCodeNames[draftCode5] || draftCode5 : '-');
  const draftQcStatus: 'Release' | 'Quarantine' | 'Belum Cek Rilis' =
    draftLookup?.qcStatus || 'Belum Cek Rilis';
  const draftAutoIb = draftCode5 ? ibPerBatchByProd[draftCode5] || 0 : 0;
  const draftPriorMatches = draftCleanBatch ? priorByBatch.get(draftCleanBatch) || [] : [];

  const getRowEffectiveIb = useCallback(
    (row: SpvReadyShipmentRow): number => {
      const code = cleanBatchStr(row.product_code);
      const colL = code ? ibPerBatchByProd[code] || 0 : 0;
      if (colL > 0) return colL;
      return Math.max(0, Number(row.qty_ib || 0));
    },
    [ibPerBatchByProd]
  );

  const executeInsertRow = async (params: {
    batchId: string;
    productCode: string;
    productName: string;
    rackLocation: string;
    qtyIb: number;
    notes: string;
  }) => {
    setBusy(true);
    try {
      const { error } = await supabase.from('spv_ready_shipments').insert({
        ready_date: selectedDate,
        product_code: params.productCode,
        product_name: params.productName,
        batch_id: params.batchId,
        qty_ib: Math.max(0, Math.round(params.qtyIb || 0)),
        qty_ob: 0,
        rack_location: params.rackLocation || 'Belum di Rak',
        status: 'READY',
        notes: params.notes.trim() || null,
        submitted_by: currentUserName || 'SPV',
        submitted_by_id: currentUserId || null,
      });
      if (error) throw error;
      setDraftBatch('');
      setDraftNotes('');
      setDuplicateConfirm(null);
      await fetchData();
      setTimeout(() => batchInputRef.current?.focus(), 30);
    } catch (err: any) {
      onShowToast('Gagal Simpan', err?.message || 'Cek koneksi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAddRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !draftCleanBatch) return;

    const payload = {
      batchId: draftCleanBatch,
      productCode: draftCode5,
      productName: draftProdName,
      rackLocation: draftLookup?.rackLocation || 'Belum di Rak',
      qtyIb: draftAutoIb,
      notes: draftNotes,
    };

    if (draftPriorMatches.length > 0) {
      setDuplicateConfirm({
        ...payload,
        previousEntries: draftPriorMatches,
      });
      return;
    }

    executeInsertRow(payload);
  };

  const handleBulkPasteSave = async () => {
    if (!canWrite) return;
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const toInsert: any[] = [];
    const duplicateBatches: string[] = [];

    for (const line of lines) {
      const parts = line.split(/[\t,;]+/).map((p) => p.trim());
      const b = cleanBatchStr(parts[0]);
      if (!b || b === 'NO.BATCH' || b === 'BATCH' || b === 'NO BATCH') continue;
      if (priorByBatch.has(b)) {
        duplicateBatches.push(b);
      }
      const code = extractProductCode5(b);
      const info = batchInfoLookup.get(b);
      const autoIb = ibPerBatchByProd[code] || 0;
      const notes = parts[1] && Number.isNaN(Number(parts[1])) ? parts[1] : parts[2] || null;
      toInsert.push({
        ready_date: selectedDate,
        product_code: code,
        product_name: info?.productName || masterCodeNames[code] || code,
        batch_id: b,
        qty_ib: autoIb,
        qty_ob: 0,
        rack_location: info?.rackLocation || 'Belum di Rak',
        status: 'READY',
        notes,
        submitted_by: currentUserName || 'SPV',
        submitted_by_id: currentUserId || null,
      });
    }

    if (toInsert.length === 0) {
      onShowToast('Data Kosong', 'Masukkan minimal 1 nomor batch.', 'error');
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase.from('spv_ready_shipments').insert(toInsert);
      if (error) throw error;
      onShowToast(
        duplicateBatches.length > 0 ? 'Tersimpan (Ada Duplikat)' : 'Data Tersimpan',
        duplicateBatches.length > 0
          ? `${toInsert.length} batch disimpan. Duplikat: ${duplicateBatches.slice(0, 4).join(', ')}.`
          : `${toInsert.length} batch disimpan (${formatDateDMY(selectedDate)}).`,
        duplicateBatches.length > 0 ? 'info' : 'ok'
      );
      setBulkText('');
      setShowBulkPaste(false);
      await fetchData();
    } catch (err: any) {
      onShowToast('Gagal Simpan', err?.message || 'Error.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRow = async (row: SpvReadyShipmentRow) => {
    if (!canWrite) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from('spv_ready_shipments')
        .update({ status: 'CANCELLED', updated_at: new Date().toISOString() })
        .eq('id', row.id);
      if (error) throw error;
      await fetchData();
    } catch (err: any) {
      onShowToast('Gagal Hapus Baris', err?.message || 'Error.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const visibleRows = useMemo(() => {
    const q = tableSearch.trim().toUpperCase();
    return readyRows.filter((r) => {
      if (viewScope === 'DATE' && r.ready_date !== selectedDate) return false;
      if (!q) return true;
      return (
        cleanBatchStr(r.batch_id).includes(q) ||
        cleanBatchStr(r.product_code).includes(q) ||
        String(r.product_name || '').toUpperCase().includes(q) ||
        String(r.notes || '').toUpperCase().includes(q)
      );
    });
  }, [readyRows, viewScope, selectedDate, tableSearch]);

  const summary = useMemo(() => {
    const prodSet = new Set<string>();
    let totalIb = 0;
    visibleRows.forEach((r) => {
      prodSet.add(cleanBatchStr(r.product_code));
      totalIb += getRowEffectiveIb(r);
    });
    return { totalBatch: visibleRows.length, totalProd: prodSet.size, totalIb };
  }, [visibleRows, getRowEffectiveIb]);

  return (
    <main className="flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA] p-3 sm:p-4">
      <div className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col gap-3">
        {/* Top Bar Ringkas */}
        <section className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E4E7EC] bg-white px-4 py-3 shadow-xs">
          <div>
            <h1 className="m-0 text-base font-semibold text-[#101828]">Siap Kirim (SPV)</h1>
            <p className="mt-0.5 mb-0 text-xs text-[#667085]">
              Langkah 1 · Catat nomor batch yang siap dialokasikan oleh PPIC.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-xl border border-[#D0D5DD] bg-[#F9FAFB] px-2.5 py-1.5">
              <label
                htmlFor="spv-ready-date"
                className="text-xs font-medium text-[#475467]"
              >
                Tanggal
              </label>
              <DateInputDMY
                id="spv-ready-date"
                value={selectedDate}
                allowEmpty={false}
                ariaLabel="Tanggal Alokasi SPV (dd/mm/yyyy)"
                onChange={(iso) => {
                  setSelectedDate(iso);
                  setViewScope('DATE');
                }}
                inputClassName="text-[#101828]"
              />
            </div>

            <div className="inline-flex rounded-xl border border-[#E4E7EC] bg-[#F2F4F7] p-0.5">
              <button
                type="button"
                aria-pressed={viewScope === 'DATE'}
                onClick={() => setViewScope('DATE')}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  viewScope === 'DATE'
                    ? 'bg-white text-[#101828] shadow-xs'
                    : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                Tanggal Ini
              </button>
              <button
                type="button"
                aria-pressed={viewScope === 'ALL'}
                onClick={() => setViewScope('ALL')}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  viewScope === 'ALL'
                    ? 'bg-white text-[#101828] shadow-xs'
                    : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                Semua
              </button>
            </div>

            <input
              type="text"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Cari batch / produk..."
              className="h-9 w-40 rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#101828] placeholder:text-[#98A2B3] focus:border-[#15803D] focus:outline-none"
            />

            {canWrite && (
              <button
                type="button"
                onClick={() => setShowBulkPaste((v) => !v)}
                className="h-9 cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs font-semibold text-[#344054] hover:bg-[#F9FAFB]"
              >
                {showBulkPaste ? 'Tutup' : 'Paste Excel'}
              </button>
            )}
          </div>
        </section>

        {/* Area Bulk Paste Opsional */}
        {showBulkPaste && canWrite && (
          <section className="shrink-0 rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-3.5 shadow-xs">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-black text-[#333333] uppercase">
                Paste Batch ({formatDateDMY(selectedDate)})
              </span>
              <span className="text-[11px] font-semibold text-[#525252]">
                1 batch per baris · IB otomatis (Master Kode L)
              </span>
            </div>
            <textarea
              rows={4}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'HTVTC526001\nHTCEFX26001'}
              className="w-full rounded-xl border border-[#D1D5DB] bg-white p-2.5 font-mono text-xs text-[#333333] focus:border-[#333333] focus:outline-none"
            />
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkPaste(false)}
                className="h-8 cursor-pointer rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs font-bold text-[#333333]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busy || !bulkText.trim()}
                onClick={handleBulkPasteSave}
                className="h-8 cursor-pointer rounded-lg bg-[#87BD40] px-4 text-xs font-black text-[#111827] uppercase hover:brightness-95 disabled:opacity-40"
              >
                Simpan
              </button>
            </div>
          </section>
        )}

        {/* TABEL SPREADSHEET INPUT SPV */}
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white shadow-xs">
          {/* Baris Input Cepat SPV */}
          {canWrite && (
            <form
              onSubmit={handleQuickAddRow}
              className={`shrink-0 border-b border-[#E4E7EC] px-3.5 py-3 ${
                draftPriorMatches.length > 0 ? 'bg-[#FFFBEB]' : 'bg-[#F9FAFB]'
              }`}
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
                <div className="sm:col-span-4">
                  <label htmlFor="spv-quick-batch" className="sr-only">
                    Nomor Batch
                  </label>
                  <input
                    ref={batchInputRef}
                    id="spv-quick-batch"
                    list="spv-batch-suggestions"
                    type="text"
                    required
                    value={draftBatch}
                    onChange={(e) => setDraftBatch(e.target.value.toUpperCase())}
                    placeholder="Ketik No. Batch..."
                    autoComplete="off"
                    className={`h-10 w-full rounded-xl border bg-white px-3 font-mono text-xs font-semibold text-[#101828] uppercase focus:outline-none ${
                      draftPriorMatches.length > 0
                        ? 'border-[#D97706] ring-1 ring-[#F59E0B]'
                        : 'border-[#D0D5DD] focus:border-[#15803D]'
                    }`}
                  />
                  <datalist id="spv-batch-suggestions">
                    {batchSuggestions.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs sm:col-span-4">
                  {draftCleanBatch ? (
                    <>
                      <span className="rounded-md bg-[#101828] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                        {draftCode5}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          draftQcStatus === 'Release'
                            ? 'bg-[#ECFDF3] text-[#15803D]'
                            : draftQcStatus === 'Quarantine'
                            ? 'bg-[#FFF7ED] text-[#C2410C]'
                            : 'bg-[#EFF6FF] text-[#1D4ED8]'
                        }`}
                      >
                        {draftQcStatus}
                      </span>
                      <span className="rounded-md bg-[#ECFDF3] px-2 py-0.5 text-[11px] font-semibold text-[#15803D] tabular-nums">
                        {draftAutoIb.toLocaleString('id-ID')} IB
                      </span>
                      <span className="truncate font-medium text-[#475467]">
                        {draftProdName}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-[#667085]">
                      Jumlah IB dihitung otomatis dari Master Kode
                    </span>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <input
                    type="text"
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    placeholder="Catatan opsional"
                    aria-label="Catatan"
                    className="h-10 w-full rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs text-[#101828] placeholder:text-[#98A2B3] focus:border-[#15803D] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={busy || !draftCleanBatch}
                    className={`h-10 w-full cursor-pointer rounded-xl text-xs font-semibold transition disabled:opacity-40 ${
                      draftPriorMatches.length > 0
                        ? 'border border-[#D97706] bg-[#FEF3C7] text-[#B45309] hover:bg-[#FDE68A]'
                        : 'bg-[#15803D] text-white shadow-xs hover:bg-[#166534]'
                    }`}
                  >
                    {draftPriorMatches.length > 0 ? 'Duplikat +' : '+ Tambah'}
                  </button>
                </div>
              </div>

              {draftPriorMatches.length > 0 && (
                <div
                  role="alert"
                  className="mt-2 rounded-lg border border-[#F59E0B] bg-[#FEF3C7] px-2.5 py-1.5 text-[11px] font-bold text-[#92400E]"
                >
                  DUPLIKAT: <b>{draftCleanBatch}</b> sudah tercatat pada{' '}
                  <b>{formatDateDMY(draftPriorMatches[0].ready_date)}</b> ({draftPriorMatches[0].status}).
                </div>
              )}
            </form>
          )}

          {/* Tabel Utama SPV */}
          <div className="flex-1 overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-[#E4E7EC] bg-[#F9FAFB] text-[#475467]">
                <tr className="text-[11px] font-semibold">
                  {canWrite && (
                    <th className="w-9 px-1.5 py-2 text-center" aria-label="Hapus" />
                  )}
                  <th className="w-10 px-2 py-2 text-center">No</th>
                  <th className="px-2.5 py-2">Tanggal</th>
                  <th className="px-2.5 py-2">No. Batch</th>
                  <th className="px-2.5 py-2">Kode</th>
                  <th className="px-2.5 py-2">Nama Produk</th>
                  <th className="px-2.5 py-2 text-right">Qty (IB)</th>
                  <th className="px-2.5 py-2 text-center">Status QC</th>
                  <th className="px-2.5 py-2">Lokasi</th>
                  <th className="px-2.5 py-2 text-center">Alokasi</th>
                  <th className="px-2.5 py-2">Catatan</th>
                </tr>
              </thead>
              <tbody>
                {loading && visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-10 text-center text-xs text-[#6B7280]">
                      Memuat...
                    </td>
                  </tr>
                ) : visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-10 text-center text-xs text-[#6B7280]">
                      Belum ada data ({formatDateDMY(selectedDate)}).
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row, idx) => {
                    const cleanB = cleanBatchStr(row.batch_id);
                    const lookup = batchInfoLookup.get(cleanB);
                    const qc = lookup?.qcStatus || 'Belum Cek Rilis';
                    const isDup = (priorByBatch.get(cleanB)?.length || 0) > 1;
                    const effectiveIb = getRowEffectiveIb(row);

                    return (
                      <tr
                        key={row.id}
                        className={`border-b border-[#E5E7EB] transition hover:bg-[#F9FAFB] ${
                          idx % 2 === 1 ? 'bg-[#F8FAFC]/60' : 'bg-white'
                        }`}
                      >
                        {canWrite && (
                          <td className="px-1.5 py-2 text-center">
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Hapus baris ${row.batch_id}`}
                              title="Hapus baris"
                              onClick={() => handleDeleteRow(row)}
                              className="mx-auto flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#9CA3AF] transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                            >
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="h-3.5 w-3.5"
                              >
                                <path d="M3 6h18" />
                                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                <path d="M10 11v6M14 11v6" />
                              </svg>
                            </button>
                          </td>
                        )}
                        <td className="px-2 py-2 text-center font-bold text-[#6B7280]">
                          {idx + 1}
                        </td>
                        <td className="px-2.5 py-2 font-mono text-[11.5px] font-semibold whitespace-nowrap text-[#525252] tabular-nums">
                          {formatDateDMY(row.ready_date)}
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-black text-[#1F2937]">
                              {row.batch_id}
                            </span>
                            {isDup && (
                              <span
                                title="Batch tercatat lebih dari 1 kali"
                                className="rounded bg-[#FEF3C7] px-1.5 py-0.2 text-[9px] font-black text-[#92400E] uppercase"
                              >
                                Duplikat
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 font-black text-[#333333]">
                          {row.product_code}
                        </td>
                        <td className="max-w-[200px] truncate px-2.5 py-2 text-[#525252]">
                          {row.product_name || masterCodeNames[row.product_code] || '-'}
                        </td>
                        <td
                          className="px-2.5 py-2 text-right font-black text-[#1F2937] tabular-nums"
                          title="Otomatis dari Master Kode Kolom L"
                        >
                          {effectiveIb.toLocaleString('id-ID')} IB
                        </td>
                        <td className="px-2.5 py-2 text-center">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-black uppercase ${
                              qc === 'Release'
                                ? 'bg-[#EDF5E3] text-[#223F0B]'
                                : qc === 'Quarantine'
                                ? 'bg-[#FCF0E8] text-[#9A3412]'
                                : 'bg-[#DBEAFE] text-[#1E40AF]'
                            }`}
                          >
                            {qc}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-[11px] font-semibold text-[#525252]">
                          {lookup?.rackLocation || row.rack_location || 'Belum di Rak'}
                        </td>
                        <td className="px-2.5 py-2 text-center">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-black uppercase ${
                              row.status === 'SHIPPED'
                                ? 'bg-[#DBEAFE] text-[#1E40AF]'
                                : row.status === 'ALLOCATED'
                                ? 'bg-[#EDF5E3] text-[#223F0B]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                            }`}
                          >
                            {row.status}
                            {row.allocated_destination ? ` (${row.allocated_destination})` : ''}
                          </span>
                        </td>
                        <td className="max-w-[160px] truncate px-2.5 py-2 text-[11px] text-[#525252]">
                          {row.notes || '-'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Footer Ringkasan */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#D1D5DB] bg-[#F8FAFC] px-4 py-2 text-xs font-bold text-[#525252]">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                Batch: <b className="text-[#333333]">{summary.totalBatch}</b>
              </span>
              <span>
                Produk: <b className="text-[#333333]">{summary.totalProd}</b>
              </span>
              <span>
                Total:{' '}
                <b className="text-[#223F0B]">{summary.totalIb.toLocaleString('id-ID')} IB</b>
              </span>
            </div>
            <span className="text-[11px] font-semibold text-[#6B7280]">
              IB: Master Kode (Kol. L)
            </span>
          </div>
        </section>
      </div>

      {/* Modal Konfirmasi Duplikat SPV */}
      {duplicateConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border-2 border-[#F59E0B] bg-[#FDFDFD] p-5 shadow-2xl">
            <div className="mb-2 inline-flex rounded-full bg-[#FEF3C7] px-3 py-1 text-[11px] font-black text-[#92400E] uppercase">
              Duplikasi Batch
            </div>
            <h3 className="m-0 text-base font-black text-[#333333]">
              {duplicateConfirm.batchId} Sudah Pernah Dialokasi
            </h3>
            <div className="mt-2.5 max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-2.5">
              {duplicateConfirm.previousEntries.map((prev) => (
                <div key={prev.id} className="text-[11px] font-semibold text-[#78350F]">
                  <b>{formatDateDMY(prev.ready_date)}</b> ·{' '}
                  <b>{getRowEffectiveIb(prev).toLocaleString('id-ID')} IB</b> ·{' '}
                  {prev.submitted_by || 'SPV'} · <b>{prev.status}</b>
                </div>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDuplicateConfirm(null)}
                className="min-h-[42px] cursor-pointer rounded-xl bg-[#333333] text-xs font-black text-white uppercase hover:bg-black"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  executeInsertRow({
                    batchId: duplicateConfirm.batchId,
                    productCode: duplicateConfirm.productCode,
                    productName: duplicateConfirm.productName,
                    rackLocation: duplicateConfirm.rackLocation,
                    qtyIb: duplicateConfirm.qtyIb,
                    notes: duplicateConfirm.notes || 'Input ulang',
                  })
                }
                className="min-h-[42px] cursor-pointer rounded-xl border border-[#D97706] bg-[#FEF3C7] text-xs font-black text-[#92400E] uppercase hover:bg-[#FDE68A] disabled:opacity-40"
              >
                Tetap Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
