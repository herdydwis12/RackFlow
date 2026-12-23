'use client';

import React from 'react';
import {
  ALL_MENU_OPTIONS,
  MENU_GROUP_ORDER,
  getRoleDisplayLabel,
  type AppRole,
  type MenuGroupName,
  type TabId,
} from '@/lib/rbac';

interface HomeDashboardProps {
  userName: string;
  role: AppRole;
  allowedTabIds: TabId[];
  rackFilledCount: number;
  rackCapacity: number;
  releaseCount: number;
  quarantineCount: number;
  stagingBatchCount: number;
  stagingPalletCount: number;
  pendingAdminReqCount: number;
  pendingSpvReqCount: number;
  pendingOpReqCount: number;
  unreadChatCount: number;
  onNavigate: (tab: TabId) => void;
  renderMenuIcon: (id: TabId) => React.ReactNode;
}

const DELIVERY_PIPELINE: TabId[] = [
  'SIAP_KIRIM',
  'PPIC',
  'KEEP_MOBIL',
  'ORDER_MOBIL',
  'MUAT',
  'MONITOR_MUAT',
];

export default function HomeDashboard({
  userName,
  role,
  allowedTabIds,
  rackFilledCount,
  rackCapacity,
  releaseCount,
  quarantineCount,
  stagingBatchCount,
  stagingPalletCount,
  pendingAdminReqCount,
  pendingSpvReqCount,
  pendingOpReqCount,
  unreadChatCount,
  onNavigate,
  renderMenuIcon,
}: HomeDashboardProps) {
  const allowedSet = new Set(allowedTabIds);
  const fillPct =
    rackCapacity > 0 ? Math.min(100, Math.round((rackFilledCount / rackCapacity) * 100)) : 0;
  const totalPullReqs = pendingAdminReqCount + pendingSpvReqCount + pendingOpReqCount;

  const hasAnyDeliveryMenu = DELIVERY_PIPELINE.some((id) => allowedSet.has(id));

  const groupedMenus = MENU_GROUP_ORDER.map((group) => ({
    group,
    items: ALL_MENU_OPTIONS.filter((m) => m.group === group && allowedSet.has(m.id)),
  })).filter((g) => g.items.length > 0);

  const greetingText = (() => {
    const h = new Date().getHours();
    if (h < 11) return 'Selamat pagi';
    if (h < 15) return 'Selamat siang';
    if (h < 19) return 'Selamat sore';
    return 'Selamat malam';
  })();

  const getGroupBadgeStyle = (group: MenuGroupName): string => {
    if (group === 'Gudang & Rak') return 'bg-[#ECFDF3] text-[#15803D]';
    if (group === 'Alur Pengiriman') return 'bg-[#EFF6FF] text-[#1D4ED8]';
    if (group === 'Komunikasi & Layar') return 'bg-[#FAF5FF] text-[#7E22CE]';
    return 'bg-[#F2F4F7] text-[#344054]';
  };

  return (
    <main className="flex-1 overflow-y-auto bg-[#F7F8FA] px-4 py-5 pb-24 sm:px-6 lg:px-8 lg:pb-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* GREETING & RINGKASAN SINGKAT */}
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E4E7EC] bg-white p-5 shadow-xs sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="m-0 text-xl font-semibold tracking-tight text-[#101828]">
                {greetingText}, {userName}
              </h1>
              <span className="rounded-full border border-[#D0D5DD] bg-[#F9FAFB] px-2.5 py-0.5 text-xs font-medium text-[#344054]">
                {getRoleDisplayLabel(role)}
              </span>
            </div>
            <p className="mt-1 mb-0 text-sm text-[#475467]">
              Pilih pekerjaan di bawah untuk mulai. Semua data tersinkron otomatis secara live.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {allowedSet.has('INBOUND') && (
              <button
                type="button"
                onClick={() => onNavigate('INBOUND')}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl bg-[#15803D] px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-[#166534]"
              >
                + Barang Masuk
              </button>
            )}
            {allowedSet.has('SHUFFLE') && (
              <button
                type="button"
                onClick={() => onNavigate('SHUFFLE')}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-[#D0D5DD] bg-white px-4 text-sm font-semibold text-[#344054] transition hover:bg-[#F9FAFB]"
              >
                Pindah Rak
              </button>
            )}
            {!allowedSet.has('INBOUND') && allowedSet.has('SIAP_KIRIM') && (
              <button
                type="button"
                onClick={() => onNavigate('SIAP_KIRIM')}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl bg-[#15803D] px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-[#166534]"
              >
                Input Siap Kirim
              </button>
            )}
            {!allowedSet.has('INBOUND') && !allowedSet.has('SIAP_KIRIM') && allowedSet.has('PPIC') && (
              <button
                type="button"
                onClick={() => onNavigate('PPIC')}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl bg-[#15803D] px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-[#166534]"
              >
                Bagi Alokasi PPIC
              </button>
            )}
          </div>
        </section>

        {/* 3 KARTU KONDISI GUDANG SAAT INI (MILLER'S LAW: MAX 3 CHUNKS) */}
        <section aria-label="Ringkasan gudang" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {/* Kartu 1: Okupansi Rak */}
          <button
            type="button"
            onClick={() => {
              if (allowedSet.has('EYE')) onNavigate('EYE');
              else if (allowedSet.has('3D')) onNavigate('3D');
            }}
            className="flex cursor-pointer flex-col justify-between rounded-2xl border border-[#E4E7EC] bg-white p-4 text-left shadow-xs transition hover:border-[#86EFAC] hover:bg-[#FCFFFD]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#475467]">Kapasitas Rak Terisi</span>
              <span className="rounded-full bg-[#ECFDF3] px-2 py-0.5 text-xs font-semibold text-[#15803D] tabular-nums">
                {fillPct}%
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-[#101828] tabular-nums">
                {rackFilledCount}
              </span>
              <span className="text-sm text-[#667085] tabular-nums">/ {rackCapacity} palet</span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EAECF0]">
              <div
                className="h-full rounded-full bg-[#15803D] transition-all"
                style={{ width: `${fillPct}%` }}
              />
            </div>
            <div className="mt-2 flex items-center gap-3 text-xs text-[#475467] tabular-nums">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#16A34A]" />
                Rilis: <strong className="text-[#101828]">{releaseCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#EA580C]" />
                Karantina: <strong className="text-[#101828]">{quarantineCount}</strong>
              </span>
            </div>
          </button>

          {/* Kartu 2: Area Transit */}
          <button
            type="button"
            onClick={() => {
              if (allowedSet.has('STAGING')) onNavigate('STAGING');
              else if (allowedSet.has('SHUFFLE')) onNavigate('SHUFFLE');
            }}
            className="flex cursor-pointer flex-col justify-between rounded-2xl border border-[#E4E7EC] bg-white p-4 text-left shadow-xs transition hover:border-[#FDBA74] hover:bg-[#FFFDF9]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#475467]">Barang di Area Transit</span>
              <span className="rounded-full bg-[#FFF7ED] px-2 py-0.5 text-xs font-semibold text-[#C2410C]">
                Staging
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-[#101828] tabular-nums">
                {stagingBatchCount}
              </span>
              <span className="text-sm text-[#667085] tabular-nums">
                batch ({stagingPalletCount} palet)
              </span>
            </div>
            <p className="mt-2 mb-0 text-xs text-[#667085]">
              {stagingBatchCount > 0
                ? 'Barang siap dimuat ke mobil atau dibersihkan bila sudah berangkat.'
                : 'Area transit sedang kosong dan bersih.'}
            </p>
          </button>

          {/* Kartu 3: Antrean Permintaan Turun */}
          <button
            type="button"
            onClick={() => {
              if (allowedSet.has('SHUFFLE')) onNavigate('SHUFFLE');
              else if (allowedSet.has('EYE')) onNavigate('EYE');
            }}
            className="flex cursor-pointer flex-col justify-between rounded-2xl border border-[#E4E7EC] bg-white p-4 text-left shadow-xs transition hover:border-[#C4B5FD] hover:bg-[#FDFBFF]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#475467]">Permintaan Turun Batch</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  totalPullReqs > 0
                    ? 'bg-[#FEF3C7] text-[#B45309]'
                    : 'bg-[#F2F4F7] text-[#475467]'
                }`}
              >
                {totalPullReqs > 0 ? 'Perlu Diturunkan' : 'Tidak Ada'}
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-[#101828] tabular-nums">
                {totalPullReqs}
              </span>
              <span className="text-sm text-[#667085]">antrean aktif</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475467] tabular-nums">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                Admin: <strong className="text-[#101828]">{pendingAdminReqCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
                SPV/QA: <strong className="text-[#101828]">{pendingSpvReqCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#7C3AED]" />
                Operator: <strong className="text-[#101828]">{pendingOpReqCount}</strong>
              </span>
            </div>
          </button>
        </section>

        {/* ALUR PENGIRIMAN BERURUTAN (VISUAL MENTAL MODEL 1 -> 5) */}
        {hasAnyDeliveryMenu && (
          <section className="rounded-2xl border border-[#E4E7EC] bg-white p-5 shadow-xs">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="m-0 text-sm font-semibold text-[#101828]">
                  Alur Pengiriman Harian (Urutan Kerja)
                </h2>
                <p className="mt-0.5 mb-0 text-xs text-[#667085]">
                  Ikuti urutan langkah 1 sampai 6 dari penyiapan barang sampai Surat Jalan.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {DELIVERY_PIPELINE.map((tabId, idx) => {
                const meta = ALL_MENU_OPTIONS.find((m) => m.id === tabId)!;
                const canAccess = allowedSet.has(tabId);
                return (
                  <button
                    key={tabId}
                    type="button"
                    disabled={!canAccess}
                    onClick={() => canAccess && onNavigate(tabId)}
                    className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition ${
                      canAccess
                        ? 'cursor-pointer border-[#E4E7EC] bg-[#F9FAFB] hover:border-[#15803D] hover:bg-[#ECFDF3]/50'
                        : 'cursor-not-allowed border-dashed border-[#EAECF0] bg-[#FCFCFD] opacity-55'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                          canAccess
                            ? 'bg-[#15803D] text-white'
                            : 'bg-[#EAECF0] text-[#667085]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      {!canAccess && (
                        <span className="text-[11px] font-medium text-[#667085]">
                          Tim lain
                        </span>
                      )}
                    </div>
                    <div className="mt-2.5">
                      <div className="text-sm font-semibold text-[#101828]">{meta.label}</div>
                      <p className="mt-1 mb-0 text-xs leading-relaxed text-[#475467]">
                        {meta.hint.replace(/^Langkah \d+:\s*/, '')}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* DAFTAR MENU TERKELOMPOK SESUAI PERAN */}
        <section className="space-y-5">
          {groupedMenus.map(({ group, items }) => (
            <div key={group}>
              <div className="mb-2.5 flex items-center gap-2">
                <h2 className="m-0 text-sm font-semibold text-[#101828]">{group}</h2>
                <span className="text-xs text-[#667085]">({items.length})</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => {
                  const badgeCount =
                    item.id === 'STAGING'
                      ? stagingBatchCount
                      : item.id === 'CHAT'
                      ? unreadChatCount
                      : item.id === 'SHUFFLE' || item.id === 'EYE'
                      ? totalPullReqs
                      : 0;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.id)}
                      className="group flex min-h-[84px] cursor-pointer items-start gap-3.5 rounded-2xl border border-[#E4E7EC] bg-white p-4 text-left shadow-xs transition hover:border-[#15803D] hover:shadow-sm"
                    >
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition group-hover:scale-105 ${getGroupBadgeStyle(
                          group
                        )}`}
                      >
                        {renderMenuIcon(item.id)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[#101828] group-hover:text-[#15803D]">
                            {item.stepNo ? `${item.stepNo}. ` : ''}
                            {item.label}
                          </span>
                          {badgeCount > 0 && (
                            <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-xs font-semibold text-[#B45309] tabular-nums">
                              {badgeCount > 99 ? '99+' : badgeCount}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 mb-0 text-xs leading-relaxed text-[#475467]">
                          {item.hint.replace(/^Langkah \d+:\s*/, '')}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
