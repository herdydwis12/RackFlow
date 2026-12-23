import * as XLSX from 'xlsx';

export type DestKey = 'JAKARTA' | 'SURABAYA' | 'CIKARANG' | 'EXPORT';

export type VehicleTypeKey = 'CDD' | 'FUSO' | 'BUP';

export interface VehicleCapacityConfig {
  key: VehicleTypeKey;
  label: string;
  minM3: number;
  maxM3: number;
  rangeText: string;
}

export const VEHICLE_CAPACITY_LIMITS: Record<VehicleTypeKey, VehicleCapacityConfig> = {
  CDD: { key: 'CDD', label: 'CDD', minM3: 10, maxM3: 15, rangeText: '10-15 m3' },
  FUSO: { key: 'FUSO', label: 'FUSO', minM3: 20, maxM3: 25, rangeText: '20-25 m3' },
  BUP: { key: 'BUP', label: 'BUP', minM3: 25, maxM3: 35, rangeText: '25-35 m3' },
};

export const VEHICLE_TYPE_LIST: VehicleCapacityConfig[] = [
  VEHICLE_CAPACITY_LIMITS.CDD,
  VEHICLE_CAPACITY_LIMITS.FUSO,
  VEHICLE_CAPACITY_LIMITS.BUP,
];

export interface DestinationConfig {
  key: DestKey;
  dc: string;
  label: string;
  aliases: string[];
  defaultVehicle: string;
}

export const MUAT_DESTINATIONS: DestinationConfig[] = [
  {
    key: 'JAKARTA',
    dc: 'DC 1',
    label: 'JAKARTA',
    aliases: ['JAKARTA', 'HUB JAKARTA', 'DC1', 'DC 1'],
    defaultVehicle: '',
  },
  {
    key: 'SURABAYA',
    dc: 'DC 2',
    label: 'SURABAYA',
    aliases: ['SURABAYA', 'HUB SURABAYA', 'DC2', 'DC 2'],
    defaultVehicle: '',
  },
  {
    key: 'CIKARANG',
    dc: 'DC 3',
    label: 'CIKARANG',
    aliases: ['CIKARANG', 'HUB CIKARANG', 'DC3', 'DC 3'],
    defaultVehicle: '',
  },
  {
    key: 'EXPORT',
    dc: 'DD / STUFFING',
    label: 'EXPORT',
    aliases: ['EXPORT', 'STUFFING', 'DD'],
    defaultVehicle: '',
  },
];

export const DESTINATION_PRESETS = ['JAKARTA', 'SURABAYA', 'CIKARANG', 'EXPORT'];

export function matchesDestination(rawDest: string, destKey: DestKey): boolean {
  const clean = String(rawDest || '').trim().toUpperCase();
  if (!clean) return false;
  const cfg = MUAT_DESTINATIONS.find((d) => d.key === destKey);
  if (!cfg) return clean === destKey;
  return cfg.aliases.some((a) => clean === a || clean.includes(a));
}

export interface MuatProductSpec {
  product_code: string;
  product_name: string;
  suhu_pengiriman: string;
  ib_per_ob: number;
  ob_per_pallet: number;
  ib_per_pallet?: number;
  ib_per_batch?: number;
  kubikasi_per_ob?: number;
  default_ob_per_batch: number;
  so_stock_ob: number;
  so_stock_ib: number;
  so_number: string;
  updated_at?: string;
}

export interface PpicShipmentRequest {
  id: string;
  destination: string;
  product_code: string;
  batch_id: string;
  requested_ob: number;
  ib_per_ob: number;
  eceran: number;
  ob_per_pallet: number;
  suhu_pengiriman: string;
  notes?: string | null;
  is_active: boolean;
  updated_at?: string;
}

export interface PalletCheckSlot {
  palletNo: number;
  plannedOb: number;
  loadedOb: number;
  checked: boolean;
  isPartial: boolean;
  checkedAt: string | null;
  checkedBy: string | null;
  loadSequence: number | null;
}

export interface MuatTableRow {
  localId: string;
  product_code: string;
  batch_id: string;
  suhu_pengiriman: string;
  ob_per_batch: number;
  ib_per_ob: number;
  ob_per_pallet: number;
  ib_per_pallet?: number;
  ib_per_batch?: number;
  kubikasi_per_ob?: number;
  eceran_planned: number;
  eceran_loaded: number;
  eceran_checked: boolean;
  eceran_checked_at: string | null;
  eceran_checked_by: string | null;
  eceran_load_seq: number | null;
  rack_location: string;
  qc_status: string;
  so_available: boolean;
  so_stock_snapshot: number;
  pallets: PalletCheckSlot[];
}

