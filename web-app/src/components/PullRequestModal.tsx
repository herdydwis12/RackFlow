'use client';

import React, { useState, useEffect } from 'react';
import type { PullRequestItem } from './MuatModule';
import {
  getPullRequestTheme,
  PULL_REQUEST_THEMES,
  type PullRequestRoleKind,
} from '@/lib/pullRequestStyle';

export const SPV_REASON_CATEGORIES = [
  'Sampling QA',
  'Inspeksi / Re-check',
  'Re-pack / Label Ulang',
  'Kebutuhan Produksi',
  'Retur / Hold',
  'Lainnya',
] as const;

export const ADMIN_REASON_CATEGORIES = [
  'Keperluan Admin',
  'Permintaan Ekspedisi',
  'Cek Fisik / Opname',
  'Sample / Marketing',
  'Perubahan Alokasi',
  'Lainnya',
] as const;

export const SPV_DEPARTMENTS = ['SPV', 'QA', 'PROD'] as const;
export const ALL_REQUEST_DEPARTMENTS = ['ADMIN', 'SPV', 'QA', 'PROD'] as const;
export type SpvDept = (typeof ALL_REQUEST_DEPARTMENTS)[number];

export type BatchDestinationOption = 'DC1' | 'DC2' | 'DC3' | 'DD' | 'STUFFING' | '-';

export const BATCH_DC_OPTIONS: readonly BatchDestinationOption[] = [
  'DC1',
  'DC2',
  'DC3',
  'DD',
  'STUFFING',
  '-',
];

export interface PullRequestTargetInfo {
  batch_id: string;
  product_code: string;
  rack_location: string;
  destination: string;
  status?: string;
  isHold?: boolean;
  holdReason?: string;
  initialTab?: 'dc_hold' | 'request';
}

interface PullRequestModalProps {
  target: PullRequestTargetInfo | null;
  existingRequest?: PullRequestItem | null;
  defaultRequesterName?: string;
  userRole?: string;
  canEditDc?: boolean;
  canHold?: boolean;
  canRequest?: boolean;
  ppicAllocationByDcProd?: Record<string, Record<string, { batches: number; ib: number }>>;
  onSaveDestination?: (batchId: string, nextDest: BatchDestinationOption) => void;
  onToggleHold?: (batchId: string, nextHold: boolean, reason?: string) => void;
  onClose: () => void;
  onSubmit: (payload: {
    batch_id: string;
    product_code: string;
    rack_location: string;
    destination: string;
    requester_name: string;
    requester_dept: SpvDept;
    request_source_role: 'admin' | 'spv_qa_prod';
    reason_category: string;
    reason_detail: string;
  }) => void;
  onCancelRequest?: (batchId: string) => void;
}

const LAST_NAME_KEY = 'rackradar_spv_requester_name_v1';
const LAST_DEPT_KEY = 'rackradar_spv_requester_dept_v1';

