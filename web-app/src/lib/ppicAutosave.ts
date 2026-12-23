export type SplitDcKey = 'DC1' | 'DC2' | 'DC3' | 'STUFFING';

export const SPLIT_DCS: Array<{ key: SplitDcKey; label: string; short: string }> = [
  { key: 'DC1', label: 'DC 1 (JKT)', short: 'DC1' },
  { key: 'DC2', label: 'DC 2 (SBY)', short: 'DC2' },
  { key: 'DC3', label: 'DC 3 (CKR)', short: 'DC3' },
  { key: 'STUFFING', label: 'DD / STF', short: 'DD/STF' },
];

export type DcStringMap = Record<SplitDcKey, string>;
export type DcNumberMap = Record<SplitDcKey, number>;

export interface PpicLedgerInsertPayload {
  entry_date: string;
  destination: SplitDcKey;
  product_code: string;
  product_name: string;
  entry_type: 'ALLOCATE' | 'ADJUST';
  delta_ib: number;
  delta_batches: number;
  notes: string;
  created_by: string;
  created_by_id: string | null;
}

export function compareProductCodeAZ(a: string, b: string): number {
  return String(a || '').localeCompare(String(b || ''), 'en', {
    sensitivity: 'base',
    numeric: true,
  });
}

export function compareBatchRowAZ(
  a: { productCode: string; batchId: string },
  b: { productCode: string; batchId: string }
): number {
  const prodCmp = compareProductCodeAZ(a.productCode, b.productCode);
  if (prodCmp !== 0) return prodCmp;
  return compareProductCodeAZ(a.batchId, b.batchId);
}

export function computeBatchDcSwitchDeltas(params: {
  entryDate: string;
  productCode: string;
  productName: string;
  batchId: string;
  batchIb: number;
  prevDc: SplitDcKey | null;
  nextDc: SplitDcKey | null;
  baselineIb: DcNumberMap;
  baselineBatches: DcNumberMap;
  createdBy: string;
  createdById: string | null;
}): {
  inserts: Array<PpicLedgerInsertPayload & { ref_doc_code: string }>;
  nextBaselineIb: DcNumberMap;
  nextBaselineBatches: DcNumberMap;
} {
  const qtyIb = Math.max(0, Math.round(params.batchIb || 0));
  const nextBaselineIb: DcNumberMap = { ...params.baselineIb };
  const nextBaselineBatches: DcNumberMap = { ...params.baselineBatches };
  const inserts: Array<PpicLedgerInsertPayload & { ref_doc_code: string }> = [];

  if (params.prevDc === params.nextDc || qtyIb <= 0) {
    return { inserts, nextBaselineIb, nextBaselineBatches };
  }

  if (params.prevDc) {
    const prevBaseIb = Math.max(0, Math.round(nextBaselineIb[params.prevDc] || 0));
    const prevBaseBatches = Math.max(0, Math.round(nextBaselineBatches[params.prevDc] || 0));
    const deductIb = Math.min(qtyIb, prevBaseIb);
    const deductBatches = Math.min(1, prevBaseBatches);
    if (deductIb > 0 || deductBatches > 0) {
      nextBaselineIb[params.prevDc] = Math.max(0, prevBaseIb - deductIb);
      nextBaselineBatches[params.prevDc] = Math.max(0, prevBaseBatches - deductBatches);
      inserts.push({
        entry_date: params.entryDate,
        destination: params.prevDc,
        product_code: params.productCode,
        product_name: params.productName,
        entry_type: 'ADJUST',
        delta_ib: -deductIb,
        delta_batches: -deductBatches,
        ref_doc_code: params.batchId,
        notes: params.nextDc
          ? `Pindah batch ${params.batchId}: ${params.prevDc} -> ${params.nextDc}`
          : `Batal alokasi batch ${params.batchId} dari ${params.prevDc}`,
        created_by: params.createdBy || 'PPIC',
        created_by_id: params.createdById || null,
      });
    }
  }

  if (params.nextDc) {
    const prevTargetIb = Math.max(0, Math.round(nextBaselineIb[params.nextDc] || 0));
    const prevTargetBatches = Math.max(0, Math.round(nextBaselineBatches[params.nextDc] || 0));
    nextBaselineIb[params.nextDc] = prevTargetIb + qtyIb;
    nextBaselineBatches[params.nextDc] = prevTargetBatches + 1;
    inserts.push({
      entry_date: params.entryDate,
      destination: params.nextDc,
      product_code: params.productCode,
      product_name: params.productName,
      entry_type: 'ALLOCATE',
      delta_ib: qtyIb,
      delta_batches: 1,
      ref_doc_code: params.batchId,
      notes: `Alokasi batch ${params.batchId} -> ${params.nextDc} (${qtyIb.toLocaleString('id-ID')} IB)`,
      created_by: params.createdBy || 'PPIC',
      created_by_id: params.createdById || null,
    });
  }

  return { inserts, nextBaselineIb, nextBaselineBatches };
}

