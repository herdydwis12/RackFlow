/**
 * ============================================================================
 * RACKFLOW - AUTO-SYNC GOOGLE SHEETS KE SUPABASE / CLOUDFLARE (/api/sync)
 * ============================================================================
 * Memantau perubahan otomatis (onEdit + onChange) pada sheet aktif:
 *   1. "Cek Rilis di luar kubikasi" (Kolom E-O) -> Status Release / Quarantine
 *   2. "Pending SO"                 (Kolom F-S) -> Stok SO tersedia per produk & DC
 *   3. "Master Kode"                (Kolom A-O) -> IB/OB (C), Kubikasi m3 (G), IB/Batch (L), IB/Pallet (N), Plt Bigmama (O)
 * Catatan: Sheet "Kubikasi" (M-O) tidak lagi ditarik karena tujuan DC dikelola penuh di Alokasi PPIC.
 *
 * CARA PASANG (1x SAJA):
 *   1. Buka Spreadsheet -> menu Extensions -> Apps Script.
 *   2. Buat file baru bernama "RackRadarAutoSync.gs", tempel seluruh kode ini.
 *   3. Pastikan RACKRADAR_SYNC_URL mengarah ke Cloudflare Workers Anda + "/api/sync"
 *      dan isi RACKRADAR_API_KEY sama persis dengan SYNC_API_KEY di Cloudflare Secrets.
 *   4. Simpan, lalu jalankan fungsi "setupAutoSyncTriggers" (atau lewat menu
 *      "RackRadar Sync -> Pasang Trigger Otomatis" di Spreadsheet).
 * ============================================================================
 */

const RACKRADAR_SYNC_URL = 'https://<SUBDOMAIN_CLOUDFLARE_BARU>.workers.dev/api/sync';
const RACKRADAR_API_KEY = 'ISI_DENGAN_SYNC_API_KEY_ANDA';

const SHEET_CEK_RILIS = 'Cek Rilis di luar kubikasi'; // Kolom E (5) s/d O (15)
const SHEET_PENDING_SO = 'Pending SO';                // Kolom F (6) s/d S (19)
const SHEET_MASTER_KODE = 'Master Kode';              // Kolom A (1) s/d O (15)

/**
 * Menambahkan menu pintasan di toolbar Google Sheets saat file dibuka.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('RackFlow Sync')
    .addItem('Pasang Trigger Otomatis (onEdit + onChange)', 'setupAutoSyncTriggers')
    .addSeparator()
    .addItem('Sync Semua Sheet Sekarang', 'syncAllSheetsNow')
    .addItem('Sync Cek Rilis (E-O)', 'syncCekRilisManual')
    .addItem('Sync Pending SO (F-S)', 'syncPendingSOManual')
    .addItem('Sync Master Kode (A-O: IB/OB, Kubikasi, Palet, Bigmama)', 'syncMasterKodeManual')
    .addToUi();
}

/**
 * Jalankan fungsi ini SEKALI untuk memasang Installable Trigger:
 * - handleSheetEdit   : aktif setiap ada perubahan sel pada E-O / F-S / A-O
 * - handleSheetChange : aktif saat paste massal / impor laporan Oracle / tambah-hapus baris
 */
function setupAutoSyncTriggers() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const triggers = ScriptApp.getProjectTriggers();
  const managed = ['handleSheetEdit', 'handleSheetChange'];

  triggers.forEach(function (tr) {
    if (managed.indexOf(tr.getHandlerFunction()) !== -1) {
      ScriptApp.deleteTrigger(tr);
    }
  });

  ScriptApp.newTrigger('handleSheetEdit').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('handleSheetChange').forSpreadsheet(ss).onChange().create();

  Logger.log('Trigger otomatis onEdit + onChange RackFlow berhasil dipasang.');
}

/**
 * Installable Trigger: Dipanggil seketika saat sel diedit pada salah satu sheet target.
 */
function handleSheetEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  const name = sheet.getName().trim();
  const colStart = e.range.getColumn();
  const colEnd = e.range.getLastColumn();

  if (equalsIgnoreCase_(name, SHEET_CEK_RILIS) && rangesOverlap_(colStart, colEnd, 5, 15)) {
    syncCekRilis('apps_script_onedit');
  } else if (equalsIgnoreCase_(name, SHEET_PENDING_SO) && rangesOverlap_(colStart, colEnd, 6, 19)) {
    syncPendingSO('apps_script_onedit');
  } else if (equalsIgnoreCase_(name, SHEET_MASTER_KODE) && rangesOverlap_(colStart, colEnd, 1, 15)) {
    syncMasterKode('apps_script_onedit');
  }
}

/**
 * Installable Trigger: Dipanggil saat paste massal, insert/delete row, atau ganti laporan.
 */
