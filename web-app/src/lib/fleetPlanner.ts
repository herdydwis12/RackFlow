export type FleetDcKey = 'DC1' | 'DC2' | 'DC3' | 'STUFFING';
export type FleetVehicleType = 'BIGMAMA' | 'CDD' | 'FUSO' | 'BUP';

export interface FleetDcMeta {
  key: FleetDcKey;
  label: string;
  short: string;
  city: string;
  defaultBigmama: boolean;
  defaultBigmamaLabel: string;
}

export const FLEET_DCS: FleetDcMeta[] = [
  {
    key: 'DC1',
    label: 'DC 1 (Jakarta)',
    short: 'DC 1',
    city: 'JAKARTA',
    defaultBigmama: true,
    defaultBigmamaLabel: 'Bigmama 1',
  },
  {
    key: 'DC2',
    label: 'DC 2 (Surabaya)',
    short: 'DC 2',
    city: 'SURABAYA',
    defaultBigmama: false,
    defaultBigmamaLabel: 'Bigmama',
  },
  {
    key: 'DC3',
    label: 'DC 3 (Cikarang)',
    short: 'DC 3',
    city: 'CIKARANG',
    defaultBigmama: true,
    defaultBigmamaLabel: 'Bigmama 2',
  },
  {
    key: 'STUFFING',
    label: 'DD / Stuffing',
    short: 'DD/STF',
    city: 'EXPORT',
    defaultBigmama: false,
    defaultBigmamaLabel: 'Bigmama',
  },
];

export const RENTAL_VEHICLE_SPECS = {
  CDD: { key: 'CDD' as const, label: 'CDD', minM3: 10, maxM3: 15, keepDefaultM3: 14 },
  FUSO: { key: 'FUSO' as const, label: 'FUSO', minM3: 20, maxM3: 25, keepDefaultM3: 24 },
  BUP: { key: 'BUP' as const, label: 'BUP', minM3: 25, maxM3: 35, keepDefaultM3: 32 },
} as const;

export const DEFAULT_BIGMAMA_MAX_PALLETS = 36;

export interface ProductFleetSpec {
  product_code: string;
  product_name: string;
  ib_per_ob: number;
  kubikasi_per_ob: number;
  ib_per_batch: number;
  ib_per_pallet: number;
  ob_per_pallet: number;
  default_ob_per_batch: number;
  bigmama_pallets_per_batch: number;
  default_pallet_qty: number;
}

export interface ProductFleetMetrics {
  qtyIb: number;
  obEquiv: number;
  m3: number;
  batchesEquiv: number;
  bigmamaPallets: number;
  m3PerPallet: number;
  palletSource: 'col_o' | 'col_n' | 'fallback' | 'missing';
  missingKubikasi: boolean;
}

export interface RentalFleetCounts {
  cdd: number;
  fuso: number;
  bup: number;
}

export interface FleetRecommendation {
  counts: RentalFleetCounts;
  status: 'NONE' | 'HOLD' | 'FIT' | 'UNDERLOAD';
  minM3: number;
  maxM3: number;
  fillPct: number;
  note: string;
}

export interface FleetFitEvaluation {
  status: 'NONE' | 'HOLD' | 'FIT' | 'UNDERLOAD' | 'OVERLOAD';
  minM3: number;
  maxM3: number;
  fillPct: number;
  label: string;
}

export interface TruckSlotRecord {
  id: string;
  vehicle_type: FleetVehicleType;
  label: string;
  capacity_m3: number;
  max_pallets: number;
  status: 'PENDING' | 'DONE';
}

export interface KeepItemRecord {
  batch_id?: string | null;
  product_code: string;
  qty_ib: number;
  m3: number;
  pallets?: number;
}

/**
 * Mengagregasi daftar keep_items (mendukung format baru per-batch maupun format lama per-produk)
 * menjadi total qty IB yang di-keep per kode produk.
 */
export function aggregateKeepItemsByProduct(
  items: KeepItemRecord[] | null | undefined
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!Array.isArray(items)) return out;
  for (const it of items) {
    const code = String(it?.product_code || '')
      .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
      .trim()
      .toUpperCase();
    const qty = Math.max(0, Math.round(Number(it?.qty_ib || 0)));
    if (!code || qty <= 0) continue;
    out[code] = (out[code] || 0) + qty;
  }
  return out;
}

