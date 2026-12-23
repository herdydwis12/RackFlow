'use client';

import React, { useState, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { extractProductCode5 } from './muat/types';

export interface StagingPalletLite {
  id?: string | number;
  batch_id: string;
  level: number | string;
  lane: string;
  deep: number;
  status: string;
  destination: string;
  created_at?: string;
}

interface StagingClearPanelProps {
  pallets: StagingPalletLite[];
  masterCodeNames: Record<string, string>;
  currentUserName: string;
  canClear: boolean;
  onStagingCleared: () => Promise<void> | void;
  onShowToast: (title: string, msg: string, type?: 'ok' | 'error' | 'info') => void;
}

type ClearReason = 'SUDAH_KIRIM' | 'DIAMBIL_QA' | 'KOREKSI_STOK';

const REASON_OPTIONS: Array<{ id: ClearReason; label: string }> = [
  { id: 'SUDAH_KIRIM', label: 'Sudah Kirim' },
  { id: 'DIAMBIL_QA', label: 'Diambil QA/PROD' },
  { id: 'KOREKSI_STOK', label: 'Koreksi Stok' },
];

function isStagingPallet(p: StagingPalletLite): boolean {
  const lvl = String(p.level ?? '').trim().toUpperCase();
  const ln = String(p.lane ?? '').trim().toUpperCase();
  return lvl === '0' || lvl === 'STAGING' || ln === 'STAGING' || Number(p.deep) === 0;
}

function formatAgeLabel(iso?: string): string {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return '';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${Math.max(1, mins)} mnt`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam`;
  const days = Math.floor(hrs / 24);
  return `${days} hari`;
}

export default function StagingClearPanel({
  pallets,
  masterCodeNames,
  currentUserName,
  canClear,
  onStagingCleared,
  onShowToast,
}: StagingClearPanelProps) {
  const [search, setSearch] = useState('');
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>({});
  const [confirmTarget, setConfirmTarget] = useState<{
    batches: Array<{ batch_id: string; count: number; product_code: string }>;
  } | null>(null);
  const [reason, setReason] = useState<ClearReason>('SUDAH_KIRIM');
  const [busy, setBusy] = useState(false);

  const stagingGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        batch_id: string;
        product_code: string;
        product_name: string;
        count: number;
        status: string;
        destination: string;
        oldest_at: string;
      }
    >();

    for (const p of pallets) {
      if (!isStagingPallet(p)) continue;
      const b = String(p.batch_id || '').trim().toUpperCase();
      if (!b) continue;
      const code = extractProductCode5(b);
      const existing = map.get(b);
      if (!existing) {
        map.set(b, {
          batch_id: b,
          product_code: code,
          product_name: masterCodeNames[code] || code,
          count: 1,
          status: p.status || 'Quarantine',
          destination: p.destination || '-',
          oldest_at: p.created_at || '',
        });
      } else {
        existing.count += 1;
        if (String(p.status || '').toLowerCase() === 'quarantine') {
          existing.status = 'Quarantine';
        }
        if (p.created_at && (!existing.oldest_at || p.created_at < existing.oldest_at)) {
          existing.oldest_at = p.created_at;
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.batch_id.localeCompare(b.batch_id));
  }, [pallets, masterCodeNames]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toUpperCase();
    if (!q) return stagingGroups;
    return stagingGroups.filter(
      (g) =>
        g.batch_id.includes(q) ||
        g.product_code.includes(q) ||
        g.product_name.toUpperCase().includes(q) ||
        g.destination.toUpperCase().includes(q)
    );
  }, [stagingGroups, search]);

  const totalStagingPallets = useMemo(
    () => stagingGroups.reduce((sum, g) => sum + g.count, 0),
    [stagingGroups]
  );

  const selectedBatches = useMemo(
    () => filteredGroups.filter((g) => selectedMap[g.batch_id]),
    [filteredGroups, selectedMap]
  );

  const allFilteredSelected =
    filteredGroups.length > 0 && filteredGroups.every((g) => selectedMap[g.batch_id]);

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedMap({});
      return;
    }
    const next: Record<string, boolean> = {};
    filteredGroups.forEach((g) => {
      next[g.batch_id] = true;
    });
    setSelectedMap(next);
  };

  const executeClear = async () => {
    if (!confirmTarget || confirmTarget.batches.length === 0 || !canClear) return;
    setBusy(true);
    try {
      const batchIds = confirmTarget.batches.map((b) => b.batch_id);
      const { data, error } = await supabase.rpc('rpc_clear_staging_batches', {
        p_batch_ids: batchIds,
        p_reason: reason,
        p_doc_code: null,
        p_user_name: currentUserName || 'Operator',
      });
      if (error) throw error;

      const deletedPallets = Number((data as any)?.deleted_pallets || 0);
      const deletedBatches = Number((data as any)?.deleted_batches || batchIds.length);

      setSelectedMap((prev) => {
        const next = { ...prev };
        batchIds.forEach((b) => delete next[b]);
        return next;
      });
      setConfirmTarget(null);
      await onStagingCleared();

      onShowToast(
        'Staging Dibersihkan',
        `${deletedBatches} batch (${deletedPallets} palet) dihapus dari Staging.`,
        'ok'
      );
    } catch (err: any) {
      onShowToast('Gagal Hapus Staging', err?.message || 'Periksa koneksi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex h-full w-full flex-col overflow-hidden bg-[#F7F8FA] p-3 sm:p-4">
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-3">
        {/* Header Bar Ringkas */}
        <section className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E4E7EC] bg-white px-4 py-3 shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="m-0 text-base font-semibold text-[#101828]">Bersihkan Transit</h1>
              <span className="rounded-full bg-[#FFF7ED] px-2.5 py-0.5 text-xs font-semibold text-[#C2410C] tabular-nums">
                {stagingGroups.length} Batch · {totalStagingPallets} Plt
              </span>
            </div>
            <p className="mt-0.5 mb-0 text-xs text-[#667085]">
              Hapus batch di area Transit yang sudah berangkat atau selesai diambil.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari batch / produk..."
              aria-label="Cari batch di Staging"
              className="h-9 w-44 rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#101828] placeholder:text-[#98A2B3] focus:border-[#15803D] focus:outline-none"
            />

            {canClear && filteredGroups.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="h-9 cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs font-semibold text-[#344054] hover:bg-[#F9FAFB]"
                >
                  {allFilteredSelected ? 'Batal Pilih' : 'Pilih Semua'}
                </button>
                <button
                  type="button"
                  disabled={selectedBatches.length === 0 || busy}
                  onClick={() => {
                    setReason('SUDAH_KIRIM');
                    setConfirmTarget({
                      batches: selectedBatches.map((b) => ({
                        batch_id: b.batch_id,
                        count: b.count,
                        product_code: b.product_code,
                      })),
                    });
                  }}
                  className="h-9 cursor-pointer rounded-xl bg-[#DC2626] px-3.5 text-xs font-semibold text-white transition hover:bg-[#B91C1C] disabled:opacity-35"
                >
                  Hapus Terpilih ({selectedBatches.length})
                </button>
              </>
            )}
          </div>
        </section>

        {/* Daftar Batch Staging */}
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white shadow-xs">
          {filteredGroups.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EDF5E3] text-[#223F0B]">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-6 w-6"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </div>
              <div className="text-sm font-black text-[#333333]">
                {stagingGroups.length === 0 ? 'Staging Kosong' : 'Tidak Ada Batch Cocok'}
              </div>
            </div>
          ) : (
            <div className="flex-1 divide-y divide-[#E5E7EB] overflow-y-auto">
              {filteredGroups.map((g) => {
                const checked = Boolean(selectedMap[g.batch_id]);
                const isRel = g.status.toLowerCase() === 'release';
                const age = formatAgeLabel(g.oldest_at);

                return (
                  <div
                    key={g.batch_id}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 transition ${
                      checked ? 'bg-[#FEF2F2]' : 'hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {canClear && (
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`Pilih ${g.batch_id}`}
                          onChange={(e) =>
                            setSelectedMap((prev) => ({
                              ...prev,
                              [g.batch_id]: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 shrink-0 cursor-pointer accent-[#DC2626]"
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-sm font-black text-[#1F2937]">
                            {g.batch_id}
                          </span>
                          <span className="rounded bg-[#333333] px-1.5 py-0.5 text-[10px] font-black text-white">
                            {g.product_code}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase ${
                              isRel
                                ? 'bg-[#EDF5E3] text-[#223F0B]'
                                : 'bg-[#FCF0E8] text-[#9A3412]'
                            }`}
                          >
                            {g.status}
                          </span>
                          {g.destination && g.destination !== '-' && (
                            <span className="rounded bg-[#DBEAFE] px-1.5 py-0.5 text-[10px] font-black text-[#1E40AF]">
                              {g.destination}
                            </span>
                          )}
                          {age && (
                            <span className="text-[10.5px] font-semibold text-[#667085]">
                              · {age}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-1 text-xs font-black text-[#333333] tabular-nums">
                        {g.count} Plt
                      </span>

                      {canClear && (
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Hapus ${g.batch_id} dari Staging`}
                          onClick={() => {
                            setReason('SUDAH_KIRIM');
                            setConfirmTarget({
                              batches: [
                                {
                                  batch_id: g.batch_id,
                                  count: g.count,
                                  product_code: g.product_code,
                                },
                              ],
                            });
                          }}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-black text-red-700 transition hover:bg-red-600 hover:text-white disabled:opacity-40"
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
                            <path d="M3 6h18" />
                            <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          </svg>
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Modal Konfirmasi Hapus Staging */}
      {confirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-5 shadow-2xl">
            <h2 className="m-0 text-sm font-black text-[#333333] uppercase">
              Hapus dari Staging?
            </h2>

            <div className="mt-2.5 max-h-40 space-y-1 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
              {confirmTarget.batches.map((b) => (
                <div
                  key={b.batch_id}
                  className="flex items-center justify-between text-xs font-bold text-[#333333]"
                >
                  <span className="font-mono font-black">{b.batch_id}</span>
                  <span className="text-[#991B1B]">{b.count} Plt</span>
                </div>
              ))}
            </div>

            <div className="mt-3">
              <div className="mb-1.5 text-[10.5px] font-black text-[#525252] uppercase">
                Alasan
              </div>
              <div className="flex flex-wrap gap-1.5">
                {REASON_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={reason === opt.id}
                    onClick={() => setReason(opt.id)}
                    className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                      reason === opt.id
                        ? 'border-[#333333] bg-[#333333] text-white'
                        : 'border-[#D1D5DB] bg-white text-[#333333] hover:bg-gray-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmTarget(null)}
                className="min-h-[40px] cursor-pointer rounded-xl border border-[#D1D5DB] bg-white text-xs font-bold text-[#333333] hover:bg-gray-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={executeClear}
                className="min-h-[40px] cursor-pointer rounded-xl bg-[#DC2626] text-xs font-black text-white uppercase hover:bg-[#B91C1C] disabled:opacity-50"
              >
                {busy ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