function handleSheetChange(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const activeSheet = ss.getActiveSheet();
  if (!activeSheet) return;
  const name = activeSheet.getName().trim();

  if (equalsIgnoreCase_(name, SHEET_CEK_RILIS)) {
    syncCekRilis('apps_script_onchange');
  } else if (equalsIgnoreCase_(name, SHEET_PENDING_SO)) {
    syncPendingSO('apps_script_onchange');
  } else if (equalsIgnoreCase_(name, SHEET_MASTER_KODE)) {
    syncMasterKode('apps_script_onchange');
  }
}

function syncCekRilisManual() { syncCekRilis('apps_script_manual'); }
function syncPendingSOManual() { syncPendingSO('apps_script_manual'); }
function syncMasterKodeManual() { syncMasterKode('apps_script_manual'); }

/**
 * Sync seluruh sheet aktif (Master Kode, Cek Rilis, Pending SO) sekaligus.
 */
function syncAllSheetsNow() {
  withSyncLock_(function () {
    const masterItems = extractMasterKode_();
    const cekItems = extractCekRilis_();
    const soItems = extractPendingSO_();

    if (masterItems.length > 0) {
      postToRackRadar_({
        sheet: 'master_kode',
        source: 'apps_script_manual',
        items: masterItems,
      });
    }
    if (cekItems.length > 0) {
      postToRackRadar_({
        sheet: 'cek_rilis',
        source: 'apps_script_manual',
        replace_all: true,
        items: cekItems,
      });
    }
    postToRackRadar_({
      sheet: 'pending_so',
      source: 'apps_script_manual',
      replace_all: true,
      items: soItems,
    });
  });
}

// ============================================================================
// 1. PARSER "Cek Rilis di luar kubikasi" (Kolom E-O -> idx 0..10)
//    - Baris FG: E=Locator, F=Item Code, G=Description, H=QA Number, I=Batch/Lot, O=Lot Status
//    - Baris Non-FG: G=Description, H=QA Number, N=Lot Status
// ============================================================================
function syncCekRilis(source) {
  withSyncLock_(function () {
    const items = extractCekRilis_();
    if (items.length === 0) return;
    postToRackRadar_({
      sheet: 'cek_rilis',
      source: source || 'apps_script',
      replace_all: true,
      items: items,
    });
  });
}

function extractCekRilis_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = findSheetIgnoreCase_(ss, SHEET_CEK_RILIS);
  if (!sheet) return [];

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const values = sheet.getRange(1, 5, lastRow, 11).getValues(); // E..O
  const mapByBatch = {};

  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const colG = String(r[2] || '').trim(); // Description
    const colH = String(r[3] || '').trim(); // QA Number
    const colI = String(r[4] || '').trim(); // Lot / Batch Number (FG)
    const colN = String(r[9] || '').trim(); // Status (Non-FG)
    const colO = String(r[10] || '').trim(); // Status (FG)

    let rawStatus = '';
    let batchId = '';

    if (/^(release|quarantine)$/i.test(colO)) {
      rawStatus = colO;
      batchId = colI || colH;
    } else if (/^(release|quarantine)$/i.test(colN)) {
      rawStatus = colN;
      batchId = colI || colH;
    } else {
      continue;
    }

    batchId = cleanCodeStr_(batchId);
    if (!batchId || batchId === 'QA NUMBER' || batchId === 'LPN NUMBER') continue;

    const normalizedStatus = /\b(release|rilis)\b/i.test(rawStatus) ? 'Release' : 'Quarantine';
    // Jika satu batch muncul di beberapa LPN dan ada yang masih Quarantine, prioritaskan Quarantine
    if (!mapByBatch[batchId] || normalizedStatus === 'Quarantine') {
      mapByBatch[batchId] = {
        batch_id: batchId,
        product_name: colG || null,
        status: normalizedStatus,
      };
    }
  }

  return Object.keys(mapByBatch).map(function (k) { return mapByBatch[k]; });
}

// ============================================================================
// 2. PARSER "Pending SO" (Kolom F-S -> idx 0..13)
//    F(0)=Product Code, G(1)=Product Name, K(5)=Qty ISO/SO, L(6)=Qty Shipped,
//    O(9)=Qty Remaining, R(12)=Destination (DC1/DC2/DC3), S(13)=Storage
// ============================================================================
function syncPendingSO(source) {
  withSyncLock_(function () {
    const items = extractPendingSO_();
    postToRackRadar_({
      sheet: 'pending_so',
      source: source || 'apps_script',
      replace_all: true,
      items: items,
    });
  });
}