export default function PullRequestModal({
  target,
  existingRequest,
  defaultRequesterName = '',
  userRole = 'spv_qa_prod',
  canEditDc = false,
  canHold = false,
  canRequest = true,
  ppicAllocationByDcProd,
  onSaveDestination,
  onToggleHold,
  onClose,
  onSubmit,
  onCancelRequest,
}: PullRequestModalProps) {
  const normalizedRole = String(userRole || '').toLowerCase();
  const isAdminAccount = normalizedRole === 'admin';
  const isSpvQaProdRole =
    normalizedRole === 'spv_qa_prod' ||
    normalizedRole === 'spv' ||
    normalizedRole === 'qa' ||
    normalizedRole === 'prod';

  // Role guard di UI: akun SPV/QA/PROD tidak pernah melihat kontrol Ubah DC atau Hold
  const allowEditDc = !isSpvQaProdRole && canEditDc && Boolean(onSaveDestination);
  const allowHold = isAdminAccount && canHold && Boolean(onToggleHold);
  const showDcHoldTab = allowEditDc || allowHold;
  const showRequestTab = Boolean(canRequest);
  const showTabSwitcher = showDcHoldTab && showRequestTab;

  const availableDepts: readonly SpvDept[] = isAdminAccount
    ? ALL_REQUEST_DEPARTMENTS
    : SPV_DEPARTMENTS;

  const [activeSection, setActiveSection] = useState<'dc_hold' | 'request'>('request');
  const [holdReasonDraft, setHoldReasonDraft] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [requesterDept, setRequesterDept] = useState<SpvDept>(isAdminAccount ? 'ADMIN' : 'QA');
  const [reasonCategory, setReasonCategory] = useState<string>(
    isAdminAccount ? ADMIN_REASON_CATEGORIES[0] : SPV_REASON_CATEGORIES[0]
  );
  const [reasonDetail, setReasonDetail] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const isAdminSelected = requesterDept === 'ADMIN';
  const activeReasons = isAdminSelected ? ADMIN_REASON_CATEGORIES : SPV_REASON_CATEGORIES;
  const activeRoleKind: PullRequestRoleKind = isAdminSelected ? 'admin' : 'spv_qa_prod';
  const modalTheme = PULL_REQUEST_THEMES[activeRoleKind];

  useEffect(() => {
    if (!target) return;
    setFormError(null);
    setReasonDetail('');
    setHoldReasonDraft(String(target.holdReason || ''));

    if (target.initialTab === 'dc_hold' && showDcHoldTab) {
      setActiveSection('dc_hold');
    } else if (target.initialTab === 'request' && showRequestTab) {
      setActiveSection('request');
    } else if (!showDcHoldTab) {
      setActiveSection('request');
    } else if (!showRequestTab) {
      setActiveSection('dc_hold');
    } else {
      setActiveSection(existingRequest ? 'request' : 'dc_hold');
    }

    if (isAdminAccount) {
      setRequesterDept('ADMIN');
      setReasonCategory(ADMIN_REASON_CATEGORIES[0]);
      setRequesterName(defaultRequesterName || '');
      return;
    }

    setReasonCategory(SPV_REASON_CATEGORIES[0]);
    if (typeof window !== 'undefined') {
      const savedName = window.localStorage.getItem(LAST_NAME_KEY);
      const savedDept = window.localStorage.getItem(LAST_DEPT_KEY) as SpvDept | null;
      setRequesterName(savedName || defaultRequesterName || '');
      if (savedDept && (SPV_DEPARTMENTS as readonly string[]).includes(savedDept)) {
        setRequesterDept(savedDept);
      } else {
        setRequesterDept('QA');
      }
    } else {
      setRequesterName(defaultRequesterName || '');
      setRequesterDept('QA');
    }
  }, [target, defaultRequesterName, isAdminAccount, showDcHoldTab, showRequestTab, existingRequest]);

  useEffect(() => {
    if (!target) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [target, onClose]);

  if (!target || (!showDcHoldTab && !showRequestTab)) return null;

  const effectiveSection: 'dc_hold' | 'request' =
    activeSection === 'dc_hold' && showDcHoldTab
      ? 'dc_hold'
      : showRequestTab
      ? 'request'
      : 'dc_hold';

  const existingTheme = existingRequest ? getPullRequestTheme(existingRequest) : null;

  const handleSelectDept = (dept: SpvDept) => {
    setRequesterDept(dept);
    setFormError(null);
    const nextList = dept === 'ADMIN' ? ADMIN_REASON_CATEGORIES : SPV_REASON_CATEGORIES;
    if (!(nextList as readonly string[]).includes(reasonCategory)) {
      setReasonCategory(nextList[0]);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = requesterName.trim();
    const cleanDetail = reasonDetail.trim();
    if (!cleanName) {
      setFormError('Nama peminta wajib diisi.');
      return;
    }
    if (reasonCategory === 'Lainnya' && !cleanDetail) {
      setFormError('Tuliskan alasan spesifik untuk kategori Lainnya.');
      return;
    }

    if (typeof window !== 'undefined' && !isAdminAccount) {
      window.localStorage.setItem(LAST_NAME_KEY, cleanName);
      window.localStorage.setItem(LAST_DEPT_KEY, requesterDept);
    }

    onSubmit({
      batch_id: target.batch_id,
      product_code: target.product_code,
      rack_location: target.rack_location,
      destination: target.destination || '-',
      requester_name: cleanName,
      requester_dept: requesterDept,
      request_source_role: requesterDept === 'ADMIN' ? 'admin' : 'spv_qa_prod',
      reason_category: reasonCategory,
      reason_detail: cleanDetail,
    });
    onClose();
  };

  const isDcSection = effectiveSection === 'dc_hold';
  const headerBg = isDcSection ? '#101828' : isAdminSelected ? '#B45309' : '#1D4ED8';
  const headerIconBg = isDcSection ? '#344054' : isAdminSelected ? '#F59E0B' : '#3B82F6';
  const infoBg = isDcSection ? '#F8FAFC' : isAdminSelected ? '#FFFBEB' : '#EFF6FF';
  const infoBorder = isDcSection ? '#E4E7EC' : isAdminSelected ? '#FDE68A' : '#BFDBFE';
  const infoSubText = isDcSection ? '#475467' : isAdminSelected ? '#92400E' : '#1E40AF';

  const modalTitle = isDcSection
    ? allowHold
      ? 'Atur DC & Hold Batch'
      : 'Ubah Tujuan DC Batch'
    : isAdminSelected
    ? 'Request Turun Admin (Bintang Emas)'
    : 'Request Turun SPV / QA / PROD (Bintang Biru)';

  const ppicSummaryEntries =
    target.product_code && ppicAllocationByDcProd
      ? (['DC1', 'DC2', 'DC3', 'DD', 'STUFFING'] as const)
          .map((dc) => {
            const v = ppicAllocationByDcProd[dc]?.[target.product_code];
            return { dc, batches: v?.batches || 0, ib: v?.ib || 0 };
          })
          .filter((x) => x.batches > 0 || x.ib > 0)
      : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Tutup jendela aksi batch"
        onClick={onClose}
        className="fixed inset-0 bg-black/50"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pull-req-modal-title"
        className="relative z-10 flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white shadow-2xl"
      >
        {/* Header Dinamis */}
        <div
          className="flex shrink-0 items-center justify-between px-4 py-3 text-white"
          style={{ backgroundColor: headerBg }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white"
              style={{ backgroundColor: headerIconBg }}
            >
              {isDcSection ? (
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h10M4 18h16" />
                </svg>
              ) : (
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                  <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                </svg>
              )}
            </span>
            <h2 id="pull-req-modal-title" className="m-0 truncate text-sm font-bold">
              {modalTitle}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Tutup"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-xs font-bold text-white/85 hover:bg-white/15"
          >
            ✕
          </button>
        </div>

        {/* Info Batch Terpilih */}
        <div
          className="shrink-0 border-b px-4 py-3"
          style={{ backgroundColor: infoBg, borderColor: infoBorder }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate font-mono text-base font-bold text-[#101828]">
                {target.batch_id}
              </div>
              <div className="text-xs font-semibold" style={{ color: infoSubText }}>
                Lokasi: {target.rack_location} · DC: {target.destination || '-'}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {target.isHold && (
                <span className="rounded-md bg-[#DC2626] px-2 py-0.5 text-[10px] font-black text-white uppercase">
                  HOLD
                </span>
              )}
              {target.status && (
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                    String(target.status).toLowerCase() === 'quarantine'
                      ? 'bg-[#EA580C] text-white'
                      : 'bg-[#15803D] text-white'
                  }`}
                >
                  {target.status}
                </span>
              )}
            </div>
          </div>

          {/* Switcher Tab (Hanya muncul bila akun punya izin DC/Hold SEKALIGUS Request Turun, misal Admin) */}
          {showTabSwitcher && (
            <div
              role="tablist"
              aria-label="Pilih jenis aksi batch"
              className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-[#D0D5DD] bg-white p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveSection === 'dc_hold'}
                onClick={() => setActiveSection('dc_hold')}
                className={`flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition ${
                  effectiveSection === 'dc_hold'
                    ? 'bg-[#101828] text-white shadow-xs'
                    : 'text-[#475467] hover:bg-[#F2F4F7] hover:text-[#101828]'
                }`}
              >
                <span>{allowHold ? 'DC & Hold' : 'Ubah DC'}</span>
                {target.isHold && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full bg-[#EF4444]"
                  />
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveSection === 'request'}
                onClick={() => setActiveSection('request')}
                className={`flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition ${
                  effectiveSection === 'request'
                    ? isAdminAccount
                      ? 'bg-[#B45309] text-white shadow-xs'
                      : 'bg-[#1D4ED8] text-white shadow-xs'
                    : 'text-[#475467] hover:bg-[#F2F4F7] hover:text-[#101828]'
                }`}
              >
                <span>Request Turun</span>
                {existingRequest && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full bg-[#F59E0B]"
                  />
                )}
              </button>
            </div>
          )}
        </div>

        {/* Body (Scrollable bila layar HP pendek) */}
        <div className="overflow-y-auto">
          {effectiveSection === 'dc_hold' ? (
            <div className="space-y-4 p-4">
              {allowEditDc && onSaveDestination && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#344054]">
                      Pilih Tujuan DC
                    </span>
                    <span className="text-[11px] font-medium text-[#667085]">
                      Saat ini: <b className="text-[#101828]">{target.destination || '-'}</b>
                    </span>
                  </div>

                  {target.product_code && ppicAllocationByDcProd && (
                    <div className="mb-2.5 rounded-xl border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#475467]">
                      Alokasi PPIC aktif ({target.product_code}):{' '}
                      {ppicSummaryEntries.length === 0 ? (
                        <b className="text-[#101828]">Belum ada alokasi</b>
                      ) : (
                        <b className="text-[#101828]">
                          {ppicSummaryEntries
                            .map((e) =>
                              e.ib > 0
                                ? `${e.dc}: ${e.ib.toLocaleString('id-ID')} IB`
                                : `${e.dc}: ${e.batches} bth`
                            )
                            .join(' · ')}
                        </b>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    {BATCH_DC_OPTIONS.map((dcOpt) => {
                      const active =
                        String(target.destination || '-').trim().toUpperCase() === dcOpt;
                      return (
                        <button
                          key={dcOpt}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onSaveDestination(target.batch_id, dcOpt)}
                          className={`min-h-[46px] cursor-pointer rounded-xl border text-xs font-extrabold uppercase transition ${
                            active
                              ? 'border-[#101828] bg-[#101828] text-white shadow-xs'
                              : 'border-[#D0D5DD] bg-white text-[#101828] hover:border-[#15803D] hover:bg-[#ECFDF3] hover:text-[#15803D]'
                          }`}
                        >
                          {dcOpt === '-' ? 'Kosong' : dcOpt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {allowHold && onToggleHold && (
                <div
                  className={
                    allowEditDc ? 'border-t border-[#E4E7EC] pt-3.5' : ''
                  }
                >
                  <div className="mb-2 flex items-center justify-between text-xs font-bold text-[#344054]">
                    <span>Hold Barang di Rak (Admin)</span>
                    {target.isHold && (
                      <span className="rounded-md bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-black text-[#B91C1C]">
                        SEDANG DI-HOLD
                      </span>
                    )}
                  </div>
                  {!target.isHold ? (
                    <div className="flex flex-col gap-2">
                      <input
                        type="text"
                        value={holdReasonDraft}
                        onChange={(e) => setHoldReasonDraft(e.target.value)}
                        placeholder="Alasan hold (opsional, misal cek QA)..."
                        className="h-10 w-full rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs text-[#101828] focus:border-[#DC2626] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onToggleHold(target.batch_id, true, holdReasonDraft)
                        }
                        className="min-h-[44px] w-full cursor-pointer rounded-xl bg-[#DC2626] text-xs font-extrabold text-white uppercase shadow-xs transition hover:bg-[#B91C1C]"
                      >
                        Hold Batch Ini
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {target.holdReason && (
                        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                          Alasan: {target.holdReason}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleHold(target.batch_id, false)}
                        className="min-h-[44px] w-full cursor-pointer rounded-xl bg-[#15803D] text-xs font-extrabold text-white uppercase shadow-xs transition hover:bg-[#166534]"
                      >
                        Lepas Hold (Aktifkan Kembali)
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-4 text-xs font-semibold text-[#344054] hover:bg-[#F9FAFB]"
                >
                  Tutup
                </button>
              </div>
            </div>
          ) : existingRequest && existingTheme ? (
            <div className="space-y-3 p-4">
              <div
                className={`rounded-xl border p-3 text-xs ${existingTheme.rowBorderClass} ${existingTheme.rowBgClass} ${existingTheme.badgeTextClass}`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ fill: existingTheme.starFill }}
                  >
                    <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                  </svg>
                  <span>
                    Sedang dalam antrean ({existingTheme.label} · Bintang {existingTheme.colorName})
                  </span>
                </div>
                <div className="mt-1 font-medium">
                  Atas Nama:{' '}
                  <b>{existingRequest.requester_name || existingRequest.requested_by}</b> (
                  {existingRequest.requester_dept || existingTheme.shortLabel})
                </div>
                <div className="mt-0.5 font-medium">
                  Alasan: <b>{existingRequest.reason_category || 'Muat Pengiriman'}</b>
                  {existingRequest.reason_detail ? ` (${existingRequest.reason_detail})` : ''}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                {onCancelRequest && (
                  <button
                    type="button"
                    onClick={() => {
                      onCancelRequest(target.batch_id);
                      onClose();
                    }}
                    className="min-h-[40px] cursor-pointer rounded-xl border border-[#FDA29B] bg-[#FEF3F2] px-3.5 text-xs font-semibold text-[#B42318] hover:bg-[#FEE4E2]"
                  >
                    Batalkan Request
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] cursor-pointer rounded-xl bg-[#101828] px-4 text-xs font-semibold text-white"
                >
                  Tutup
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleFormSubmit} className="space-y-3.5 p-4">
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FDA29B] bg-[#FEF3F2] px-3 py-2 text-xs font-semibold text-[#B42318]"
                >
                  {formError}
                </div>
              )}

              {/* Bagian / Divisi Peminta */}
              <div>
                <div className="mb-1 text-xs font-semibold text-[#344054]">Bagian / Peminta</div>
                <div
                  className={`grid gap-1.5 ${
                    availableDepts.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
                  }`}
                  role="group"
                  aria-label="Pilih Divisi"
                >
                  {availableDepts.map((dept) => {
                    const active = requesterDept === dept;
                    const deptIsAdmin = dept === 'ADMIN';
                    return (
                      <button
                        key={dept}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSelectDept(dept)}
                        className={`min-h-[38px] cursor-pointer rounded-xl border text-xs font-bold transition ${
                          active
                            ? deptIsAdmin
                              ? 'border-[#D97706] bg-[#D97706] text-white shadow-xs'
                              : 'border-[#2563EB] bg-[#2563EB] text-white shadow-xs'
                            : 'border-[#D0D5DD] bg-white text-[#344054] hover:border-[#98A2B3]'
                        }`}
                      >
                        {dept}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Atas Nama Siapa */}
              <div>
                <label
                  htmlFor="spv-requester-name"
                  className="mb-1 block text-xs font-semibold text-[#344054]"
                >
                  Atas Nama
                </label>
                <input
                  id="spv-requester-name"
                  type="text"
                  required
                  value={requesterName}
                  onChange={(e) => {
                    setRequesterName(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="Contoh: Andi / Budi / Sinta"
                  className="h-10 w-full rounded-xl border border-[#D0D5DD] bg-white px-3 text-sm font-medium text-[#101828] focus:border-[#15803D] focus:outline-none"
                />
              </div>

              {/* Kategori Alasan */}
              <div>
                <div className="mb-1 text-xs font-semibold text-[#344054]">Keperluan / Alasan</div>
                <div className="flex flex-wrap gap-1.5">
                  {activeReasons.map((cat) => {
                    const active = reasonCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setReasonCategory(cat);
                          setFormError(null);
                        }}
                        className={`min-h-[34px] cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          active
                            ? `${modalTheme.pillBorderClass} ${modalTheme.badgeBgClass} ${modalTheme.badgeTextClass}`
                            : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Detail Alasan Tambahan */}
              <div>
                <label
                  htmlFor="spv-reason-detail"
                  className="mb-1 block text-xs font-semibold text-[#344054]"
                >
                  Catatan {reasonCategory === 'Lainnya' ? '(Wajib)' : '(Opsional)'}
                </label>
                <textarea
                  id="spv-reason-detail"
                  rows={2}
                  value={reasonDetail}
                  onChange={(e) => {
                    setReasonDetail(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="Tambahkan detail singkat bila perlu..."
                  className="w-full rounded-xl border border-[#D0D5DD] bg-white px-3 py-2 text-xs text-[#101828] focus:border-[#15803D] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-4 text-xs font-semibold text-[#344054] hover:bg-[#F9FAFB]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className={`min-h-[42px] cursor-pointer rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 ${modalTheme.solidBgClass}`}
                >
                  Kirim Request ({modalTheme.colorName})
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