export interface LoadingSessionRecord {
  id: string;
  doc_code: string;
  destination: string;
  loading_date: string;
  start_time: string;
  end_time: string | null;
  no_surat_jalan: string | null;
  no_kendaraan: string | null;
  vehicle_type?: string | null;
  kir_date?: string | null;
  no_muat_segel: string | null;
  admin_logistik: string | null;
  operator_logistik: string;
  spv_logistik: string | null;
  status: string;
  total_ob_planned: number;
  total_ob_loaded: number;
  total_ib_loaded: number;
  total_pallets_loaded: number;
  total_kubikasi: number | null;
  notes: string | null;
  created_at: string;
}

export interface LoadingSessionItemRecord {
  id: string;
  session_id: string;
  row_order: number;
  product_code: string;
  batch_id: string;
  suhu_pengiriman: string;
  ob_per_batch: number;
  ib_per_ob: number;
  eceran_planned: number;
  eceran_loaded: number;
  eceran_checked: boolean;
  eceran_checked_at: string | null;
  eceran_load_seq: number | null;
  ob_per_pallet: number;
  jumlah_ib_planned: number;
  jumlah_ib_loaded: number;
  sisa_belum_shipping: number;
  rack_location: string | null;
  qc_status: string | null;
  so_available: boolean | null;
  paraf_checker: string | null;
  pallets_data: PalletCheckSlot[];
}

export interface LoadingCheckLogRecord {
  id: number;
  session_id: string;
  load_sequence: number;
  batch_id: string;
  product_code: string;
  item_type: 'PALLET' | 'ECERAN';
  pallet_no: number | null;
  planned_qty: number;
  loaded_qty: number;
  unit: 'OB' | 'IB';
  is_partial: boolean;
  checked_by: string;
  checked_at: string;
}

export interface WarehouseBatchLookup {
  batch_id: string;
  product_code: string;
  product_name: string;
  qc_status: string;
  destination: string;
  rack_location: string;
  pallet_count: number;
  suhu: string;
  is_hold?: boolean;
  hold_reason?: string | null;
}

export function extractProductCode5(batchId: string): string {
  const clean = String(batchId || '').trim().toUpperCase();
  if (clean.length >= 6) {
    return clean.substring(1, 6).trim();
  }
  return clean.substring(0, 5).trim();
}

export function generatePalletSlots(
  obPerBatch: number,
  obPerPallet: number,
  existingSlots?: PalletCheckSlot[]
): PalletCheckSlot[] {
  const safeTotal = Math.max(0, Math.floor(Number(obPerBatch) || 0));
  const safePerPallet = Math.max(1, Math.floor(Number(obPerPallet) || 1));

  if (safeTotal === 0) return [];

  const fullCount = Math.floor(safeTotal / safePerPallet);
  const remainder = safeTotal % safePerPallet;
  const counts: number[] = Array.from({ length: fullCount }, () => safePerPallet);
  if (remainder > 0) counts.push(remainder);

  return counts.map((plannedOb, index) => {
    const palletNo = index + 1;
    const prev = existingSlots?.find((s) => s.palletNo === palletNo);
    if (prev && prev.checked) {
      const clampedLoaded = Math.min(plannedOb, Math.max(1, prev.loadedOb));
      return {
        palletNo,
        plannedOb,
        loadedOb: clampedLoaded,
        checked: true,
        isPartial: clampedLoaded < plannedOb,
        checkedAt: prev.checkedAt,
        checkedBy: prev.checkedBy,
        loadSequence: prev.loadSequence,
      };
    }
    return {
      palletNo,
      plannedOb,
      loadedOb: 0,
      checked: false,
      isPartial: false,
      checkedAt: null,
      checkedBy: null,
      loadSequence: null,
    };
  });
}