function extractPendingSO_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = findSheetIgnoreCase_(ss, SHEET_PENDING_SO);
  if (!sheet) return [];

  const lastRow = sheet.getLastRow();
  if (lastRow < 14) return [];

  const values = sheet.getRange(1, 6, lastRow, 14).getValues(); // F..S
  const lastProductNameByCode = {};
  const agg = {};

  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const prodCode = cleanCodeStr_(r[0]);
    const dest = cleanCodeStr_(r[12]);

    if (!prodCode || !/^[A-Z0-9]{4,8}$/.test(prodCode) || prodCode === 'PRODUCT') continue;
    if (!dest || dest === 'DESTINATION') continue;

    const prodNameRaw = String(r[1] || '').trim();
    if (prodNameRaw) {
      lastProductNameByCode[prodCode] = prodNameRaw;
    }
    const prodName = prodNameRaw || lastProductNameByCode[prodCode] || prodCode;

    const qtySo = parseSheetNumber_(r[5]);      // K: Qty ISO/SO (IB)
    const qtyShipped = parseSheetNumber_(r[6]); // L: Qty Shipped (IB)
    const qtyRemCol = parseSheetNumber_(r[9]);  // O: Qty Remaining (IB)
    const remainingIb =
      qtyRemCol > 0 ? qtyRemCol : Math.max(0, qtySo - qtyShipped);

    const storageRaw = String(r[13] || '').trim();
    const storageTemp = storageRaw.indexOf('25') !== -1 ? '25 °C' : '30 °C';

    const key = prodCode + '||' + dest;
    if (!agg[key]) {
      agg[key] = {
        product_code: prodCode,
        destination: dest,
        product_name: prodName,
        so_qty_ib: 0,
        shipped_qty_ib: 0,
        remaining_qty_ib: 0,
        storage_temp: storageTemp,
        so_count: 0,
      };
    }
    agg[key].so_qty_ib += qtySo;
    agg[key].shipped_qty_ib += qtyShipped;
    agg[key].remaining_qty_ib += remainingIb;
    agg[key].so_count += 1;
  }

  return Object.keys(agg).map(function (k) { return agg[k]; });
}

// ============================================================================
// 3. PARSER "Master Kode" (Kolom A-O -> IB/OB C, Kubikasi G, IB/Batch L, IB/Pallet N, Bigmama O)
// ============================================================================
function syncMasterKode(source) {
  withSyncLock_(function () {
    const items = extractMasterKode_();
    if (items.length === 0) return;
    postToRackRadar_({
      sheet: 'master_kode',
      source: source || 'apps_script',
      items: items,
    });
  });
}

function extractMasterKode_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = findSheetIgnoreCase_(ss, SHEET_MASTER_KODE);
  if (!sheet) return [];

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const maxCol = Math.min(15, Math.max(10, sheet.getLastColumn()));
  const values = sheet.getRange(2, 1, lastRow - 1, maxCol).getValues(); // A..O
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const code = cleanCodeStr_(values[i][0]);
    if (!code || code === 'KODE') continue;
    const ibPerOb = parseSheetNumber_(values[i][2]);       // Kolom C
    const kubikasi = parseSheetNumber_(values[i][6]);      // Kolom G (m3/OB)
    const defaultPalletQty = Math.max(1, Math.round(parseSheetNumber_(values[i][7]) || 1)); // Kolom H
    const bobotKg = parseSheetNumber_(values[i][8]);       // Kolom I
    const konversi = parseSheetNumber_(values[i][9]);      // Kolom J
    const ibPerBatch = maxCol >= 12 ? Math.max(0, Math.round(parseSheetNumber_(values[i][11]))) : 0; // Kolom L
    const ibPerPallet = maxCol >= 14 ? Math.max(0, Math.round(parseSheetNumber_(values[i][13]))) : 0; // Kolom N
    const bigmamaPalletsPerBatch = maxCol >= 15 ? Math.max(0, parseSheetNumber_(values[i][14])) : 0; // Kolom O
    out.push({
      product_code: code,
      product_name: String(values[i][1] || code).trim(),
      ib_per_ob: ibPerOb,
      kubikasi: kubikasi,
      default_pallet_qty: defaultPalletQty,
      bobot_kg: bobotKg,
      konversi: konversi,
      ib_per_batch: ibPerBatch,
      ib_per_pallet: ibPerPallet,
      bigmama_pallets_per_batch: bigmamaPalletsPerBatch,
    });
  }
  return out;
}

// ============================================================================
// HELPERS
// ============================================================================
function postToRackRadar_(payload) {
  const res = UrlFetchApp.fetch(RACKRADAR_SYNC_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': RACKRADAR_API_KEY },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  Logger.log('[RackFlow Sync ' + payload.sheet + '] HTTP ' + res.getResponseCode() + ': ' + res.getContentText());
}

function withSyncLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    Logger.log('Sync lain sedang berjalan, melewati duplikat trigger.');
    return;
  }
  try {
    fn();
  } finally {
    lock.releaseLock();
  }
}

function cleanCodeStr_(val) {
  return String(val || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim()
    .toUpperCase();
}

function parseSheetNumber_(val) {
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  const s = String(val || '').trim().replace(/,/g, '');
  const n = Number(s);
  return isFinite(n) ? n : 0;
}

function rangesOverlap_(aStart, aEnd, bStart, bEnd) {
  return aStart <= bEnd && aEnd >= bStart;
}

function equalsIgnoreCase_(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function findSheetIgnoreCase_(ss, targetName) {
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (equalsIgnoreCase_(sheets[i].getName(), targetName)) return sheets[i];
  }
  return null;
}