export function round3(n: number): number {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

export function normalizeFleetDc(raw: string): FleetDcKey {
  const up = String(raw || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim()
    .toUpperCase();
  if (up === 'DC1' || up === 'DC 1' || up.includes('JAKARTA')) return 'DC1';
  if (up === 'DC2' || up === 'DC 2' || up.includes('SURABAYA')) return 'DC2';
  if (up === 'DC3' || up === 'DC 3' || up.includes('CIKARANG')) return 'DC3';
  return 'STUFFING';
}

export function computeProductFleetMetrics(
  qtyIb: number,
  spec?: Partial<ProductFleetSpec> | null
): ProductFleetMetrics {
  const safeIb = Math.max(0, Number(qtyIb) || 0);
  const ibPerOb = Math.max(0, Number(spec?.ib_per_ob) || 0);
  const kubikasiPerOb = Math.max(0, Number(spec?.kubikasi_per_ob) || 0);
  const ibPerBatchColL = Math.max(0, Number(spec?.ib_per_batch) || 0);
  const defaultObPerBatch = Math.max(0, Number(spec?.default_ob_per_batch) || 0);
  const ibPerPallet = Math.max(0, Number(spec?.ib_per_pallet) || 0);
  const obPerPallet = Math.max(0, Number(spec?.ob_per_pallet) || 0);
  const bigmamaColO = Math.max(0, Number(spec?.bigmama_pallets_per_batch) || 0);
  const defaultPalletQty = Math.max(0, Number(spec?.default_pallet_qty) || 0);

  const obEquiv = ibPerOb > 0 ? safeIb / ibPerOb : 0;
  const m3 = round3(obEquiv * kubikasiPerOb);
  const missingKubikasi = safeIb > 0 && (ibPerOb <= 0 || kubikasiPerOb <= 0);

  const effectiveIbPerBatch =
    ibPerBatchColL > 0
      ? ibPerBatchColL
      : defaultObPerBatch > 0 && ibPerOb > 0
      ? defaultObPerBatch * ibPerOb
      : 0;
  const batchesEquiv = effectiveIbPerBatch > 0 ? safeIb / effectiveIbPerBatch : 0;

  let bigmamaPallets = 0;
  let palletSource: ProductFleetMetrics['palletSource'] = 'missing';

  if (safeIb <= 0) {
    palletSource = bigmamaColO > 0 ? 'col_o' : ibPerPallet > 0 ? 'col_n' : 'fallback';
  } else if (bigmamaColO > 0 && batchesEquiv > 0) {
    // Master Kode Kolom O: jumlah pallet Bigmama per batch (misal 4 plt/batch)
    bigmamaPallets = Math.max(1, Math.ceil(batchesEquiv * bigmamaColO - 1e-9));
    palletSource = 'col_o';
  } else if (ibPerPallet > 0) {
    bigmamaPallets = Math.max(1, Math.ceil(safeIb / ibPerPallet - 1e-9));
    palletSource = 'col_n';
  } else if (obPerPallet > 0 && ibPerOb > 0) {
    bigmamaPallets = Math.max(1, Math.ceil(safeIb / (obPerPallet * ibPerOb) - 1e-9));
    palletSource = 'fallback';
  } else if (defaultPalletQty > 0 && batchesEquiv > 0) {
    bigmamaPallets = Math.max(1, Math.ceil(batchesEquiv * defaultPalletQty - 1e-9));
    palletSource = 'fallback';
  }

  const m3PerPallet = bigmamaPallets > 0 ? m3 / bigmamaPallets : 0;

  return {
    qtyIb: safeIb,
    obEquiv: round3(obEquiv),
    m3,
    batchesEquiv: round3(batchesEquiv),
    bigmamaPallets,
    m3PerPallet: round3(m3PerPallet),
    palletSource,
    missingKubikasi,
  };
}

export interface BigmamaCandidate {
  productCode: string;
  tomorrowPallets: number;
  tomorrowM3: number;
}

/**
 * Mengisi kuota pallet Bigmama (default 36 pallet) dengan memprioritaskan produk
 * yang m3 per pallet-nya paling besar agar sisa kubikasi sewaan paling kecil.
 */
export function autoAssignBigmama(
  candidates: BigmamaCandidate[],
  maxPallets = DEFAULT_BIGMAMA_MAX_PALLETS
): Record<string, number> {
  const limit = Math.max(0, Math.floor(Number(maxPallets) || 0));
  if (limit === 0) return {};

  const sorted = [...candidates]
    .filter((c) => c.tomorrowPallets > 0)
    .sort((a, b) => {
      const aDensity = a.tomorrowPallets > 0 ? a.tomorrowM3 / a.tomorrowPallets : 0;
      const bDensity = b.tomorrowPallets > 0 ? b.tomorrowM3 / b.tomorrowPallets : 0;
      if (Math.abs(bDensity - aDensity) > 1e-6) return bDensity - aDensity;
      if (b.tomorrowPallets !== a.tomorrowPallets) return b.tomorrowPallets - a.tomorrowPallets;
      return a.productCode.localeCompare(b.productCode);
    });

  const assigned: Record<string, number> = {};
  let remaining = limit;

  for (const item of sorted) {
    if (remaining <= 0) break;
    const take = Math.min(item.tomorrowPallets, remaining);
    if (take > 0) {
      assigned[item.productCode] = take;
      remaining -= take;
    }
  }

  return assigned;
}

/**
 * Memecah sisa kubikasi sewaan (m3) menjadi kombinasi CDD (10-15), FUSO (20-25), BUP (25-35).
 * Prioritas: jumlah mobil paling sedikit -> paling tidak longgar (underload) -> sisa ruang terkecil.
 */
export function recommendRentalFleet(rentalM3: number): FleetRecommendation {
  const target = Math.max(0, round3(rentalM3));

  if (target <= 0.01) {
    return {
      counts: { cdd: 0, fuso: 0, bup: 0 },
      status: 'NONE',
      minM3: 0,
      maxM3: 0,
      fillPct: 0,
      note: 'Tidak perlu mobil sewa tambahan.',
    };
  }

  if (target < RENTAL_VEHICLE_SPECS.CDD.minM3) {
    return {
      counts: { cdd: 0, fuso: 0, bup: 0 },
      status: 'HOLD',
      minM3: 0,
      maxM3: 0,
      fillPct: 0,
      note: `Sisa ${target.toFixed(1)} m3 di bawah minimal CDD (10 m3). Tahan besok atau tambah 1 CDD manual.`,
    };
  }

  // Untuk volume sangat besar (>105 m3), kupas kelipatan BUP 35 m3 dulu agar pencarian tetap O(1).
  let baseBup = 0;
  let rem = target;
  if (rem > 105) {
    baseBup = Math.floor((rem - 70) / 35);
    rem = round3(rem - baseBup * 35);
  }

  const maxB = Math.ceil(rem / 35) + 1;
  const maxF = Math.ceil(rem / 25) + 1;
  const maxC = Math.ceil(rem / 15) + 1;

  let best: {
    b: number;
    f: number;
    c: number;
    trucks: number;
    underload: number;
    waste: number;
  } | null = null;

  for (let b = 0; b <= maxB; b++) {
    for (let f = 0; f <= maxF; f++) {
      for (let c = 0; c <= maxC; c++) {
        const trucks = b + f + c;
        if (trucks === 0) continue;
        const maxCap = b * 35 + f * 25 + c * 15;
        if (maxCap + 1e-6 < rem) continue;

        const minCap = b * 25 + f * 20 + c * 10;
        const underload = rem < minCap ? round3(minCap - rem) : 0;
        const waste = round3(maxCap - rem);

        const isBetter =
          !best ||
          trucks < best.trucks ||
          (trucks === best.trucks && underload < best.underload - 1e-6) ||
          (trucks === best.trucks &&
            Math.abs(underload - best.underload) <= 1e-6 &&
            waste < best.waste - 1e-6) ||
          (trucks === best.trucks &&
            Math.abs(underload - best.underload) <= 1e-6 &&
            Math.abs(waste - best.waste) <= 1e-6 &&
            b < best.b);

        if (isBetter) {
          best = { b, f, c, trucks, underload, waste };
        }
      }
    }
  }

  const counts: RentalFleetCounts = {
    bup: baseBup + (best?.b || 0),
    fuso: best?.f || 0,
    cdd: best?.c || 0,
  };
  const minM3 = counts.bup * 25 + counts.fuso * 20 + counts.cdd * 10;
  const maxM3 = counts.bup * 35 + counts.fuso * 25 + counts.cdd * 15;
  const fillPct = maxM3 > 0 ? Math.min(999, Math.round((target / maxM3) * 100)) : 0;
  const isUnderload = target < minM3;

  return {
    counts,
    status: isUnderload ? 'UNDERLOAD' : 'FIT',
    minM3,
    maxM3,
    fillPct,
    note: isUnderload
      ? `Longgar (${target.toFixed(1)} m3 di bawah batas bawah ${minM3} m3). Bisa disesuaikan manual.`
      : `Kapasitas pas (${target.toFixed(1)} dari ${minM3}-${maxM3} m3).`,
  };
}

export function evaluateFleetFit(
  rentalM3: number,
  counts: RentalFleetCounts
): FleetFitEvaluation {
  const vol = Math.max(0, round3(rentalM3));
  const cdd = Math.max(0, Math.floor(counts.cdd || 0));
  const fuso = Math.max(0, Math.floor(counts.fuso || 0));
  const bup = Math.max(0, Math.floor(counts.bup || 0));
  const minM3 = bup * 25 + fuso * 20 + cdd * 10;
  const maxM3 = bup * 35 + fuso * 25 + cdd * 15;

  if (vol <= 0.01 && maxM3 === 0) {
    return { status: 'NONE', minM3: 0, maxM3: 0, fillPct: 0, label: 'Tanpa Sewa' };
  }
  if (maxM3 === 0 && vol > 0.01) {
    if (vol < 10) {
      return { status: 'HOLD', minM3: 0, maxM3: 0, fillPct: 0, label: 'Tahan (<10 m3)' };
    }
    return { status: 'OVERLOAD', minM3: 0, maxM3: 0, fillPct: 999, label: 'Belum Ada Mobil' };
  }

  const fillPct = Math.round((vol / maxM3) * 100);
  if (vol > maxM3 + 0.05) {
    return {
      status: 'OVERLOAD',
      minM3,
      maxM3,
      fillPct,
      label: `Overload (+${(vol - maxM3).toFixed(1)} m3)`,
    };
  }
  if (vol < minM3 - 0.05) {
    return {
      status: 'UNDERLOAD',
      minM3,
      maxM3,
      fillPct,
      label: `Longgar (${fillPct}%)`,
    };
  }
  return {
    status: 'FIT',
    minM3,
    maxM3,
    fillPct,
    label: `Pas (${fillPct}%)`,
  };
}

export function buildTruckSlotsFromCounts(
  dc: FleetDcKey,
  counts: { bigmama: number; cdd: number; fuso: number; bup: number },
  bigmamaMaxPallets = DEFAULT_BIGMAMA_MAX_PALLETS
): TruckSlotRecord[] {
  const dcMeta = FLEET_DCS.find((d) => d.key === dc);
  const dcShort = dcMeta?.short || dc;
  const slots: TruckSlotRecord[] = [];

  for (let i = 1; i <= Math.max(0, counts.bigmama); i++) {
    slots.push({
      id: `${dc}-BM-${i}`,
      vehicle_type: 'BIGMAMA',
      label:
        counts.bigmama === 1 && dcMeta?.defaultBigmama
          ? `${dcMeta.defaultBigmamaLabel} (${dcShort})`
          : `Bigmama #${i} (${dcShort})`,
      capacity_m3: 0,
      max_pallets: bigmamaMaxPallets,
      status: 'PENDING',
    });
  }
  for (let i = 1; i <= Math.max(0, counts.bup); i++) {
    slots.push({
      id: `${dc}-BUP-${i}`,
      vehicle_type: 'BUP',
      label: `BUP #${i} (${dcShort})`,
      capacity_m3: RENTAL_VEHICLE_SPECS.BUP.keepDefaultM3,
      max_pallets: 0,
      status: 'PENDING',
    });
  }
  for (let i = 1; i <= Math.max(0, counts.fuso); i++) {
    slots.push({
      id: `${dc}-FUSO-${i}`,
      vehicle_type: 'FUSO',
      label: `FUSO #${i} (${dcShort})`,
      capacity_m3: RENTAL_VEHICLE_SPECS.FUSO.keepDefaultM3,
      max_pallets: 0,
      status: 'PENDING',
    });
  }
  for (let i = 1; i <= Math.max(0, counts.cdd); i++) {
    slots.push({
      id: `${dc}-CDD-${i}`,
      vehicle_type: 'CDD',
      label: `CDD #${i} (${dcShort})`,
      capacity_m3: RENTAL_VEHICLE_SPECS.CDD.keepDefaultM3,
      max_pallets: 0,
      status: 'PENDING',
    });
  }

  return slots;
}

export function formatFleetSummaryShort(counts: {
  bigmama: number;
  cdd: number;
  fuso: number;
  bup: number;
}): string {
  const parts: string[] = [];
  if (counts.bigmama > 0) parts.push(`${counts.bigmama} Bigmama`);
  if (counts.bup > 0) parts.push(`${counts.bup} BUP`);
  if (counts.fuso > 0) parts.push(`${counts.fuso} FUSO`);
  if (counts.cdd > 0) parts.push(`${counts.cdd} CDD`);
  return parts.length > 0 ? parts.join(' + ') : 'Tidak ada mobil';
}

export interface WhatsAppDcSummary {
  dc: FleetDcKey;
  label: string;
  bigmamaCount: number;
  bigmamaPalletsUsed: number;
  bigmamaMaxPallets: number;
  bigmamaM3: number;
  rentalM3: number;
  counts: RentalFleetCounts;
  notes?: string;
}

export function formatWhatsAppFleetOrder(
  planDateDMY: string,
  summaries: WhatsAppDcSummary[]
): string {
  const lines: string[] = [`*ORDER MOBIL PENGIRIMAN (${planDateDMY})*`, ''];
  let totBm = 0;
  let totBup = 0;
  let totFuso = 0;
  let totCdd = 0;

  for (const s of summaries) {
    const hasAny =
      s.bigmamaCount > 0 || s.counts.bup > 0 || s.counts.fuso > 0 || s.counts.cdd > 0;
    totBm += s.bigmamaCount;
    totBup += s.counts.bup;
    totFuso += s.counts.fuso;
    totCdd += s.counts.cdd;

    const fleetText = formatFleetSummaryShort({
      bigmama: s.bigmamaCount,
      cdd: s.counts.cdd,
      fuso: s.counts.fuso,
      bup: s.counts.bup,
    });

    lines.push(`*${s.label}*: ${fleetText}`);
    if (s.bigmamaCount > 0) {
      lines.push(
        `  - Bigmama: ${s.bigmamaPalletsUsed}/${s.bigmamaMaxPallets} plt (${s.bigmamaM3.toFixed(1)} m3)`
      );
    }
    if (s.rentalM3 > 0.01 || s.counts.bup + s.counts.fuso + s.counts.cdd > 0) {
      lines.push(`  - Sewa: ${s.rentalM3.toFixed(1)} m3`);
    } else if (!hasAny) {
      lines.push('  - Sisa kubikasi: 0 m3');
    }
    if (s.notes?.trim()) {
      lines.push(`  - Catatan: ${s.notes.trim()}`);
    }
  }

  lines.push('');
  lines.push(
    `*TOTAL ARMADA*: ${formatFleetSummaryShort({
      bigmama: totBm,
      bup: totBup,
      fuso: totFuso,
      cdd: totCdd,
    })}`
  );
  lines.push(
    `*TOTAL SEWA*: ${formatFleetSummaryShort({
      bigmama: 0,
      bup: totBup,
      fuso: totFuso,
      cdd: totCdd,
    })}`
  );
  return lines.join('\n');
}
