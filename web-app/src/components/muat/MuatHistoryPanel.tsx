'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import {
  exportMuatSessionToXlsx,
  formatClock,
  formatShortDate,
  type LoadingCheckLogRecord,
  type LoadingSessionItemRecord,
  type LoadingSessionRecord,
} from './types';

interface MuatHistoryPanelProps {
  sessions: LoadingSessionRecord[];
  userRole: string;
  initialSelectedSessionId?: string | null;
  onRefresh: () => Promise<void>;
  onToast: (title: string, msg: string, type?: 'error' | 'info' | 'ok') => void;
}

function formatDuration(startIso?: string | null, endIso?: string | null): string {
  if (!startIso || !endIso) return '-';
  const diffSec = Math.max(
    0,
    Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 1000)
  );
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}j ${remMins}m`;
  }
  return mins > 0 ? `${mins}m ${secs}d` : `${secs} detik`;
}

export default function MuatHistoryPanel({
  sessions,
  userRole,
  initialSelectedSessionId,
  onRefresh,
  onToast,
}: MuatHistoryPanelProps) {
  const [search, setSearch] = useState('');
  const [selectedSession, setSelectedSession] = useState<LoadingSessionRecord | null>(
    null
  );
  const [items, setItems] = useState<LoadingSessionItemRecord[]>([]);
  const [logs, setLogs] = useState<LoadingCheckLogRecord[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const loadSessionDetail = async (sess: LoadingSessionRecord) => {
    setSelectedSession(sess);
    setLoadingDetail(true);
    try {
      const [{ data: itData, error: itErr }, { data: lgData, error: lgErr }] =
        await Promise.all([
          supabase
            .from('loading_session_items')
            .select('*')
            .eq('session_id', sess.id)
            .order('row_order', { ascending: true }),
          supabase
            .from('loading_check_logs')
            .select('*')
            .eq('session_id', sess.id)
            .order('load_sequence', { ascending: true }),
        ]);

      if (itErr) throw itErr;
      if (lgErr) throw lgErr;
      setItems((itData || []) as LoadingSessionItemRecord[]);
      setLogs((lgData || []) as LoadingCheckLogRecord[]);
    } catch (err: any) {
      onToast('Gagal Memuat Detail Log', err?.message || 'Error.', 'error');
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    if (initialSelectedSessionId) {
      const match = sessions.find((s) => s.id === initialSelectedSessionId);
      if (match) {
        loadSessionDetail(match);
      }
    }
  }, [initialSelectedSessionId, sessions]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toUpperCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.doc_code.toUpperCase().includes(q) ||
        s.destination.toUpperCase().includes(q) ||
        (s.no_kendaraan || '').toUpperCase().includes(q) ||
        (s.no_surat_jalan || '').toUpperCase().includes(q) ||
        (s.operator_logistik || '').toUpperCase().includes(q) ||
        (s.loading_date || '').includes(q)
    );
  }, [sessions, search]);

  const handleDeleteSession = async (sess: LoadingSessionRecord) => {
    if (userRole !== 'admin') return;
    try {
      const { error } = await supabase
        .from('loading_sessions')
        .delete()
        .eq('id', sess.id);
      if (error) throw error;
      if (selectedSession?.id === sess.id) {
        setSelectedSession(null);
        setItems([]);
        setLogs([]);
      }
      onToast('Log Dihapus', `Dokumen ${sess.doc_code} dihapus.`, 'info');
      await onRefresh();
    } catch (err: any) {
      onToast('Gagal Hapus Log', err?.message || 'Error.', 'error');
    }
  };

  const maxPalletCols = useMemo(() => {
    const maxLen = Math.max(
      1,
      ...items.map((it) => (Array.isArray(it.pallets_data) ? it.pallets_data.length : 0))
    );
    return Math.max(6, maxLen);
  }, [items]);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-3 sm:p-5">
      {/* Detail View jika ada sesi dipilih */}
      {selectedSession ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 shadow-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedSession(null);
                  setItems([]);
                  setLogs([]);
                }}
                className="min-h-[38px] rounded-xl border border-[#D1D5DB] bg-[#FDFDFD] px-3 text-xs font-black text-[#333333] hover:bg-[#F3F4F6]"
              >
                Kembali ke Daftar
              </button>
              <div>
                <h2 className="m-0 text-sm font-black text-[#333333] uppercase">
                  {selectedSession.doc_code} ({selectedSession.destination})
                </h2>
                <p className="m-0 text-xs font-medium text-[#525252]">
                  {formatShortDate(selectedSession.loading_date)} | Jam:{' '}
                  <b>{formatClock(selectedSession.start_time)}</b> s/d{' '}
                  <b>{formatClock(selectedSession.end_time)}</b> (
                  {formatDuration(selectedSession.start_time, selectedSession.end_time)})
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loadingDetail}
                onClick={() => exportMuatSessionToXlsx(selectedSession, items, logs)}
                className="min-h-[38px] rounded-xl bg-[#1e3317] px-3.5 text-xs font-extrabold text-white uppercase hover:bg-[#2f5225] disabled:opacity-40"
              >
                Export Excel (.xlsx)
              </button>
              {userRole === 'admin' && (
                <button
                  type="button"
                  onClick={() => handleDeleteSession(selectedSession)}
                  className="min-h-[38px] rounded-xl border border-red-200 px-3 text-xs font-bold text-red-700 hover:bg-red-50"
                >
                  Hapus Log
                </button>
              )}
            </div>
          </div>

          {/* Info Metadata Dokumen */}
          <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 text-xs sm:grid-cols-4 lg:grid-cols-6">
            <div>
              <div className="text-[10px] font-bold text-[#6B7280] uppercase">
                No. Kendaraan &amp; Armada
              </div>
              <div className="font-black text-[#333333]">
                {selectedSession.no_kendaraan || '-'} ({selectedSession.vehicle_type || 'CDD'})
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-[#6B7280] uppercase">
                Tanggal KIR
              </div>
              <div className="font-black text-[#333333]">
                {selectedSession.kir_date ? formatShortDate(selectedSession.kir_date) : '-'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-[#6B7280] uppercase">
                No. Muat / Segel
              </div>
              <div className="font-black text-[#333333]">
                {selectedSession.no_muat_segel || '-'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-[#6B7280] uppercase">
                Operator Muat
              </div>
              <div className="font-black text-[#223F0B]">
                {selectedSession.operator_logistik}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-[#6B7280] uppercase">
                Admin / SPV
              </div>
              <div className="font-bold text-[#333333]">
                {selectedSession.admin_logistik || '-'} /{' '}
                {selectedSession.spv_logistik || '-'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-[#6B7280] uppercase">
                Ringkasan Muat
              </div>
              <div className="font-black text-[#333333]">
                {selectedSession.total_ob_loaded}/{selectedSession.total_ob_planned} OB (
                {selectedSession.total_pallets_loaded} plt)
              </div>
            </div>
          </div>

          {loadingDetail ? (
            <div className="rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] py-10 text-center text-xs font-bold text-[#525252]">
              Memuat detail tabel dan timeline urutan muat...
            </div>
          ) : (
            <>
              {/* Rekap Tabel Bukti Pengiriman Produk */}
              <div className="rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 shadow-xs">
                <h3 className="mt-0 mb-3 text-xs font-black text-[#333333] uppercase">
                  Tabel Bukti Pengiriman Produk ({items.length} Batch)
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#1e3317] text-[10px] font-bold text-white uppercase">
                        <th className="border border-white/10 px-2 py-2">No</th>
                        <th className="border border-white/10 px-2 py-2">Kode</th>
                        <th className="border border-white/10 px-2 py-2">No. Batch</th>
                        <th className="border border-white/10 px-2 py-2">Suhu</th>
                        <th className="border border-white/10 px-2 py-2">OB/Batch</th>
                        <th className="border border-white/10 px-2 py-2">IB/OB</th>
                        <th className="border border-white/10 px-2 py-2">Eceran</th>
                        <th className="border border-white/10 px-2 py-2">Jml IB</th>
                        {Array.from({ length: maxPalletCols }, (_, i) => (
                          <th
                            key={i}
                            className="border border-white/10 px-1.5 py-2 text-center"
                          >
                            {i + 1}
                          </th>
                        ))}
                        <th className="border border-white/10 px-2 py-2">Sisa</th>
                        <th className="border border-white/10 px-2 py-2">Lokasi / QC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it) => {
                        const pList = Array.isArray(it.pallets_data) ? it.pallets_data : [];
                        return (
                          <tr key={it.id} className="border-b border-[#E5E7EB]">
                            <td className="border border-[#E5E7EB] px-2 py-1.5 text-center font-bold">
                              {it.row_order}
                            </td>
                            <td className="border border-[#E5E7EB] px-2 py-1.5 font-bold">
                              {it.product_code}
                            </td>
                            <td className="border border-[#E5E7EB] px-2 py-1.5 font-black text-[#1F2937]">
                              {it.batch_id}
                            </td>
                            <td className="border border-[#E5E7EB] px-2 py-1.5 text-center">
                              {it.suhu_pengiriman}
                            </td>
                            <td className="border border-[#E5E7EB] px-2 py-1.5 text-center font-bold">
                              {it.ob_per_batch}
                            </td>
                            <td className="border border-[#E5E7EB] px-2 py-1.5 text-center">
                              {it.ib_per_ob}
                            </td>
                            <td
                              className={`border border-[#E5E7EB] px-2 py-1.5 text-center font-black ${
                                it.eceran_checked
                                  ? 'bg-[#EDF5E3] text-[#223F0B]'
                                  : 'text-[#6B7280]'
                              }`}
                            >
                              {it.eceran_checked
                                ? `${it.eceran_loaded} (OK #${it.eceran_load_seq || '-'})`
                                : it.eceran_planned}
                            </td>
                            <td className="border border-[#E5E7EB] px-2 py-1.5 text-center font-bold">
                              {it.jumlah_ib_loaded.toLocaleString('id-ID')}
                            </td>
                            {Array.from({ length: maxPalletCols }, (_, idx) => {
                              const slot = pList.find((p) => p.palletNo === idx + 1);
                              if (!slot) {
                                return (
                                  <td
                                    key={idx}
                                    className="border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-1.5 text-center text-[#CBD5E1]"
                                  >
                                    -
                                  </td>
                                );
                              }
                              return (
                                <td
                                  key={idx}
                                  className={`border border-[#E5E7EB] px-1.5 py-1.5 text-center font-black ${
                                    !slot.checked
                                      ? 'bg-[#FDFDFD] text-[#9CA3AF]'
                                      : slot.isPartial
                                      ? 'bg-[#FEF3C7] text-[#92400E]'
                                      : 'bg-[#DCECC7] text-[#223F0B]'
                                  }`}
                                >
                                  <div>
                                    {slot.checked
                                      ? slot.isPartial
                                        ? `${slot.loadedOb}/${slot.plannedOb}`
                                        : slot.loadedOb
                                      : slot.plannedOb}
                                  </div>
                                  {slot.checked && (
                                    <div className="text-[9px] font-bold opacity-80">
                                      #{slot.loadSequence || '-'}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                            <td className="border border-[#E5E7EB] px-2 py-1.5 text-center font-black text-[#B84B18]">
                              {it.sisa_belum_shipping}
                            </td>
                            <td className="border border-[#E5E7EB] px-2 py-1.5 text-[11px]">
                              <div className="font-semibold text-[#525252]">
                                {it.rack_location || '-'}
                              </div>
                              <div className="font-bold text-[#333333]">
                                {it.qc_status || '-'}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Timeline Granular Urutan Muat */}
              <div className="rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 shadow-xs">
                <h3 className="mt-0 mb-3 text-xs font-black text-[#333333] uppercase">
                  Log Urutan Muat Detail ({logs.length} Aktivitas Ceklis)
                </h3>
                {logs.length === 0 ? (
                  <p className="m-0 text-xs text-[#6B7280]">
                    Tidak ada log urutan palet tercatat pada dokumen ini.
                  </p>
                ) : (
                  <div className="max-h-72 overflow-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-[#1e3317] text-white">
                        <tr className="text-[11px] font-bold uppercase">
                          <th className="px-3 py-2 text-center">Urutan</th>
                          <th className="px-3 py-2">Jam Muat</th>
                          <th className="px-3 py-2">No. Batch</th>
                          <th className="px-3 py-2">Item</th>
                          <th className="px-3 py-2 text-center">Rencana</th>
                          <th className="px-3 py-2 text-center">Aktual Masuk</th>
                          <th className="px-3 py-2 text-center">Status</th>
                          <th className="px-3 py-2">Operator</th>
                        </tr>
                      </thead>
                      <tbody>
                        {logs.map((lg) => (
                          <tr key={lg.id} className="border-b border-[#E5E7EB]">
                            <td className="px-3 py-2 text-center font-black text-[#333333]">
                              #{lg.load_sequence}
                            </td>
                            <td className="px-3 py-2 font-mono font-bold text-[#333333]">
                              {formatClock(lg.checked_at)}
                            </td>
                            <td className="px-3 py-2 font-black text-[#1F2937]">
                              {lg.batch_id}{' '}
                              <span className="font-normal text-[#6B7280]">
                                ({lg.product_code})
                              </span>
                            </td>
                            <td className="px-3 py-2 font-bold">
                              {lg.item_type === 'ECERAN'
                                ? 'Eceran'
                                : `Palet ${lg.pallet_no}`}
                            </td>
                            <td className="px-3 py-2 text-center font-semibold">
                              {lg.planned_qty} {lg.unit}
                            </td>
                            <td className="px-3 py-2 text-center font-black text-[#1F2937]">
                              {lg.loaded_qty} {lg.unit}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                                  lg.is_partial
                                    ? 'bg-[#FEF3C7] text-[#92400E]'
                                    : 'bg-[#EDF5E3] text-[#223F0B]'
                                }`}
                              >
                                {lg.is_partial ? 'Parsial' : 'Utuh'}
                              </span>
                            </td>
                            <td className="px-3 py-2 font-bold text-[#525252]">
                              {lg.checked_by}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        /* List Semua Riwayat Sesi Muat */
        <div className="rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-4 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="m-0 text-sm font-black text-[#333333] uppercase">
                Riwayat & Log Tracking Muat ({filteredSessions.length})
              </h2>
              <p className="m-0 text-xs text-[#525252]">
                Klik baris untuk melihat bukti pengiriman, urutan palet, jam muat, dan export Excel.
              </p>
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari dokumen, tujuan, plat, operator..."
              className="h-9 w-64 rounded-lg border border-[#D1D5DB] px-3 text-xs font-bold focus:border-[#333333] focus:outline-none"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-[#1e3317] text-[11px] font-bold text-white uppercase">
                  <th className="px-3 py-2.5">Kode Dokumen</th>
                  <th className="px-3 py-2.5">Tanggal & Jam</th>
                  <th className="px-3 py-2.5">Destinasi</th>
                  <th className="px-3 py-2.5">Kendaraan / SJ</th>
                  <th className="px-3 py-2.5">Operator</th>
                  <th className="px-3 py-2.5 text-center">Termuat</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredSessions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-[#6B7280]">
                      Belum ada log muat tersimpan.
                    </td>
                  </tr>
                ) : (
                  filteredSessions.map((s) => (
                    <tr
                      key={s.id}
                      className="border-b border-[#E5E7EB] hover:bg-[#F9FAFB]"
                    >
                      <td className="px-3 py-2.5 font-black text-[#1F2937]">
                        {s.doc_code}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-[#333333]">
                          {formatShortDate(s.loading_date)}
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          {formatClock(s.start_time)} - {formatClock(s.end_time)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-black text-[#223F0B]">
                        {s.destination}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-[#333333]">
                          {s.no_kendaraan || '-'}
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          SJ: {s.no_surat_jalan || '-'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-bold text-[#333333]">
                        {s.operator_logistik}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="font-black text-[#1F2937]">
                          {s.total_ob_loaded}/{s.total_ob_planned} OB
                        </div>
                        <div className="text-[10px] font-bold text-[#525252]">
                          {s.total_pallets_loaded} Palet |{' '}
                          {s.total_ib_loaded.toLocaleString('id-ID')} IB
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => loadSessionDetail(s)}
                          className="min-h-[34px] rounded-lg border border-[#333333] bg-[#FDFDFD] px-3 text-xs font-black text-[#333333] hover:bg-[#333333] hover:text-[#FDFDFD]"
                        >
                          Detail & Log
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