export function generatePalletSlotsByRundown(
  totalIb: number,
  ibPerOb: number,
  ibPerPallet: number,
  fallbackObPerPallet = 20,
  existingSlots?: PalletCheckSlot[]
): {
  pallets: PalletCheckSlot[];
  totalObUtuh: number;
  totalRecehIb: number;
  effectiveIbPerPallet: number;
} {
  const safeTotalIb = Math.max(0, Math.floor(Number(totalIb) || 0));
  const safeIbPerOb = Math.max(0, Math.floor(Number(ibPerOb) || 0));
  const safeFallbackOb = Math.max(1, Math.floor(Number(fallbackObPerPallet) || 20));

  if (safeTotalIb === 0 || safeIbPerOb <= 0) {
    return {
      pallets: [],
      totalObUtuh: 0,
      totalRecehIb: safeTotalIb,
      effectiveIbPerPallet: Math.max(0, Math.floor(Number(ibPerPallet) || 0)),
    };
  }

  // Rumus Spreadsheet: tiap palet mengambil min(sisa IB, Kolom N), lalu ROUNDDOWN(palletIb / IB_per_OB) = OB utuh
  const effectiveIbPerPallet =
    Math.floor(Number(ibPerPallet) || 0) > 0
      ? Math.floor(Number(ibPerPallet))
      : safeFallbackOb * safeIbPerOb;

  const plannedCounts: number[] = [];
  let remainingIb = safeTotalIb;
  let totalRecehIb = 0;
  let guard = 0;

  while (remainingIb > 0 && guard < 60) {
    guard += 1;
    const palletIb = Math.min(remainingIb, effectiveIbPerPallet);
    const obUtuh = Math.floor(palletIb / safeIbPerOb);
    const recehIb = palletIb - obUtuh * safeIbPerOb;
    if (obUtuh > 0) {
      plannedCounts.push(obUtuh);
    }
    totalRecehIb += recehIb;
    remainingIb -= palletIb;
  }

  const pallets: PalletCheckSlot[] = plannedCounts.map((plannedOb, index) => {
    const palletNo = index + 1;
    const prev = existingSlots?.find((s) => s.palletNo === palletNo);
    if (prev && prev.checked) {
      const clampedLoaded = Math.min(plannedOb, Math.max(1, prev.loadedOb));
      return {
        palletNo,
        plannedOb,
        loadedOb: clampedLoaded,
        checked: true,
        isPartial: clampedLoaded < plannedOb,
        checkedAt: prev.checkedAt,
        checkedBy: prev.checkedBy,
        loadSequence: prev.loadSequence,
      };
    }
    return {
      palletNo,
      plannedOb,
      loadedOb: 0,
      checked: false,
      isPartial: false,
      checkedAt: null,
      checkedBy: null,
      loadSequence: null,
    };
  });

  const totalObUtuh = plannedCounts.reduce((acc, v) => acc + v, 0);
  return { pallets, totalObUtuh, totalRecehIb, effectiveIbPerPallet };
}

export function computeRowStats(row: MuatTableRow) {
  const loadedOb = row.pallets.reduce(
    (sum, p) => sum + (p.checked ? p.loadedOb : 0),
    0
  );
  const checkedPalletsCount = row.pallets.filter((p) => p.checked).length;
  const totalPalletsCount = row.pallets.length;
  const sisaOb = Math.max(0, row.ob_per_batch - loadedOb);
  const plannedIb = row.ob_per_batch * row.ib_per_ob + row.eceran_planned;
  const loadedEceran = row.eceran_checked ? row.eceran_loaded : 0;
  const loadedIb = loadedOb * row.ib_per_ob + loadedEceran;

  const kubikasiPerOb = Math.max(0, Number(row.kubikasi_per_ob || 0));
  const plannedObEquiv =
    row.ib_per_ob > 0 ? plannedIb / row.ib_per_ob : row.ob_per_batch;
  const loadedObEquiv =
    row.ib_per_ob > 0 ? loadedIb / row.ib_per_ob : loadedOb;
  const plannedKubikasiM3 = plannedObEquiv * kubikasiPerOb;
  const loadedKubikasiM3 = loadedObEquiv * kubikasiPerOb;

  return {
    loadedOb,
    sisaOb,
    plannedIb,
    loadedIb,
    checkedPalletsCount,
    totalPalletsCount,
    plannedKubikasiM3,
    loadedKubikasiM3,
  };
}

export function formatClock(iso?: string | null): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '-';
  }
}

export function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const raw = String(dateStr).trim();
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  try {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  } catch {
    return raw;
  }
}

