'use client';

import React, { useState, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import {
  DESTINATION_PRESETS,
  extractProductCode5,
  type MuatProductSpec,
  type PpicShipmentRequest,
  type WarehouseBatchLookup,
} from './types';

interface MuatReferencePanelProps {
  specs: MuatProductSpec[];
  ppicRequests: PpicShipmentRequest[];
  warehouseBatches: WarehouseBatchLookup[];
  canEdit: boolean;
  onRefresh: () => Promise<void>;
  onToast: (title: string, msg: string, type?: 'error' | 'info' | 'ok') => void;
}

export default function MuatReferencePanel({
  specs,
  ppicRequests,
  warehouseBatches,
  canEdit,
  onRefresh,
  onToast,
}: MuatReferencePanelProps) {
  const [subTab, setSubTab] = useState<'SO_SPECS' | 'PPIC_DEST' | 'ALL_BATCHES'>('SO_SPECS');
  const [busy, setBusy] = useState(false);

  // --- FORM 1: STOCK SO PPIC & SPEC KEMASAN PER PRODUK ---
  const [prodCode, setProdCode] = useState('');
  const [prodName, setProdName] = useState('');
  const [suhu, setSuhu] = useState('30 °C');
  const [ibPerOb, setIbPerOb] = useState(50);
  const [ibPerPallet, setIbPerPallet] = useState(1000);
  const [kubikasiPerOb, setKubikasiPerOb] = useState(0);
  const [soStockIb, setSoStockIb] = useState(0);
  const [soNumber, setSoNumber] = useState('');
  const [specSearch, setSpecSearch] = useState('');
  const [showSpecBulk, setShowSpecBulk] = useState(false);
  const [specBulkText, setSpecBulkText] = useState('');

  // --- FORM 2: LIST PERMINTAAN PER DESTINASI SESUAI PPIC (KODE PRODUK / BATCH) ---
  const [reqDest, setReqDest] = useState('JAKARTA');
  const [reqProdOrBatch, setReqProdOrBatch] = useState('');
  const [reqOb, setReqOb] = useState(60);
  const [reqEceran, setReqEceran] = useState(0);
  const [reqNotes, setReqNotes] = useState('');
  const [reqFilterDest, setReqFilterDest] = useState('ALL');
  const [reqSearch, setReqSearch] = useState('');
  const [showReqBulk, setShowReqBulk] = useState(false);
  const [reqBulkText, setReqBulkText] = useState('');

  // --- TAB 3: SEARCH LIST SEMUA BATCH GUDANG ---
  const [batchSearch, setBatchSearch] = useState('');

  const specMap = useMemo(() => {
    const m = new Map<string, MuatProductSpec>();
    specs.forEach((s) => m.set(s.product_code.toUpperCase(), s));
    return m;
  }, [specs]);

  const batchMap = useMemo(() => {
    const m = new Map<string, WarehouseBatchLookup>();
    warehouseBatches.forEach((b) => m.set(b.batch_id.toUpperCase(), b));
    return m;
  }, [warehouseBatches]);

  const filteredSpecs = useMemo(() => {
    const q = specSearch.trim().toUpperCase();
    if (!q) return specs;
    return specs.filter(
      (s) =>
        s.product_code.toUpperCase().includes(q) ||
        (s.product_name || '').toUpperCase().includes(q) ||
        (s.so_number || '').toUpperCase().includes(q)
    );
  }, [specs, specSearch]);

  const filteredReqs = useMemo(() => {
    const q = reqSearch.trim().toUpperCase();
    return ppicRequests.filter((r) => {
      if (reqFilterDest !== 'ALL' && r.destination.toUpperCase() !== reqFilterDest.toUpperCase()) {
        return false;
      }
      if (!q) return true;
      return (
        r.batch_id.toUpperCase().includes(q) ||
        r.product_code.toUpperCase().includes(q) ||
        r.destination.toUpperCase().includes(q)
      );
    });
  }, [ppicRequests, reqFilterDest, reqSearch]);

  const filteredBatches = useMemo(() => {
    const q = batchSearch.trim().toUpperCase();
    if (!q) return warehouseBatches;
    return warehouseBatches.filter(
      (b) =>
        b.batch_id.toUpperCase().includes(q) ||
        b.product_code.toUpperCase().includes(q) ||
        b.destination.toUpperCase().includes(q) ||
        b.rack_location.toUpperCase().includes(q)
    );
  }, [warehouseBatches, batchSearch]);

  const handleSaveSpec = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = prodCode.trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    try {
      const safeIbPerOb = Math.max(0, Number(ibPerOb) || 0);
      const safeIbPerPallet = Math.max(0, Math.round(Number(ibPerPallet) || 0));
      const safeKubikasi = Math.max(0, Number(kubikasiPerOb) || 0);
      const safeSoIb = Math.max(0, Math.round(Number(soStockIb) || 0));
      const derivedObPerPallet =
        safeIbPerOb > 0 && safeIbPerPallet > 0
          ? Math.max(1, Math.floor(safeIbPerPallet / safeIbPerOb))
          : 20;
      const derivedSoOb = safeIbPerOb > 0 ? Math.floor(safeSoIb / safeIbPerOb) : 0;

      const { error } = await supabase.from('muat_product_specs').upsert(
        {
          product_code: code,
          product_name: prodName.trim() || `Produk ${code}`,
          suhu_pengiriman: suhu,
          ib_per_ob: safeIbPerOb,
          ob_per_pallet: derivedObPerPallet,
          ib_per_pallet: safeIbPerPallet,
          kubikasi_per_ob: safeKubikasi,
          so_stock_ib: safeSoIb,
          so_stock_ob: derivedSoOb,
          so_number: soNumber.trim() || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'product_code' }
      );
      if (error) throw error;
      onToast(
        'Spec & SO Disimpan',
        `Kode ${code} (SO: ${safeSoIb.toLocaleString('id-ID')} IB) diperbarui.`,
        'ok'
      );
      setProdCode('');
      setProdName('');
      setSoNumber('');
      await onRefresh();
    } catch (err: any) {
      onToast('Gagal Simpan Spec', err?.message || 'Cek koneksi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkSpecs = async () => {
    const lines = specBulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const rows: any[] = [];
    for (const line of lines) {
      const parts = line.split(/[\t,;]+/).map((p) => p.trim());
      if (parts.length < 3) continue;
      const code = parts[0].toUpperCase();
      if (!code || code === 'KODE PRODUK') continue;
      // Format 4 kolom: Kode | IB/OB | IB/Palet(Col N) | Stock_SO_IB
      // Atau 7 kolom: Kode | Nama | Suhu | IB/OB | IB/Palet(Col N) | Stock_SO_IB | Kubikasi_OB(Col G)
      if (parts.length <= 4 && !Number.isNaN(Number(parts[1]))) {
        const ibOb = Math.max(0, Number(parts[1]) || 0);
        const ibPlt = Math.max(0, Math.round(Number(parts[2]) || 0));
        const soIb = Math.max(0, Math.round(Number(parts[3]) || 0));
        rows.push({
          product_code: code,
          product_name: `Produk ${code}`,
          suhu_pengiriman: '30 °C',
          ib_per_ob: ibOb,
          ib_per_pallet: ibPlt,
          ob_per_pallet: ibOb > 0 && ibPlt > 0 ? Math.max(1, Math.floor(ibPlt / ibOb)) : 20,
          so_stock_ib: soIb,
          so_stock_ob: ibOb > 0 ? Math.floor(soIb / ibOb) : 0,
          updated_at: new Date().toISOString(),
        });
      } else {
        const ibOb = Math.max(0, Number(parts[3]) || 0);
        const ibPlt = Math.max(0, Math.round(Number(parts[4]) || 0));
        const soIb = Math.max(0, Math.round(Number(parts[5]) || 0));
        const kub = Math.max(0, Number(parts[6]) || 0);
        rows.push({
          product_code: code,
          product_name: parts[1] || `Produk ${code}`,
          suhu_pengiriman: parts[2]?.includes('25') ? '25 °C' : '30 °C',
          ib_per_ob: ibOb,
          ib_per_pallet: ibPlt,
          ob_per_pallet: ibOb > 0 && ibPlt > 0 ? Math.max(1, Math.floor(ibPlt / ibOb)) : 20,
          so_stock_ib: soIb,
          so_stock_ob: ibOb > 0 ? Math.floor(soIb / ibOb) : 0,
          kubikasi_per_ob: kub,
          updated_at: new Date().toISOString(),
        });
      }
    }

    if (rows.length === 0) {
      onToast('Format Belum Cocok', 'Minimal 3 kolom dipisah Tab/Koma.', 'error');
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase
        .from('muat_product_specs')
        .upsert(rows, { onConflict: 'product_code' });
      if (error) throw error;
      onToast('Bulk SO PPIC Sukses', `${rows.length} produk berhasil disimpan.`, 'ok');
      setSpecBulkText('');
      setShowSpecBulk(false);
      await onRefresh();
    } catch (err: any) {
      onToast('Gagal Bulk SO', err?.message || 'Cek format data.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSpec = async (code: string) => {
    setBusy(true);
    try {
      const { error } = await supabase
        .from('muat_product_specs')
        .delete()
        .eq('product_code', code);
      if (error) throw error;
      await onRefresh();
    } catch (err: any) {
      onToast('Gagal Hapus', err?.message || 'Error.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawVal = reqProdOrBatch.trim().toUpperCase();
    const d = reqDest.trim().toUpperCase();
    if (!rawVal || !d) return;

    // Jika 5 karakter (misal TVTC5), simpan sebagai permintaan per Kode Produk (batch_id = '')
    // Jika lebih panjang (misal HTVTC526001), simpan spesifik batch sekaligus ekstraksi kode 5 huruf
    const isSpecificBatch = rawVal.length > 6;
    const code5 = isSpecificBatch ? extractProductCode5(rawVal) : rawVal;
    const batchVal = isSpecificBatch ? rawVal : '';
    const sp = specMap.get(code5);

    setBusy(true);
    try {
      const existing = ppicRequests.find(
        (r) =>
          r.destination.toUpperCase() === d &&
          r.product_code.toUpperCase() === code5 &&
          String(r.batch_id || '').trim().toUpperCase() === batchVal
      );

      if (existing) {
        const { error: updErr } = await supabase
          .from('ppic_shipment_requests')
          .update({
            requested_ob: Math.max(0, Number(reqOb) || 0),
            eceran: Math.max(0, Number(reqEceran) || 0),
            ib_per_ob: sp?.ib_per_ob || 0,
            ob_per_pallet: sp?.ob_per_pallet || 0,
            notes: reqNotes.trim() || null,
            is_active: true,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existing.id);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await supabase
          .from('ppic_shipment_requests')
          .insert({
            destination: d,
            product_code: code5,
            batch_id: batchVal,
            requested_ob: Math.max(0, Number(reqOb) || 0),
            ib_per_ob: sp?.ib_per_ob || 0,
            eceran: Math.max(0, Number(reqEceran) || 0),
            ob_per_pallet: sp?.ob_per_pallet || 0,
            suhu_pengiriman: sp?.suhu_pengiriman || '30 °C',
            notes: reqNotes.trim() || null,
            is_active: true,
          });
        if (insErr) throw insErr;
      }

      onToast(
        'Permintaan PPIC Disimpan',
        `${batchVal || code5} untuk ${d} (${reqOb} OB).`,
        'ok'
      );
      setReqProdOrBatch('');
      setReqNotes('');
      await onRefresh();
    } catch (err: any) {
      onToast('Gagal Simpan Permintaan', err?.message || 'Error.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkRequests = async () => {
    const lines = reqBulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    setBusy(true);
    try {
      let savedCount = 0;
      for (const line of lines) {
        const parts = line.split(/[\t,;]+/).map((p) => p.trim());
        if (parts.length < 3) continue;
        const dest = parts[0].toUpperCase();
        const rawCodeOrBatch = parts[1].toUpperCase();
        if (!dest || !rawCodeOrBatch || rawCodeOrBatch === 'KODE' || rawCodeOrBatch === 'NO.BATCH') {
          continue;
        }
        const isSpecificBatch = rawCodeOrBatch.length > 6;
        const code5 = isSpecificBatch ? extractProductCode5(rawCodeOrBatch) : rawCodeOrBatch;
        const batchVal = isSpecificBatch ? rawCodeOrBatch : '';

        const ob = Math.max(0, Number(parts[2]) || 0);
        const eceran = Math.max(0, Number(parts[3]) || 0);
        const ibOb = Math.max(0, Number(parts[4]) || 0);
        const obPlt = Math.max(0, Number(parts[5]) || 0);
        const sp = specMap.get(code5);

        const existing = ppicRequests.find(
          (r) =>
            r.destination.toUpperCase() === dest &&
            r.product_code.toUpperCase() === code5 &&
            String(r.batch_id || '').trim().toUpperCase() === batchVal
        );
        if (existing) {
          await supabase
            .from('ppic_shipment_requests')
            .update({
              requested_ob: ob,
              eceran,
              ib_per_ob: ibOb || sp?.ib_per_ob || 0,
              ob_per_pallet: obPlt || sp?.ob_per_pallet || 0,
              is_active: true,
              updated_at: new Date().toISOString(),
            })
            .eq('id', existing.id);
        } else {
          await supabase.from('ppic_shipment_requests').insert({
            destination: dest,
            product_code: code5,
            batch_id: batchVal,
            requested_ob: ob,
            eceran,
            ib_per_ob: ibOb || sp?.ib_per_ob || 0,
            ob_per_pallet: obPlt || sp?.ob_per_pallet || 0,
            suhu_pengiriman: sp?.suhu_pengiriman || '30 °C',
            is_active: true,
          });
        }
        savedCount += 1;
      }

      if (savedCount === 0) {
        onToast(
          'Format Belum Cocok',
          'Format: Destinasi [Tab] Kode_Produk_atau_Batch [Tab] Minta_OB [Tab] Eceran',
          'error'
        );
      } else {
        onToast('Bulk Permintaan PPIC Sukses', `${savedCount} baris disimpan.`, 'ok');
        setReqBulkText('');
        setShowReqBulk(false);
        await onRefresh();
      }
    } catch (err: any) {
      onToast('Gagal Bulk Permintaan', err?.message || 'Error.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRequest = async (id: string) => {
    setBusy(true);
    try {
      const { error } = await supabase
        .from('ppic_shipment_requests')
        .delete()
        .eq('id', id);
      if (error) throw error;
      await onRefresh();
    } catch (err: any) {
      onToast('Gagal Hapus Permintaan', err?.message || 'Error.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const allDestinations = useMemo(() => {
    const set = new Set<string>(DESTINATION_PRESETS);
    ppicRequests.forEach((r) => set.add(r.destination));
    return Array.from(set);
  }, [ppicRequests]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-3 sm:p-5">
      {/* Sub-tab Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#D1D5DB] pb-2.5">
        <button
          type="button"
          onClick={() => setSubTab('SO_SPECS')}
          className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-black uppercase transition ${
            subTab === 'SO_SPECS'
              ? 'border-[#6E9E31] bg-[#EDF5E3] text-[#223F0B]'
              : 'border-[#D1D5DB] bg-[#FDFDFD] text-[#333333] hover:bg-[#F3F4F6]'
          }`}
        >
          Stock SO PPIC & Kemasan ({specs.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('PPIC_DEST')}
          className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-black uppercase transition ${
            subTab === 'PPIC_DEST'
              ? 'border-[#6E9E31] bg-[#EDF5E3] text-[#223F0B]'
              : 'border-[#D1D5DB] bg-[#FDFDFD] text-[#333333] hover:bg-[#F3F4F6]'
          }`}
        >
          List Batch per Destinasi PPIC ({ppicRequests.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('ALL_BATCHES')}
          className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-black uppercase transition ${
            subTab === 'ALL_BATCHES'
              ? 'border-[#6E9E31] bg-[#EDF5E3] text-[#223F0B]'
              : 'border-[#D1D5DB] bg-[#FDFDFD] text-[#333333] hover:bg-[#F3F4F6]'
          }`}
        >
          List Semua Batch Gudang ({warehouseBatches.length})
        </button>
      </div>

      {/* PANEL 1: STOCK SO PPIC & SPEC KEMASAN PER PRODUK */}
      {subTab === 'SO_SPECS' && (
        <div className="flex flex-col gap-4">
          {canEdit && (
            <div className="rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0 text-sm font-black text-[#333333] uppercase">
                  Input / Update Stock SO PPIC & Standar OB/Pallet
                </h2>
                <button
                  type="button"
                  onClick={() => setShowSpecBulk((v) => !v)}
                  className="min-h-[36px] rounded-lg border border-[#333333] bg-[#FDFDFD] px-3 text-xs font-bold text-[#333333] hover:bg-[#F3F4F6]"
                >
                  {showSpecBulk ? 'Tutup Bulk Paste' : 'Bulk Paste Excel'}
                </button>
              </div>

              {showSpecBulk ? (
                <div className="flex flex-col gap-2">
                  <p className="m-0 text-xs text-[#525252]">
                    Format 4 kolom: <code>Kode [Tab] IB/OB [Tab] IB/Palet(Col N) [Tab] Stock_SO_IB</code> atau 7 kolom: <code>Kode [Tab] Nama [Tab] Suhu [Tab] IB/OB [Tab] IB/Palet [Tab] Stock_SO_IB [Tab] Kubikasi_OB</code>.
                  </p>
                  <textarea
                    rows={5}
                    value={specBulkText}
                    onChange={(e) => setSpecBulkText(e.target.value)}
                    placeholder={'TVTC5\tProduk Vitamin C\t30\t50\t1000\t12000\t0.045\nTPARC\tProduk Paracetamol\t30\t40\t800\t9000\t0.052'}
                    className="w-full rounded-xl border border-[#D1D5DB] bg-[#FDFDFD] p-3 font-mono text-xs text-[#333333] focus:border-[#333333] focus:outline-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy || !specBulkText.trim()}
                      onClick={handleBulkSpecs}
                      className="min-h-[40px] rounded-xl bg-[#333333] px-4 text-xs font-black text-[#FDFDFD] uppercase hover:bg-black disabled:opacity-40"
                    >
                      {busy ? 'Menyimpan...' : 'Simpan Bulk SO'}
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSaveSpec}
                  className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-9"
                >
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#333333]">
                      Kode (5 Huruf)
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={10}
                      value={prodCode}
                      onChange={(e) => setProdCode(e.target.value.toUpperCase())}
                      placeholder="TVTC5"
                      className="h-10 w-full rounded-lg border border-[#D1D5DB] px-2.5 text-xs font-bold uppercase focus:border-[#333333] focus:outline-none"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-[#333333]">
                      Nama Produk
                    </label>
                    <input
                      type="text"
                      value={prodName}
                      onChange={(e) => setProdName(e.target.value)}
                      placeholder="Opsional"
                      className="h-10 w-full rounded-lg border border-[#D1D5DB] px-2.5 text-xs font-semibold focus:border-[#333333] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#333333]">
                      Suhu
                    </label>
                    <select
                      value={suhu}
                      onChange={(e) => setSuhu(e.target.value)}
                      className="h-10 w-full rounded-lg border border-[#D1D5DB] px-2 text-xs font-bold focus:border-[#333333] focus:outline-none"
                    >
                      <option value="30 °C">30 °C</option>
                      <option value="25 °C">25 °C</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#333333]">
                      IB / OB
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={ibPerOb}
                      onChange={(e) => setIbPerOb(Number(e.target.value))}
                      className="h-10 w-full rounded-lg border border-[#D1D5DB] px-2 text-center text-xs font-bold focus:border-[#333333] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#333333]">
                      IB / Palet (N)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={ibPerPallet}
                      onChange={(e) => setIbPerPallet(Number(e.target.value))}
                      className="h-10 w-full rounded-lg border border-[#D1D5DB] px-2 text-center text-xs font-bold focus:border-[#333333] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#333333]">
                      Kubikasi/OB (G)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.0001"
                      value={kubikasiPerOb}
                      onChange={(e) => setKubikasiPerOb(Number(e.target.value))}
                      className="h-10 w-full rounded-lg border border-[#D1D5DB] px-2 text-center text-xs font-bold focus:border-[#333333] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#333333]">
                      Stock SO (IB)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={soStockIb}
                      onChange={(e) => setSoStockIb(Number(e.target.value))}
                      className="h-10 w-full rounded-lg border border-[#D1D5DB] px-2 text-center text-xs font-bold focus:border-[#333333] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={busy || !prodCode.trim()}
                      className="h-10 w-full rounded-lg bg-[#333333] text-xs font-black text-[#FDFDFD] uppercase hover:bg-black disabled:opacity-40"
                    >
                      Simpan
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Table Stock SO PPIC */}
          <div className="rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 shadow-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 text-xs font-black text-[#333333] uppercase">
                Daftar Stock SO PPIC per Produk
              </h3>
              <input
                type="text"
                value={specSearch}
                onChange={(e) => setSpecSearch(e.target.value)}
                placeholder="Cari kode / nama produk..."
                className="h-9 w-56 rounded-lg border border-[#D1D5DB] px-3 text-xs font-bold focus:border-[#333333] focus:outline-none"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#D1D5DB] bg-[#F4F6F8] text-[11px] font-black text-[#333333] uppercase">
                    <th className="px-3 py-2">Kode</th>
                    <th className="px-3 py-2">Nama Produk</th>
                    <th className="px-3 py-2 text-center">Suhu</th>
                    <th className="px-3 py-2 text-center">IB/OB</th>
                    <th className="px-3 py-2 text-center">IB/Palet (N)</th>
                    <th className="px-3 py-2 text-center">Kubikasi/OB (G)</th>
                    <th className="px-3 py-2 text-center">Stock SO (IB)</th>
                    <th className="px-3 py-2 text-center">Status SO</th>
                    {canEdit && <th className="px-3 py-2 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredSpecs.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-6 text-center text-xs text-[#6B7280]">
                        Belum ada data Stock SO PPIC.
                      </td>
                    </tr>
                  ) : (
                    filteredSpecs.map((s) => {
                      const effSoIb =
                        Number(s.so_stock_ib || 0) > 0
                          ? Number(s.so_stock_ib)
                          : Number(s.so_stock_ob || 0) * Math.max(1, Number(s.ib_per_ob || 0));
                      return (
                      <tr key={s.product_code} className="border-b border-[#E5E7EB] hover:bg-[#F9FAFB]">
                        <td className="px-3 py-2 font-black text-[#1F2937]">{s.product_code}</td>
                        <td className="px-3 py-2 font-medium text-[#333333]">{s.product_name || '-'}</td>
                        <td className="px-3 py-2 text-center font-bold">{s.suhu_pengiriman}</td>
                        <td className="px-3 py-2 text-center font-bold">{s.ib_per_ob}</td>
                        <td className="px-3 py-2 text-center font-bold tabular-nums">
                          {Number(s.ib_per_pallet || 0) > 0
                            ? Number(s.ib_per_pallet).toLocaleString('id-ID')
                            : `${s.ob_per_pallet} OB`}
                        </td>
                        <td className="px-3 py-2 text-center font-mono text-[11px] font-bold text-[#333333]">
                          {Number(s.kubikasi_per_ob || 0) > 0
                            ? Number(s.kubikasi_per_ob).toFixed(4)
                            : '-'}
                        </td>
                        <td className="px-3 py-2 text-center font-black text-[#1F2937] tabular-nums">
                          {effSoIb.toLocaleString('id-ID')} IB
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-black uppercase ${
                              effSoIb > 0
                                ? 'bg-[#EDF5E3] text-[#223F0B]'
                                : 'bg-[#FCF0E8] text-[#7C2D12]'
                            }`}
                          >
                            {effSoIb > 0 ? 'SO ADA' : 'SO KOSONG'}
                          </span>
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setProdCode(s.product_code);
                                  setProdName(s.product_name || '');
                                  setSuhu(s.suhu_pengiriman || '30 °C');
                                  setIbPerOb(s.ib_per_ob);
                                  setIbPerPallet(
                                    Number(s.ib_per_pallet || 0) ||
                                      s.ob_per_pallet * Math.max(1, s.ib_per_ob)
                                  );
                                  setKubikasiPerOb(Number(s.kubikasi_per_ob || 0));
                                  setSoStockIb(effSoIb);
                                  setSoNumber(s.so_number || '');
                                  setShowSpecBulk(false);
                                }}
                                className="rounded border border-[#D1D5DB] px-2 py-1 text-[11px] font-bold text-[#333333] hover:bg-[#F3F4F6]"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSpec(s.product_code)}
                                className="rounded border border-red-200 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-50"
                              >
                                Hapus
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PANEL 2: LIST PERMINTAAN BATCH PER DESTINASI PPIC */}
      {subTab === 'PPIC_DEST' && (
        <div className="flex flex-col gap-4">
          {canEdit && (
            <div className="rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0 text-sm font-black text-[#333333] uppercase">
                  Tambah Permintaan Batch per Destinasi (PPIC)
                </h2>
                <button
                  type="button"
                  onClick={() => setShowReqBulk((v) => !v)}
                  className="min-h-[36px] rounded-lg border border-[#333333] bg-[#FDFDFD] px-3 text-xs font-bold text-[#333333] hover:bg-[#F3F4F6]"
                >
                  {showReqBulk ? 'Tutup Bulk Paste' : 'Bulk Paste Excel PPIC'}
                </button>
              </div>

              {showReqBulk ? (
                <div className="flex flex-col gap-2">
                  <p className="m-0 text-xs text-[#5c6a53]">
                    Format: <code>Destinasi [Tab] Kode_Produk_atau_Batch [Tab] Minta_OB [Tab] Eceran(opsional)</code>
                  </p>
                  <textarea
                    rows={5}
                    value={reqBulkText}
                    onChange={(e) => setReqBulkText(e.target.value)}
                    placeholder={'JAKARTA\tTVTC5\t120\t10\nSURABAYA\tHTCEFX26001\t80\t20'}
                    className="w-full rounded-xl border border-[#e1e4d9] bg-white p-3 font-mono text-xs text-[#1c2418] focus:border-[#4a7c3a] focus:outline-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy || !reqBulkText.trim()}
                      onClick={handleBulkRequests}
                      className="min-h-[40px] rounded-xl bg-[#1e3317] px-4 text-xs font-extrabold text-white uppercase hover:bg-[#2f5225] disabled:opacity-40"
                    >
                      {busy ? 'Menyimpan...' : 'Simpan Bulk Permintaan'}
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSaveRequest}
                  className="grid grid-cols-2 gap-2.5 sm:grid-cols-6"
                >
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#1e3317]">
                      Destinasi
                    </label>
                    <select
                      value={reqDest}
                      onChange={(e) => setReqDest(e.target.value)}
                      className="h-10 w-full rounded-lg border border-[#e1e4d9] bg-white px-2.5 text-xs font-bold text-[#1c2418] focus:border-[#4a7c3a] focus:outline-none"
                    >
                      {DESTINATION_PRESETS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-[#1e3317]">
                      Kode Produk (5 Huruf) atau No. Batch
                    </label>
                    <input
                      type="text"
                      required
                      value={reqProdOrBatch}
                      onChange={(e) => setReqProdOrBatch(e.target.value.toUpperCase())}
                      placeholder="TVTC5 atau HTVTC526001"
                      className="h-10 w-full rounded-lg border border-[#e1e4d9] bg-white px-2.5 text-xs font-bold uppercase focus:border-[#4a7c3a] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#1e3317]">
                      Minta OB
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={reqOb}
                      onChange={(e) => setReqOb(Number(e.target.value))}
                      className="h-10 w-full rounded-lg border border-[#e1e4d9] bg-white px-2 text-center text-xs font-bold focus:border-[#4a7c3a] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#1e3317]">
                      Eceran (IB)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={reqEceran}
                      onChange={(e) => setReqEceran(Number(e.target.value))}
                      className="h-10 w-full rounded-lg border border-[#e1e4d9] bg-white px-2 text-center text-xs font-bold focus:border-[#4a7c3a] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={busy || !reqProdOrBatch.trim() || !reqDest.trim()}
                      className="h-10 w-full rounded-lg bg-[#1e3317] text-xs font-extrabold text-white uppercase hover:bg-[#2f5225] disabled:opacity-40"
                    >
                      Tambah
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Table Permintaan per Destinasi */}
          <div className="rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 shadow-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setReqFilterDest('ALL')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                    reqFilterDest === 'ALL'
                      ? 'bg-[#333333] text-[#FDFDFD]'
                      : 'bg-[#F3F4F6] text-[#333333] hover:bg-[#E5E7EB]'
                  }`}
                >
                  Semua
                </button>
                {allDestinations.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setReqFilterDest(d)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                      reqFilterDest === d
                        ? 'bg-[#DCECC7] text-[#223F0B]'
                        : 'bg-[#F3F4F6] text-[#333333] hover:bg-[#E5E7EB]'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={reqSearch}
                onChange={(e) => setReqSearch(e.target.value)}
                placeholder="Cari batch..."
                className="h-9 w-48 rounded-lg border border-[#D1D5DB] px-3 text-xs font-bold focus:border-[#333333] focus:outline-none"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#D1D5DB] bg-[#F4F6F8] text-[11px] font-black text-[#333333] uppercase">
                    <th className="px-3 py-2">Destinasi</th>
                    <th className="px-3 py-2">Kode</th>
                    <th className="px-3 py-2">No. Batch</th>
                    <th className="px-3 py-2 text-center">Minta OB</th>
                    <th className="px-3 py-2 text-center">Eceran</th>
                    <th className="px-3 py-2 text-center">Status QC</th>
                    <th className="px-3 py-2 text-center">SO PPIC</th>
                    <th className="px-3 py-2">Lokasi Gudang</th>
                    {canEdit && <th className="px-3 py-2 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredReqs.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-6 text-center text-xs text-[#6B7280]">
                        Belum ada daftar permintaan PPIC untuk filter ini.
                      </td>
                    </tr>
                  ) : (
                    filteredReqs.map((r) => {
                      const wb = batchMap.get(r.batch_id.toUpperCase());
                      const sp = specMap.get(r.product_code.toUpperCase());
                      const isRel = (wb?.qc_status || '').toLowerCase() !== 'quarantine';
                      return (
                        <tr key={r.id} className="border-b border-[#E5E7EB] hover:bg-[#F9FAFB]">
                          <td className="px-3 py-2 font-black text-[#333333]">{r.destination}</td>
                          <td className="px-3 py-2 font-bold">{r.product_code}</td>
                          <td className="px-3 py-2 font-black text-[#1e3317]">
                            {r.batch_id || 'Semua Batch Rilis'}
                          </td>
                          <td className="px-3 py-2 text-center font-black">{r.requested_ob} OB</td>
                          <td className="px-3 py-2 text-center font-bold">{r.eceran}</td>
                          <td className="px-3 py-2 text-center">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                                !wb
                                  ? 'bg-[#F3F4F6] text-[#6B7280]'
                                  : isRel
                                  ? 'bg-[#EDF5E3] text-[#223F0B]'
                                  : 'bg-[#FCF0E8] text-[#7C2D12]'
                              }`}
                            >
                              {wb ? wb.qc_status : 'Belum di Rak'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                                (sp?.so_stock_ob || 0) > 0
                                  ? 'bg-[#EDF5E3] text-[#223F0B]'
                                  : 'bg-[#FCF0E8] text-[#7C2D12]'
                              }`}
                            >
                              {sp ? `${sp.so_stock_ob} OB` : 'Belum Set'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-xs font-semibold text-[#525252]">
                            {wb ? wb.rack_location : '-'}
                          </td>
                          {canEdit && (
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteRequest(r.id)}
                                className="rounded border border-red-200 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-50"
                              >
                                Hapus
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PANEL 3: LIST SEMUA BATCH GUDANG LIVE */}
      {subTab === 'ALL_BATCHES' && (
        <div className="rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-xs font-black text-[#333333] uppercase">
              Seluruh Batch Aktif di Gudang & Referensi Rilis
            </h3>
            <input
              type="text"
              value={batchSearch}
              onChange={(e) => setBatchSearch(e.target.value)}
              placeholder="Cari batch, kode, destinasi, rak..."
              className="h-9 w-64 rounded-lg border border-[#D1D5DB] px-3 text-xs font-bold focus:border-[#333333] focus:outline-none"
            />
          </div>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[#F4F6F8]">
                <tr className="border-b border-[#D1D5DB] text-[11px] font-black text-[#333333] uppercase">
                  <th className="px-3 py-2">Kode</th>
                  <th className="px-3 py-2">No. Batch</th>
                  <th className="px-3 py-2 text-center">Status QC</th>
                  <th className="px-3 py-2 text-center">Destinasi</th>
                  <th className="px-3 py-2">Lokasi Rak</th>
                  <th className="px-3 py-2 text-center">Stock SO PPIC</th>
                </tr>
              </thead>
              <tbody>
                {filteredBatches.slice(0, 150).map((b) => {
                  const sp = specMap.get(b.product_code.toUpperCase());
                  const isRel = b.qc_status.toLowerCase() !== 'quarantine';
                  return (
                    <tr key={b.batch_id} className="border-b border-[#E5E7EB] hover:bg-[#F9FAFB]">
                      <td className="px-3 py-2 font-bold">{b.product_code}</td>
                      <td className="px-3 py-2 font-black text-[#1F2937]">{b.batch_id}</td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                            isRel
                              ? 'bg-[#EDF5E3] text-[#223F0B]'
                              : 'bg-[#FCF0E8] text-[#7C2D12]'
                          }`}
                        >
                          {b.qc_status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center font-bold">{b.destination}</td>
                      <td className="px-3 py-2 font-semibold text-[#525252]">{b.rack_location}</td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                            (sp?.so_stock_ob || 0) > 0
                              ? 'bg-[#EDF5E3] text-[#223F0B]'
                              : 'bg-[#F3F4F6] text-[#6B7280]'
                          }`}
                        >
                          {sp ? `${sp.so_stock_ob} OB` : 'Belum Set'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
