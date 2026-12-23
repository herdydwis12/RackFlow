'use client';

import React, { useState, useEffect, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';
import DateInputDMY, { formatIsoToDMY } from './DateInputDMY';

interface ExportCounts {
  pull_requests: number;
  shuttle_audit: number;
  shuttle_live: number;
  muat_sessions: number;
  muat_checks: number;
  chat_messages: number;
}

interface DatabaseExportHubProps {
  onShowToast?: (title: string, message: string, type?: 'ok' | 'error' | 'info') => void;
}

type DatePreset = 'TODAY' | '7D' | '30D' | 'THIS_MONTH' | 'ALL' | 'CUSTOM';

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateTimeID(iso?: string | null): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDurationSec(sec?: number | null): string {
  if (sec === null || sec === undefined || sec < 0) return '-';
  const s = Math.round(sec);
  if (s < 60) return `${s} dtk`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return `${m} mnt ${remS} dtk`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h} jam ${remM} mnt`;
}

function autoFitSheet(rows: Record<string, any>[]): XLSX.WorkSheet {
  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Info: 'Tidak ada data pada rentang tanggal ini.' }]);
  const keys = rows.length > 0 ? Object.keys(rows[0]) : ['Info'];
  ws['!cols'] = keys.map((k) => {
    let maxLen = k.length;
    rows.slice(0, 200).forEach((r) => {
      const val = String(r[k] ?? '');
      if (val.length > maxLen) maxLen = val.length;
    });
    return { wch: Math.min(48, Math.max(12, maxLen + 2)) };
  });
  return ws;
}

export default function DatabaseExportHub({ onShowToast }: DatabaseExportHubProps) {
  const todayStr = toLocalDateStr(new Date());
  const defaultStartStr = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toLocalDateStr(d);
  })();

  const [preset, setPreset] = useState<DatePreset>('30D');
  const [startDate, setStartDate] = useState<string>(defaultStartStr);
  const [endDate, setEndDate] = useState<string>(todayStr);

  const [counts, setCounts] = useState<ExportCounts>({
    pull_requests: 0,
    shuttle_audit: 0,
    shuttle_live: 0,
    muat_sessions: 0,
    muat_checks: 0,
    chat_messages: 0,
  });
  const [loadingCounts, setLoadingCounts] = useState(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filter opsional per kategori log
  const [pullSourceFilter, setPullSourceFilter] = useState<'ALL' | 'admin' | 'spv_qa_prod' | 'operator'>('ALL');
  const [pullStatusFilter, setPullStatusFilter] = useState<'ALL' | 'PENDING' | 'FULFILLED' | 'CANCELLED'>('ALL');
  const [shuttleActivityFilter, setShuttleActivityFilter] = useState<string>('ALL');
  const [muatDestFilter, setMuatDestFilter] = useState<string>('ALL');
  const [chatRoomTypeFilter, setChatRoomTypeFilter] = useState<'ALL' | 'global' | 'group' | 'dm'>('ALL');

  const getRpcRangeParams = useCallback(() => {
    if (preset === 'ALL') {
      return { p_start_at: null, p_end_at: null };
    }
    const startIso = startDate
      ? new Date(`${startDate}T00:00:00`).toISOString()
      : null;
    const endIso = endDate
      ? new Date(`${endDate}T23:59:59.999`).toISOString()
      : null;
    return { p_start_at: startIso, p_end_at: endIso };
  }, [preset, startDate, endDate]);

  const fileRangeLabel =
    preset === 'ALL' ? 'SEMUA_DATA' : `${startDate || 'awal'}_sd_${endDate || 'akhir'}`;

  const fetchCounts = useCallback(async () => {
    setLoadingCounts(true);
    setErrorMsg(null);
    try {
      const params = getRpcRangeParams();
      const { data, error } = await supabase.rpc('rpc_db_export_counts', params);
      if (error) throw error;
      if (data) {
        setCounts({
          pull_requests: Number(data.pull_requests || 0),
          shuttle_audit: Number(data.shuttle_audit || 0),
          shuttle_live: Number(data.shuttle_live || 0),
          muat_sessions: Number(data.muat_sessions || 0),
          muat_checks: Number(data.muat_checks || 0),
          chat_messages: Number(data.chat_messages || 0),
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menghitung jumlah log database.');
    } finally {
      setLoadingCounts(false);
    }
  }, [getRpcRangeParams]);

  useEffect(() => {
    fetchCounts();
  }, [fetchCounts]);

  const applyPreset = (p: DatePreset) => {
    setPreset(p);
    const now = new Date();
    const end = toLocalDateStr(now);
    if (p === 'TODAY') {
      setStartDate(end);
      setEndDate(end);
    } else if (p === '7D') {
      const s = new Date(now);
      s.setDate(s.getDate() - 6);
      setStartDate(toLocalDateStr(s));
      setEndDate(end);
    } else if (p === '30D') {
      const s = new Date(now);
      s.setDate(s.getDate() - 29);
      setStartDate(toLocalDateStr(s));
      setEndDate(end);
    } else if (p === 'THIS_MONTH') {
      const s = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(toLocalDateStr(s));
      setEndDate(end);
    }
  };

  // --- BUILDERS DATA PER LOG ---
  const buildPullRequestSheets = (rawRows: any[]) => {
    const filtered = rawRows.filter((r) => {
      if (pullSourceFilter !== 'ALL') {
        const src = String(r.request_source_role || 'operator').toLowerCase();
        const dept = String(r.requester_dept || '').toUpperCase();
        const resolved =
          src === 'admin' || dept === 'ADMIN'
            ? 'admin'
            : src === 'spv_qa_prod' || ['SPV', 'QA', 'PROD'].includes(dept)
            ? 'spv_qa_prod'
            : 'operator';
        if (resolved !== pullSourceFilter) return false;
      }
      if (pullStatusFilter !== 'ALL' && String(r.status || '').toUpperCase() !== pullStatusFilter) {
        return false;
      }
      return true;
    });

    const detailRows = filtered.map((r, idx) => ({
      No: idx + 1,
      'Waktu Request': formatDateTimeID(r.created_at),
      'Waktu Selesai Turun': formatDateTimeID(r.fulfilled_at),
      'Durasi (Detik)': r.duration_seconds ?? '',
      'Durasi (Format)': formatDurationSec(r.duration_seconds),
      'Sumber Role':
        r.request_source_role === 'admin' || String(r.requester_dept || '').toUpperCase() === 'ADMIN'
          ? 'Admin (Emas)'
          : r.request_source_role === 'spv_qa_prod'
          ? 'SPV/QA/PROD (Biru)'
          : 'Operator Muat (Ungu)',
      Divisi: r.requester_dept || '-',
      'Atas Nama': r.requester_name || r.requested_by || '-',
      'Kategori Alasan': r.reason_category || '-',
      'Catatan Alasan': r.reason_detail || '-',
      'No. Batch': r.batch_id || '-',
      'Kode Produk': r.product_code || '-',
      'Lokasi Rak': r.rack_location || '-',
      Tujuan: r.destination || '-',
      Status: r.status || '-',
      'Eksekutor Turun': r.fulfilled_by || '-',
    }));

    // Sheet Rekap Alasan & Peminta
    const reasonMap = new Map<string, number>();
    const reqMap = new Map<string, { name: string; dept: string; count: number }>();
    const durations: number[] = [];

    filtered.forEach((r) => {
      const cat = String(r.reason_category || 'Permintaan Muat').trim();
      reasonMap.set(cat, (reasonMap.get(cat) || 0) + 1);

      const nm = String(r.requester_name || r.requested_by || 'User').trim();
      const dp = String(r.requester_dept || '-').trim().toUpperCase();
      const key = `${nm.toUpperCase()}|${dp}`;
      const cur = reqMap.get(key);
      if (cur) cur.count += 1;
      else reqMap.set(key, { name: nm, dept: dp, count: 1 });

      if (r.status === 'FULFILLED' && typeof r.duration_seconds === 'number') {
        durations.push(r.duration_seconds);
      }
    });

    const avgSec =
      durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : null;

    const summaryRows: Record<string, any>[] = [
      { Kategori: 'RINGKASAN', Item: 'Total Request', Nilai: filtered.length, Keterangan: fileRangeLabel },
      {
        Kategori: 'RINGKASAN',
        Item: 'Selesai Turun (FULFILLED)',
        Nilai: filtered.filter((r) => r.status === 'FULFILLED').length,
        Keterangan: '',
      },
      {
        Kategori: 'RINGKASAN',
        Item: 'Sedang Pending',
        Nilai: filtered.filter((r) => r.status === 'PENDING').length,
        Keterangan: '',
      },
      {
        Kategori: 'RINGKASAN',
        Item: 'Rata-Rata Durasi Turun',
        Nilai: formatDurationSec(avgSec),
        Keterangan:
          durations.length > 0
            ? `Tercepat: ${formatDurationSec(Math.min(...durations))} | Terlama: ${formatDurationSec(
                Math.max(...durations)
              )}`
            : '-',
      },
      ...Array.from(reasonMap.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([reason, count]) => ({
          Kategori: 'TOP ALASAN',
          Item: reason,
          Nilai: count,
          Keterangan:
            filtered.length > 0 ? `${Math.round((count / filtered.length) * 100)}%` : '0%',
        })),
      ...Array.from(reqMap.values())
        .sort((a, b) => b.count - a.count)
        .map((rq) => ({
          Kategori: 'TOP PEMINTA',
          Item: rq.name,
          Nilai: rq.count,
          Keterangan: `Divisi: ${rq.dept}`,
        })),
    ];

    return { detailRows, summaryRows };
  };

  const buildShuttleSheets = (rawData: { audit_logs?: any[]; live_feed?: any[] }) => {
    const auditRaw = Array.isArray(rawData?.audit_logs) ? rawData.audit_logs : [];
    const liveRaw = Array.isArray(rawData?.live_feed) ? rawData.live_feed : [];

    const matchAct = (act: string) => {
      if (shuttleActivityFilter === 'ALL') return true;
      return String(act || '').toUpperCase().includes(shuttleActivityFilter);
    };

    const auditRows = auditRaw
      .filter((r) => matchAct(r.activity))
      .map((r, idx) => ({
        No: idx + 1,
        Waktu: formatDateTimeID(r.created_at),
        Aktivitas: r.activity || '-',
        'No. Batch': r.batch_id || '-',
        'Lokasi Asal': r.from_loc || '-',
        'Lokasi Tujuan': r.to_loc || '-',
        'Status QC': r.status || '-',
        Destinasi: r.destination || '-',
        'Operator / User': r.user_name || '-',
      }));

    const liveRows = liveRaw
      .filter((r) => matchAct(r.event_type))
      .map((r, idx) => ({
        No: idx + 1,
        Waktu: formatDateTimeID(r.created_at),
        Event: r.event_type || '-',
        'No. Batch': r.batch_id || '-',
        'Kode Produk': r.product_code || '-',
        'Nama Produk': r.product_name || '-',
        'Qty Palet': r.qty_pallets ?? '',
        'Lokasi Asal': r.from_loc || '-',
        'Lokasi Tujuan': r.to_loc || '-',
        'Mode Pintu': r.door_mode || '-',
        'Status QC': r.status || '-',
        Destinasi: r.destination || '-',
        Operator: r.operator_name || '-',
      }));

    return { auditRows, liveRows };
  };

  const buildMuatSheets = (rawData: {
    sessions?: any[];
    items?: any[];
    check_logs?: any[];
  }) => {
    const matchDest = (d?: string) => {
      if (muatDestFilter === 'ALL') return true;
      return String(d || '').toUpperCase().includes(muatDestFilter);
    };

    const sessions = (Array.isArray(rawData?.sessions) ? rawData.sessions : []).filter((s) =>
      matchDest(s.destination)
    );
    const items = (Array.isArray(rawData?.items) ? rawData.items : []).filter((i) =>
      matchDest(i.destination)
    );
    const checks = (Array.isArray(rawData?.check_logs) ? rawData.check_logs : []).filter((c) =>
      matchDest(c.destination)
    );

    const sessionRows = sessions.map((s, idx) => ({
      No: idx + 1,
      'Kode Dokumen': s.doc_code || '-',
      Tanggal: formatIsoToDMY(s.loading_date) || '-',
      Destinasi: s.destination || '-',
      'Jenis Mobil': s.vehicle_type || 'CDD',
      'No. Kendaraan': s.no_kendaraan || '-',
      'Tanggal KIR': formatIsoToDMY(s.kir_date) || '-',
      'No. Surat Jalan': s.no_surat_jalan || '-',
      'Jam Mulai': formatDateTimeID(s.start_time),
      'Jam Selesai': formatDateTimeID(s.end_time),
      'PIC Muat / Operator': s.operator_logistik || '-',
      'Admin Logistik': s.admin_logistik || '-',
      'SPV Logistik': s.spv_logistik || '-',
      Status: s.status || '-',
      'Total OB Rencana': s.total_ob_planned ?? 0,
      'Total OB Termuat': s.total_ob_loaded ?? 0,
      'Total IB Termuat': s.total_ib_loaded ?? 0,
      'Total Palet Termuat': s.total_pallets_loaded ?? 0,
      Kubikasi: s.total_kubikasi ?? 0,
      Catatan: s.notes || '-',
    }));

    const itemRows = items.map((it, idx) => ({
      No: idx + 1,
      'Kode Dokumen': it.doc_code || '-',
      Tanggal: formatIsoToDMY(it.loading_date) || '-',
      Destinasi: it.destination || '-',
      'No. Kendaraan': it.no_kendaraan || '-',
      'PIC Muat': it.operator_logistik || '-',
      'Kode Produk': it.product_code || '-',
      'No. Batch': it.batch_id || '-',
      Suhu: it.suhu_pengiriman || '-',
      'OB/Batch': it.ob_per_batch ?? 0,
      'IB/OB': it.ib_per_ob ?? 0,
      'OB/Palet': it.ob_per_pallet ?? 0,
      'Eceran Rencana': it.eceran_planned ?? 0,
      'Eceran Termuat': it.eceran_loaded ?? 0,
      'Eceran Diceklis': it.eceran_checked ? 'YA' : 'TIDAK',
      'Jumlah IB Rencana': it.jumlah_ib_planned ?? 0,
      'Jumlah IB Termuat': it.jumlah_ib_loaded ?? 0,
      'Sisa Belum Shipping': it.sisa_belum_shipping ?? 0,
      'Lokasi Rak': it.rack_location || '-',
      'Status QC': it.qc_status || '-',
      'SO Tersedia': it.so_available ? 'YA' : 'TIDAK',
    }));

    const checkRows = checks.map((c, idx) => ({
      No: idx + 1,
      'Waktu Ceklis': formatDateTimeID(c.checked_at),
      'Kode Dokumen': c.doc_code || '-',
      Destinasi: c.destination || '-',
      'No. Kendaraan': c.no_kendaraan || '-',
      'Urutan Muat': c.load_sequence ?? '',
      'No. Batch': c.batch_id || '-',
      'Kode Produk': c.product_code || '-',
      Tipe: c.item_type || '-',
      'Palet Ke': c.pallet_no ?? '-',
      'Qty Rencana': c.planned_qty ?? 0,
      'Qty Termuat': c.loaded_qty ?? 0,
      Satuan: c.unit || '-',
      Parsial: c.is_partial ? 'YA' : 'TIDAK',
      'Diceklis Oleh': c.checked_by || '-',
    }));

    return { sessionRows, itemRows, checkRows };
  };

  const buildChatRows = (rawRows: any[]) => {
    const filtered = rawRows.filter((m) => {
      if (chatRoomTypeFilter === 'ALL') return true;
      return String(m.room_type || 'global').toLowerCase() === chatRoomTypeFilter;
    });

    return filtered.map((m, idx) => ({
      No: idx + 1,
      Waktu: formatDateTimeID(m.created_at),
      'Nama Room': m.room_name || '-',
      'Tipe Room': String(m.room_type || 'global').toUpperCase(),
      Pengirim: m.sender_name || '-',
      Role: m.sender_role || '-',
      Pesan: m.message || '-',
      'Referensi Batch': m.batch_ref || '-',
      'Balas Pengirim': m.reply_to_sender || '-',
      'Cuplikan Balasan': m.reply_to_preview || '-',
      Lampiran: m.attachment_name || '-',
      'URL Lampiran': m.attachment_url || '-',
    }));
  };

  // --- EXPORT HANDLERS ---
  const handleExportPullRequests = async () => {
    setExportingKey('pull');
    try {
      const { data, error } = await supabase.rpc(
        'rpc_db_export_pull_requests',
        getRpcRangeParams()
      );
      if (error) throw error;
      const { detailRows, summaryRows } = buildPullRequestSheets(
        Array.isArray(data) ? data : []
      );
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, autoFitSheet(detailRows), 'Log_Penurunan_Batch');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(summaryRows), 'Rekap_Alasan_Peminta');
      XLSX.writeFile(wb, `RackFlow_Log_Penurunan_Batch_${fileRangeLabel}.xlsx`);
      onShowToast?.(
        'Export Berhasil',
        `Log Penurunan Batch (${detailRows.length} baris) berhasil diunduh.`,
        'ok'
      );
    } catch (err: any) {
      onShowToast?.('Gagal Export', err?.message || 'Gagal mengunduh log penurunan.', 'error');
    } finally {
      setExportingKey(null);
    }
  };

  const handleExportShuttleLogs = async () => {
    setExportingKey('shuttle');
    try {
      const { data, error } = await supabase.rpc(
        'rpc_db_export_shuttle_logs',
        getRpcRangeParams()
      );
      if (error) throw error;
      const { auditRows, liveRows } = buildShuttleSheets(data || {});
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, autoFitSheet(auditRows), 'Log_Shuttle_Audit');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(liveRows), 'Detail_Live_Shuttle');
      XLSX.writeFile(wb, `RackFlow_Log_Shuttle_${fileRangeLabel}.xlsx`);
      onShowToast?.(
        'Export Berhasil',
        `Log Pergerakan Shuttle (${auditRows.length} audit, ${liveRows.length} live) berhasil diunduh.`,
        'ok'
      );
    } catch (err: any) {
      onShowToast?.('Gagal Export', err?.message || 'Gagal mengunduh log shuttle.', 'error');
    } finally {
      setExportingKey(null);
    }
  };

  const handleExportMuatLogs = async () => {
    setExportingKey('muat');
    try {
      const { data, error } = await supabase.rpc(
        'rpc_db_export_muat_logs',
        getRpcRangeParams()
      );
      if (error) throw error;
      const { sessionRows, itemRows, checkRows } = buildMuatSheets(data || {});
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, autoFitSheet(sessionRows), '1_Ringkasan_Sesi_Muat');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(itemRows), '2_Detail_Batch_Muat');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(checkRows), '3_Urutan_Ceklis_Palet');
      XLSX.writeFile(wb, `RackFlow_Log_Muat_${fileRangeLabel}.xlsx`);
      onShowToast?.(
        'Export Berhasil',
        `Log Muat (${sessionRows.length} sesi, ${checkRows.length} ceklis) berhasil diunduh.`,
        'ok'
      );
    } catch (err: any) {
      onShowToast?.('Gagal Export', err?.message || 'Gagal mengunduh log muat.', 'error');
    } finally {
      setExportingKey(null);
    }
  };

  const handleExportChatLogs = async () => {
    setExportingKey('chat');
    try {
      const { data, error } = await supabase.rpc(
        'rpc_db_export_chat_logs',
        getRpcRangeParams()
      );
      if (error) throw error;
      const chatRows = buildChatRows(Array.isArray(data) ? data : []);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, autoFitSheet(chatRows), 'Log_Chat_Tim');
      XLSX.writeFile(wb, `RackFlow_Log_Chat_${fileRangeLabel}.xlsx`);
      onShowToast?.(
        'Export Berhasil',
        `Log Chat (${chatRows.length} pesan) berhasil diunduh.`,
        'ok'
      );
    } catch (err: any) {
      onShowToast?.('Gagal Export', err?.message || 'Gagal mengunduh log chat.', 'error');
    } finally {
      setExportingKey(null);
    }
  };

  const handleExportAllCombined = async () => {
    setExportingKey('all');
    try {
      const params = getRpcRangeParams();
      const [pullRes, shuttleRes, muatRes, chatRes] = await Promise.all([
        supabase.rpc('rpc_db_export_pull_requests', params),
        supabase.rpc('rpc_db_export_shuttle_logs', params),
        supabase.rpc('rpc_db_export_muat_logs', params),
        supabase.rpc('rpc_db_export_chat_logs', params),
      ]);

      if (pullRes.error) throw pullRes.error;
      if (shuttleRes.error) throw shuttleRes.error;
      if (muatRes.error) throw muatRes.error;
      if (chatRes.error) throw chatRes.error;

      const { detailRows: pullRows, summaryRows: pullSummary } = buildPullRequestSheets(
        Array.isArray(pullRes.data) ? pullRes.data : []
      );
      const { auditRows, liveRows } = buildShuttleSheets(shuttleRes.data || {});
      const { sessionRows, itemRows, checkRows } = buildMuatSheets(muatRes.data || {});
      const chatRows = buildChatRows(Array.isArray(chatRes.data) ? chatRes.data : []);

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, autoFitSheet(pullRows), '1_Penurunan_Batch');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(pullSummary), '2_Rekap_Request');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(auditRows), '3_Shuttle_Audit');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(liveRows), '4_Shuttle_Live');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(sessionRows), '5_Muat_Sesi');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(itemRows), '6_Muat_Batch');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(checkRows), '7_Muat_Ceklis');
      XLSX.utils.book_append_sheet(wb, autoFitSheet(chatRows), '8_Log_Chat');

      XLSX.writeFile(wb, `RackFlow_Full_Database_Log_${fileRangeLabel}.xlsx`);
      onShowToast?.(
        'Export Lengkap Berhasil',
        'Workbook 8 sheet (Penurunan, Shuttle, Muat, Chat) berhasil diunduh.',
        'ok'
      );
    } catch (err: any) {
      onShowToast?.(
        'Gagal Export Semua Log',
        err?.message || 'Terjadi kesalahan saat menarik data database.',
        'error'
      );
    } finally {
      setExportingKey(null);
    }
  };

  return (
    <main className="h-full w-full overflow-y-auto bg-[#F7F8FA] p-3 sm:p-5">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Header & Rentang Tanggal Custom */}
        <section className="rounded-2xl border border-[#E4E7EC] bg-white p-4 shadow-xs sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="m-0 text-base font-bold text-[#101828] sm:text-lg">
                Export Laporan Excel
              </h1>
              <p className="mt-0.5 text-xs text-[#667085]">
                Pilih rentang tanggal lalu unduh rekap log operasional dalam format .xlsx.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportAllCombined}
              disabled={exportingKey !== null}
              className="min-h-[40px] cursor-pointer rounded-xl bg-[#15803D] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#166534] disabled:opacity-50"
            >
              {exportingKey === 'all' ? 'Menyiapkan...' : 'Export Semua (8 Sheet)'}
            </button>
          </div>

          {/* Filter Tanggal */}
          <div className="mt-3.5 flex flex-wrap items-end gap-3 border-t border-[#EAECF0] pt-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'TODAY', label: 'Hari Ini' },
                  { id: '7D', label: '7 Hari' },
                  { id: '30D', label: '30 Hari' },
                  { id: 'THIS_MONTH', label: 'Bulan Ini' },
                  { id: 'ALL', label: 'Semua' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={preset === p.id}
                  onClick={() => applyPreset(p.id)}
                  className={`min-h-[36px] cursor-pointer rounded-xl px-3 text-xs font-semibold transition ${
                    preset === p.id
                      ? 'bg-[#101828] text-white'
                      : 'border border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-end gap-2 sm:ml-auto">
              <div>
                <label
                  htmlFor="db-start-date"
                  className="mb-1 block text-[11px] font-semibold text-[#475467]"
                >
                  Dari Tanggal
                </label>
                <div className="flex min-h-[36px] items-center rounded-xl border border-[#D0D5DD] bg-white px-2.5">
                  <DateInputDMY
                    id="db-start-date"
                    value={startDate}
                    allowEmpty={false}
                    disabled={preset === 'ALL'}
                    ariaLabel="Dari tanggal (dd/mm/yyyy)"
                    onChange={(iso) => {
                      setPreset('CUSTOM');
                      setStartDate(iso);
                    }}
                    inputClassName="text-[#101828]"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="db-end-date"
                  className="mb-1 block text-[11px] font-semibold text-[#475467]"
                >
                  Sampai Tanggal
                </label>
                <div className="flex min-h-[36px] items-center rounded-xl border border-[#D0D5DD] bg-white px-2.5">
                  <DateInputDMY
                    id="db-end-date"
                    value={endDate}
                    allowEmpty={false}
                    disabled={preset === 'ALL'}
                    ariaLabel="Sampai tanggal (dd/mm/yyyy)"
                    onChange={(iso) => {
                      setPreset('CUSTOM');
                      setEndDate(iso);
                    }}
                    inputClassName="text-[#101828]"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={fetchCounts}
                disabled={loadingCounts}
                className="min-h-[36px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-3.5 text-xs font-semibold text-[#344054] hover:bg-[#F9FAFB] disabled:opacity-50"
              >
                {loadingCounts ? '...' : 'Muat Ulang'}
              </button>
            </div>
          </div>
        </section>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-bold text-red-700"
          >
            {errorMsg}
          </div>
        )}

        {/* Grid 4 Kategori Log Export */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* 1. Log Penurunan Batch */}
          <article className="flex flex-col justify-between rounded-2xl border border-[#E4E7EC] bg-white p-5 shadow-xs">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="rounded-md bg-[#F3E8FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#6B21A8]">
                    Request Turun &amp; Durasi
                  </span>
                  <h2 className="mt-1.5 text-base font-bold text-[#101828]">
                    1. Log Penurunan Batch
                  </h2>
                </div>
                <div className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-1.5 text-right">
                  <div className="text-xl font-bold text-[#6B21A8] tabular-nums">
                    {loadingCounts ? '...' : counts.pull_requests}
                  </div>
                  <div className="text-[10px] font-medium text-[#667085]">
                    Baris
                  </div>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="filter-pull-source"
                    className="mb-1 block text-[11px] font-semibold text-[#475467]"
                  >
                    Filter Sumber
                  </label>
                  <select
                    id="filter-pull-source"
                    value={pullSourceFilter}
                    onChange={(e) => setPullSourceFilter(e.target.value as any)}
                    className="w-full rounded-xl border border-[#D0D5DD] bg-white px-2.5 py-2 text-xs leading-tight font-medium text-[#101828]"
                  >
                    <option value="ALL">Semua Sumber</option>
                    <option value="admin">Admin (Emas)</option>
                    <option value="spv_qa_prod">SPV / QA / PROD (Biru)</option>
                    <option value="operator">Operator Muat (Ungu)</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="filter-pull-status"
                    className="mb-1 block text-[11px] font-semibold text-[#475467]"
                  >
                    Filter Status
                  </label>
                  <select
                    id="filter-pull-status"
                    value={pullStatusFilter}
                    onChange={(e) => setPullStatusFilter(e.target.value as any)}
                    className="w-full rounded-xl border border-[#D0D5DD] bg-white px-2.5 py-2 text-xs leading-tight font-medium text-[#101828]"
                  >
                    <option value="ALL">Semua Status</option>
                    <option value="FULFILLED">Selesai Turun</option>
                    <option value="PENDING">Pending</option>
                    <option value="CANCELLED">Dibatalkan</option>
                  </select>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleExportPullRequests}
              disabled={exportingKey !== null}
              className="mt-4 min-h-[42px] w-full cursor-pointer rounded-xl bg-[#101828] text-xs font-semibold text-white transition hover:bg-[#1D2939] disabled:opacity-50"
            >
              {exportingKey === 'pull'
                ? 'Mengunduh Excel...'
                : 'Unduh Excel Log Penurunan'}
            </button>
          </article>

          {/* 2. Log Pergerakan Shuttle */}
          <article className="flex flex-col justify-between rounded-2xl border border-[#E4E7EC] bg-white p-5 shadow-xs">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="rounded-md bg-[#ECFDF3] px-2 py-0.5 text-[10.5px] font-semibold text-[#166534]">
                    Inbound · Pindah Rak · Padatkan
                  </span>
                  <h2 className="mt-1.5 text-base font-bold text-[#101828]">
                    2. Log Pergerakan Shuttle
                  </h2>
                </div>
                <div className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-1.5 text-right">
                  <div className="text-xl font-bold text-[#166534] tabular-nums">
                    {loadingCounts ? '...' : counts.shuttle_audit}
                  </div>
                  <div className="text-[10px] font-medium text-[#667085]">
                    Audit · {counts.shuttle_live} Live
                  </div>
                </div>
              </div>

              <div className="mt-3">
                <label
                  htmlFor="filter-shuttle-act"
                  className="mb-1 block text-[11px] font-semibold text-[#475467]"
                >
                  Filter Aktivitas Shuttle
                </label>
                <select
                  id="filter-shuttle-act"
                  value={shuttleActivityFilter}
                  onChange={(e) => setShuttleActivityFilter(e.target.value)}
                  className="w-full rounded-xl border border-[#D0D5DD] bg-white px-2.5 py-2 text-xs leading-tight font-medium text-[#101828]"
                >
                  <option value="ALL">Semua Aktivitas</option>
                  <option value="INBOUND">Barang Masuk (Inbound)</option>
                  <option value="MOVE">Pindah Rak (Move)</option>
                  <option value="UNLOAD">Turun ke Transit (Unload)</option>
                  <option value="STAGING_CLEAR">Hapus Transit (Clear)</option>
                  <option value="RESTOCK">Naik dari Transit (Restock)</option>
                  <option value="COMPACT">Padatkan Lorong (Compact)</option>
                  <option value="UNDO">Batalkan (Undo)</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleExportShuttleLogs}
              disabled={exportingKey !== null}
              className="mt-4 min-h-[42px] w-full cursor-pointer rounded-xl bg-[#101828] text-xs font-semibold text-white transition hover:bg-[#1D2939] disabled:opacity-50"
            >
              {exportingKey === 'shuttle'
                ? 'Mengunduh Excel...'
                : 'Unduh Excel Log Shuttle'}
            </button>
          </article>

          {/* 3. Log Muat Kendaraan */}
          <article className="flex flex-col justify-between rounded-2xl border border-[#E4E7EC] bg-white p-5 shadow-xs">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="rounded-md bg-[#FFF7ED] px-2 py-0.5 text-[10.5px] font-semibold text-[#C2410C]">
                    Bukti Pengiriman &amp; Ceklis Palet
                  </span>
                  <h2 className="mt-1.5 text-base font-bold text-[#101828]">
                    3. Log Muat Kendaraan
                  </h2>
                </div>
                <div className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-1.5 text-right">
                  <div className="text-xl font-bold text-[#C2410C] tabular-nums">
                    {loadingCounts ? '...' : counts.muat_sessions}
                  </div>
                  <div className="text-[10px] font-medium text-[#667085]">
                    Sesi · {counts.muat_checks} Ceklis
                  </div>
                </div>
              </div>

              <div className="mt-3">
                <label
                  htmlFor="filter-muat-dest"
                  className="mb-1 block text-[11px] font-semibold text-[#475467]"
                >
                  Filter Tujuan Pengiriman
                </label>
                <select
                  id="filter-muat-dest"
                  value={muatDestFilter}
                  onChange={(e) => setMuatDestFilter(e.target.value)}
                  className="w-full rounded-xl border border-[#D0D5DD] bg-white px-2.5 py-2 text-xs leading-tight font-medium text-[#101828]"
                >
                  <option value="ALL">Semua Tujuan</option>
                  <option value="JAKARTA">Jakarta (DC 1)</option>
                  <option value="SURABAYA">Surabaya (DC 2)</option>
                  <option value="CIKARANG">Cikarang (DC 3)</option>
                  <option value="BANDUNG">Bandung</option>
                  <option value="SEMARANG">Semarang</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleExportMuatLogs}
              disabled={exportingKey !== null}
              className="mt-4 min-h-[42px] w-full cursor-pointer rounded-xl bg-[#101828] text-xs font-semibold text-white transition hover:bg-[#1D2939] disabled:opacity-50"
            >
              {exportingKey === 'muat'
                ? 'Mengunduh Excel...'
                : 'Unduh Excel Log Muat'}
            </button>
          </article>

          {/* 4. Log Chat Tim */}
          <article className="flex flex-col justify-between rounded-2xl border border-[#E4E7EC] bg-white p-5 shadow-xs">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="rounded-md bg-[#EFF6FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D4ED8]">
                    Grup Gudang · Grup Custom · DM
                  </span>
                  <h2 className="mt-1.5 text-base font-bold text-[#101828]">
                    4. Log Chat Tim
                  </h2>
                </div>
                <div className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-1.5 text-right">
                  <div className="text-xl font-bold text-[#1D4ED8] tabular-nums">
                    {loadingCounts ? '...' : counts.chat_messages}
                  </div>
                  <div className="text-[10px] font-medium text-[#667085]">
                    Pesan
                  </div>
                </div>
              </div>

              <div className="mt-3">
                <label
                  htmlFor="filter-chat-room"
                  className="mb-1 block text-[11px] font-semibold text-[#475467]"
                >
                  Filter Tipe Ruang Chat
                </label>
                <select
                  id="filter-chat-room"
                  value={chatRoomTypeFilter}
                  onChange={(e) => setChatRoomTypeFilter(e.target.value as any)}
                  className="w-full rounded-xl border border-[#D0D5DD] bg-white px-2.5 py-2 text-xs leading-tight font-medium text-[#101828]"
                >
                  <option value="ALL">Semua Ruang (Grup + DM)</option>
                  <option value="global">Grup Gudang Utama</option>
                  <option value="group">Grup Custom</option>
                  <option value="dm">Pesan Langsung (DM)</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleExportChatLogs}
              disabled={exportingKey !== null}
              className="mt-4 min-h-[42px] w-full cursor-pointer rounded-xl bg-[#101828] text-xs font-semibold text-white transition hover:bg-[#1D2939] disabled:opacity-50"
            >
              {exportingKey === 'chat'
                ? 'Mengunduh Excel...'
                : 'Unduh Excel Log Chat'}
            </button>
          </article>
        </div>
      </div>
    </main>
  );
}