export function parseIbDraft(raw: string | number | undefined | null): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

export function buildDraftFromBaseline(baseline: DcNumberMap): DcStringMap {
  return {
    DC1: baseline.DC1 > 0 ? String(baseline.DC1) : '',
    DC2: baseline.DC2 > 0 ? String(baseline.DC2) : '',
    DC3: baseline.DC3 > 0 ? String(baseline.DC3) : '',
    STUFFING: baseline.STUFFING > 0 ? String(baseline.STUFFING) : '',
  };
}

export function hasPendingDraftChanges(
  draft: Partial<DcStringMap> | undefined,
  baseline: DcNumberMap
): boolean {
  if (!draft) return false;
  return SPLIT_DCS.some(({ key }) => {
    if (draft[key] === undefined) return false;
    return parseIbDraft(draft[key]) !== Math.max(0, Math.round(baseline[key] || 0));
  });
}

export function computePpicAllocationDeltas(params: {
  entryDate: string;
  productCode: string;
  productName: string;
  avgIbPerBatch: number;
  draft: Partial<DcStringMap>;
  baselineIb: DcNumberMap;
  baselineBatches: DcNumberMap;
  createdBy: string;
  createdById: string | null;
}): {
  inserts: PpicLedgerInsertPayload[];
  nextBaselineIb: DcNumberMap;
  nextBaselineBatches: DcNumberMap;
  primaryDc: SplitDcKey | null;
  totalTargetIb: number;
} {
  const inserts: PpicLedgerInsertPayload[] = [];
  const nextBaselineIb: DcNumberMap = { ...params.baselineIb };
  const nextBaselineBatches: DcNumberMap = { ...params.baselineBatches };

  let primaryDc: SplitDcKey | null = null;
  let primaryVal = 0;
  let totalTargetIb = 0;

  for (const { key: dc } of SPLIT_DCS) {
    const prevTodayIb = Math.max(0, Math.round(params.baselineIb[dc] || 0));
    const targetTodayIb =
      params.draft[dc] !== undefined ? parseIbDraft(params.draft[dc]) : prevTodayIb;
    totalTargetIb += targetTodayIb;

    if (targetTodayIb > primaryVal) {
      primaryVal = targetTodayIb;
      primaryDc = dc;
    }

    const diffIb = targetTodayIb - prevTodayIb;
    nextBaselineIb[dc] = targetTodayIb;

    if (diffIb === 0) continue;

    const targetBatches =
      targetTodayIb <= 0
        ? 0
        : params.avgIbPerBatch > 0
        ? Math.max(1, Math.round(targetTodayIb / params.avgIbPerBatch))
        : 1;
    const prevBatches = Math.max(0, Math.round(params.baselineBatches[dc] || 0));
    const diffBatches = targetBatches - prevBatches;
    nextBaselineBatches[dc] = targetBatches;

    inserts.push({
      entry_date: params.entryDate,
      destination: dc,
      product_code: params.productCode,
      product_name: params.productName,
      entry_type: diffIb > 0 ? 'ALLOCATE' : 'ADJUST',
      delta_ib: diffIb,
      delta_batches: diffBatches,
      notes: `Pecah alokasi ${dc}: ${targetTodayIb.toLocaleString('id-ID')} IB`,
      created_by: params.createdBy || 'PPIC',
      created_by_id: params.createdById || null,
    });
  }

  return {
    inserts,
    nextBaselineIb,
    nextBaselineBatches,
    primaryDc,
    totalTargetIb,
  };
}

const STORAGE_PREFIX = 'rackradar_ppic_drafts_v1:';

export function readPpicDraftStorage(dateIso: string): Record<string, DcStringMap> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${dateIso}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, DcStringMap>;
  } catch {
    return {};
  }
}

export function writePpicDraftStorage(
  dateIso: string,
  drafts: Record<string, DcStringMap>
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${STORAGE_PREFIX}${dateIso}`;
    if (Object.keys(drafts).length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(drafts));
    }
  } catch {
    // Abaikan quota / private mode
  }
}

export function removePpicDraftKeyFromStorage(dateIso: string, productCode: string): void {
  if (typeof window === 'undefined') return;
  const current = readPpicDraftStorage(dateIso);
  if (!(productCode in current)) return;
  delete current[productCode];
  writePpicDraftStorage(dateIso, current);
}