export function exportMuatSessionToXlsx(
  session: LoadingSessionRecord,
  items: LoadingSessionItemRecord[],
  logs: LoadingCheckLogRecord[]
) {
  const maxCols = Math.max(
    12,
    ...items.map((it) => (Array.isArray(it.pallets_data) ? it.pallets_data.length : 0))
  );

  const headerRows: any[][] = [
    ['BUKTI PENGIRIMAN PRODUK'],
    ['Kode Dokumen', session.doc_code, 'Tujuan', session.destination],
    [
      'Tanggal',
      session.loading_date,
      'Jam Mulai',
      formatClock(session.start_time),
      'Jam Selesai',
      formatClock(session.end_time),
    ],
    [
      'No Surat Jalan',
      session.no_surat_jalan || '-',
      'No Kendaraan',
      session.no_kendaraan || '-',
      'Jenis Mobil / Tgl KIR',
      `${session.vehicle_type || 'CDD'} / ${session.kir_date || '-'}`,
    ],
    [
      'PIC / Operator Muat',
      session.operator_logistik || '-',
      'Admin Logistik',
      session.admin_logistik || '-',
      'SPV Logistik',
      session.spv_logistik || '-',
    ],
    [],
    [
      'No',
      'Kode Produk',
      'NO. Batch',
      'Suhu Pengiriman',
      'OB/Batch',
      'IB/OB',
      'Eceran (Rencana)',
      'Eceran (Masuk)',
      'Jumlah IB (Rencana)',
      'Jumlah IB (Masuk)',
      ...Array.from({ length: maxCols }, (_, i) => `Palet ${i + 1}`),
      'Sisa (Belum Shipping)',
      'Paraf Checker',
      'Lokasi',
      'Status QC',
    ],
  ];

  const dataRows = items.map((it) => {
    const pArr = Array.isArray(it.pallets_data) ? it.pallets_data : [];
    const palletCells = Array.from({ length: maxCols }, (_, idx) => {
      const slot = pArr.find((p) => p.palletNo === idx + 1);
      if (!slot) return '';
      if (!slot.checked) return `${slot.plannedOb} (Belum)`;
      if (slot.isPartial) return `${slot.loadedOb}/${slot.plannedOb} (#${slot.loadSequence || '-'})`;
      return `${slot.loadedOb} (OK #${slot.loadSequence || '-'})`;
    });

    return [
      it.row_order,
      it.product_code,
      it.batch_id,
      it.suhu_pengiriman,
      it.ob_per_batch,
      it.ib_per_ob,
      it.eceran_planned,
      it.eceran_checked ? it.eceran_loaded : 0,
      it.jumlah_ib_planned,
      it.jumlah_ib_loaded,
      ...palletCells,
      it.sisa_belum_shipping,
      it.paraf_checker || session.operator_logistik,
      it.rack_location || '-',
      it.qc_status || '-',
    ];
  });

  const summaryRow = [
    'TOTAL',
    '',
    '',
    '',
    session.total_ob_planned,
    '',
    '',
    '',
    '',
    session.total_ib_loaded,
    `TERMUAT: ${session.total_ob_loaded} OB`,
    `PALET: ${session.total_pallets_loaded} PALET`,
    session.total_kubikasi ? `KUBIKASI: ${session.total_kubikasi}` : '',
  ];

  const wsMain = XLSX.utils.aoa_to_sheet([...headerRows, ...dataRows, [], summaryRow]);

  const logHeaders = [
    'Urutan Muat',
    'Jam Muat',
    'No Batch',
    'Kode Produk',
    'Tipe',
    'Palet Ke',
    'Rencana',
    'Aktual Masuk',
    'Satuan',
    'Parsial',
    'Dicek Oleh',
  ];
  const logRows = logs.map((l) => [
    l.load_sequence,
    formatClock(l.checked_at),
    l.batch_id,
    l.product_code,
    l.item_type,
    l.pallet_no ?? '-',
    l.planned_qty,
    l.loaded_qty,
    l.unit,
    l.is_partial ? 'YA' : 'TIDAK',
    l.checked_by,
  ]);
  const wsLogs = XLSX.utils.aoa_to_sheet([logHeaders, ...logRows]);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsMain, 'Bukti Pengiriman');
  XLSX.utils.book_append_sheet(wb, wsLogs, 'Log Urutan Muat');

  const safeCode = (session.doc_code || 'MUAT').replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(wb, `${safeCode}.xlsx`);
}
