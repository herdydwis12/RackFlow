'use client';

import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../lib/supabase';

type ImportType = 'inventory' | 'master_codes' | 'release_suggestions';
type DataHubSection =
  | 'SPREADSHEET_IMPORT'
  | 'PALLET_3D_MAPPING'
  | 'SHEETS_AUTOSYNC';

interface SheetSyncLogRow {
  id: string;
  sheet_name: string;
  trigger_source: string;
  rows_processed: number;
  rows_updated: number;
  summary: string | null;
  created_at: string;
}

interface PendingSoSummaryRow {
  product_code: string;
  destination: string;
  product_name: string | null;
  remaining_qty_ib: number;
  remaining_qty_ob: number;
  storage_temp: string | null;
  so_count: number;
  updated_at: string;
}

interface PalletDesignRow {
  design_code: string;
  design_name: string;
  file_name: string;
}

interface ProductPalletMappingRow {
  product_code: string;
  product_name?: string;
  design_code: string;
  updated_at?: string;
}

export default function DataHub({
  userRole,
  canAccess,
  onImportSuccess,
}: {
  userRole: string;
  canAccess?: boolean;
  onImportSuccess?: () => void;
}) {
  const hasDataAccess = canAccess !== undefined ? canAccess : userRole === 'admin';
  const [activeSection, setActiveSection] = useState<DataHubSection>('SPREADSHEET_IMPORT');

  // --- STATE: SPREADSHEET IMPORT ---
  const [importType, setImportType] = useState<ImportType>('inventory');
  const [fileName, setFileName] = useState<string>('');
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [rawParsedData, setRawParsedData] = useState<any[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // --- STATE: 3D PALLET MAPPING (pallet_designs & product_pallet_mappings) ---
  const [designs, setDesigns] = useState<PalletDesignRow[]>([]);
  const [mappings, setMappings] = useState<ProductPalletMappingRow[]>([]);
  const [knownProductNames, setKnownProductNames] = useState<Record<string, string>>({});
  const [loading3DConfig, setLoading3DConfig] = useState(false);
  const [mappingStatusMsg, setMappingStatusMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Form 1: Daftar Model .glb
  const [newDesignCode, setNewDesignCode] = useState('');
  const [newDesignName, setNewDesignName] = useState('');
  const [newDesignFile, setNewDesignFile] = useState('');

  // Form 2: Mapping Produk -> Desain Palet
  const [newProductCode, setNewProductCode] = useState('');
  const [newProductName, setNewProductName] = useState('');
  const [selectedDesignCode, setSelectedDesignCode] = useState('');
  const [mappingSearch, setMappingSearch] = useState('');

  // Bulk Paste Excel / Sheets
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkPasteText, setBulkPasteText] = useState('');

  // --- STATE: GOOGLE SHEETS AUTO-SYNC MONITOR ---
  const [syncLogs, setSyncLogs] = useState<SheetSyncLogRow[]>([]);
  const [pendingSoList, setPendingSoList] = useState<PendingSoSummaryRow[]>([]);
  const [soSearch, setSoSearch] = useState('');
  const [loadingSyncMonitor, setLoadingSyncMonitor] = useState(false);

  // --- STATE: ANALITIK REQUEST TURUN & MANAJEMEN 4 ROLE AKUN ---
  const fetchSyncMonitorData = async () => {
    setLoadingSyncMonitor(true);
    try {
      const [{ data: logsData }, { data: soData }] = await Promise.all([
        supabase
          .from('sheet_sync_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(25),
        supabase
          .from('pending_so_summary')
          .select('*')
          .order('remaining_qty_ib', { ascending: false })
          .limit(300),
      ]);
      if (logsData) setSyncLogs(logsData as SheetSyncLogRow[]);
      if (soData) setPendingSoList(soData as PendingSoSummaryRow[]);
    } catch {
      // Abaikan jika tabel belum dimuat
    } finally {
      setLoadingSyncMonitor(false);
    }
  };

  const fetch3DMappingData = async () => {
    setLoading3DConfig(true);
    try {
      const [
        { data: dData, error: dErr },
        { data: mData, error: mErr },
        { data: mcData },
        { data: rsData },
      ] = await Promise.all([
        supabase.from('pallet_designs').select('*').order('design_code'),
        supabase.from('product_pallet_mappings').select('*').order('product_code'),
        supabase.from('master_codes').select('unique_code, product_name').limit(1000),
        supabase
          .from('release_suggestions')
          .select('batch_id, product_name')
          .limit(2000),
      ]);

      if (dErr) throw dErr;
      if (mErr) throw mErr;

      // Buat kamus auto-fill product_name dari master_codes & release_suggestions
      const nameDict: Record<string, string> = {};
      (mcData || []).forEach((r: any) => {
        const code = String(r.unique_code || '')
          .trim()
          .toUpperCase();
        const name = String(r.product_name || '').trim();
        if (code && name) nameDict[code] = name;
      });
      (rsData || []).forEach((r: any) => {
        const batch = String(r.batch_id || '')
          .trim()
          .toUpperCase();
        const name = String(r.product_name || '').trim();
        if (batch.length >= 6 && name) {
          const code5 = batch.substring(1, 6).trim();
          if (code5 && !nameDict[code5]) nameDict[code5] = name;
        }
      });
      setKnownProductNames(nameDict);

      const dList: PalletDesignRow[] = (dData || []).map((d: any) => ({
        design_code: String(d.design_code || '').trim(),
        design_name: String(d.design_name || d.design_code || '').trim(),
        file_name: String(d.file_name || '').trim(),
      }));
      setDesigns(dList);
      if (dList.length > 0 && !selectedDesignCode) {
        setSelectedDesignCode(dList[0].design_code);
      }

      const mList: ProductPalletMappingRow[] = (mData || []).map((m: any) => ({
        product_code: String(m.product_code || '')
          .trim()
          .toUpperCase(),
        product_name: m.product_name || '',
        design_code: String(m.design_code || '').trim(),
        updated_at: m.updated_at,
      }));
      setMappings(mList);
    } catch (err: any) {
      setMappingStatusMsg({
        type: 'err',
        text:
          'Tabel pallet_designs / product_pallet_mappings belum ditemukan atau gagal dimuat. Pastikan Anda telah menjalankan supabase_pallet_models.sql di Supabase SQL Editor. (' +
          (err?.message || '') +
          ')',
      });
    } finally {
      setLoading3DConfig(false);
    }
  };

  useEffect(() => {
    if (hasDataAccess) {
      fetch3DMappingData();
      fetchSyncMonitorData();
      const ch = supabase
        .channel('datahub_sync_monitor_v1')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'sheet_sync_logs' },
          () => fetchSyncMonitorData()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'pending_so_summary' },
          () => fetchSyncMonitorData()
        )
        .subscribe();
      return () => {
        supabase.removeChannel(ch);
      };
    }
  }, [hasDataAccess]);

  const filteredPendingSo = useMemo(() => {
    const q = soSearch.trim().toUpperCase();
    if (!q) return pendingSoList;
    return pendingSoList.filter(
      (r) =>
        r.product_code.toUpperCase().includes(q) ||
        (r.product_name || '').toUpperCase().includes(q) ||
        r.destination.toUpperCase().includes(q)
    );
  }, [pendingSoList, soSearch]);

  const latestLogBySheet = useMemo(() => {
    const map: Record<string, SheetSyncLogRow | undefined> = {};
    for (const row of syncLogs) {
      if (!map[row.sheet_name]) map[row.sheet_name] = row;
    }
    return map;
  }, [syncLogs]);

  const filteredMappings = useMemo(() => {
    const q = mappingSearch.trim().toUpperCase();
    if (!q) return mappings;
    return mappings.filter(
      (m) =>
        m.product_code.toUpperCase().includes(q) ||
        (m.product_name || '').toUpperCase().includes(q) ||
        m.design_code.toUpperCase().includes(q)
    );
  }, [mappings, mappingSearch]);

  if (!hasDataAccess) {
    return (
      <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <h3 className="text-lg font-bold text-red-800">Akses Terbatas</h3>
        <p className="mt-1 text-sm text-red-600">
          Akun Anda belum memiliki izin untuk membuka menu Data Hub &amp; 3D Pallet Mapping.
        </p>
      </div>
    );
  }

  // ============================================================================
  // HANDLERS: FORM 1 (DAFTAR MODEL .GLB) & FORM 2 (MAPPING PRODUK)
  // ============================================================================

  const handleSaveDesign = async (e: React.FormEvent) => {
    e.preventDefault();
    setMappingStatusMsg(null);

    const code = newDesignCode.trim();
    if (!code) {
      setMappingStatusMsg({ type: 'err', text: 'Kode Desain wajib diisi (misal: palletA).' });
      return;
    }

    const name = newDesignName.trim() || code;
    let file = newDesignFile.trim() || `${code}.glb`;
    if (!file.toLowerCase().endsWith('.glb')) {
      file = `${file}.glb`;
    }
    file = file.replace(/^\/?models\//, '');

    setLoading3DConfig(true);
    try {
      const { error } = await supabase.from('pallet_designs').upsert(
        {
          design_code: code,
          design_name: name,
          file_name: file,
        },
        { onConflict: 'design_code' }
      );
      if (error) throw error;

      setMappingStatusMsg({
        type: 'ok',
        text: `Desain "${code}" (/models/${file}) berhasil disimpan!`,
      });
      setNewDesignCode('');
      setNewDesignName('');
      setNewDesignFile('');
      await fetch3DMappingData();
      onImportSuccess?.();
    } catch (err: any) {
      setMappingStatusMsg({
        type: 'err',
        text: 'Gagal menyimpan desain .glb: ' + err.message,
      });
    } finally {
      setLoading3DConfig(false);
    }
  };

  const handleDeleteDesign = async (designCode: string) => {
    setMappingStatusMsg(null);
    setLoading3DConfig(true);
    try {
      const { error } = await supabase
        .from('pallet_designs')
        .delete()
        .eq('design_code', designCode);
      if (error) throw error;

      setMappingStatusMsg({
        type: 'ok',
        text: `Desain "${designCode}" telah dihapus.`,
      });
      await fetch3DMappingData();
      onImportSuccess?.();
    } catch (err: any) {
      setMappingStatusMsg({
        type: 'err',
        text: 'Gagal menghapus desain: ' + err.message,
      });
    } finally {
      setLoading3DConfig(false);
    }
  };

  const handleSaveProductMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    setMappingStatusMsg(null);

    const prodCode = newProductCode.trim().toUpperCase();
    const desCode = selectedDesignCode.trim();

    if (!prodCode || !desCode) {
      setMappingStatusMsg({
        type: 'err',
        text: 'Kode Produk (5 huruf) dan Desain Palet wajib dipilih.',
      });
      return;
    }

    setLoading3DConfig(true);
    try {
      const resolvedName =
        newProductName.trim() || knownProductNames[prodCode] || prodCode;

      const { error } = await supabase.from('product_pallet_mappings').upsert(
        {
          product_code: prodCode,
          product_name: resolvedName,
          design_code: desCode,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'product_code' }
      );
      if (error) throw error;

      setMappingStatusMsg({
        type: 'ok',
        text: `Mapping produk "${prodCode}" (${resolvedName}) → "${desCode}" berhasil disimpan!`,
      });
      setNewProductCode('');
      setNewProductName('');
      await fetch3DMappingData();
      onImportSuccess?.();
    } catch (err: any) {
      setMappingStatusMsg({
        type: 'err',
        text: 'Gagal menyimpan mapping produk: ' + err.message,
      });
    } finally {
      setLoading3DConfig(false);
    }
  };

  const handleDeleteProductMapping = async (productCode: string) => {
    setMappingStatusMsg(null);
    setLoading3DConfig(true);
    try {
      const { error } = await supabase
        .from('product_pallet_mappings')
        .delete()
        .eq('product_code', productCode);
      if (error) throw error;

      await fetch3DMappingData();
      onImportSuccess?.();
    } catch (err: any) {
      setMappingStatusMsg({
        type: 'err',
        text: 'Gagal menghapus mapping: ' + err.message,
      });
    } finally {
      setLoading3DConfig(false);
    }
  };

  const handleExecuteBulkPaste = async () => {
    setMappingStatusMsg(null);
    const lines = bulkPasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setMappingStatusMsg({
        type: 'err',
        text: 'Masukkan minimal 1 baris data bulk paste.',
      });
      return;
    }

    const validDesignSet = new Set(designs.map((d) => d.design_code));
    const rowsToUpsert: any[] = [];
    const unknownDesigns = new Set<string>();

    for (const line of lines) {
      // Pisahkan dengan Tab, Koma, atau Titik Koma
      const parts = line
        .split(/[\t,;]+/)
        .map((p) => p.trim())
        .filter(Boolean);

      if (parts.length < 2) continue;

      const prodCode = parts[0].toUpperCase();
      // Format 2 kolom: Kode_Produk | Kode_Desain (auto-fill product_name dari master_codes / release_suggestions)
      // Format 3 kolom: Kode_Produk | Nama_Produk | Kode_Desain
      const desCode = parts.length >= 3 ? parts[2] : parts[1];
      const prodName =
        parts.length >= 3
          ? parts[1]
          : knownProductNames[prodCode] || prodCode;

      if (!validDesignSet.has(desCode)) {
        unknownDesigns.add(desCode);
      }

      rowsToUpsert.push({
        product_code: prodCode,
        product_name: prodName,
        design_code: desCode,
        updated_at: new Date().toISOString(),
      });
    }

    if (rowsToUpsert.length === 0) {
      setMappingStatusMsg({
        type: 'err',
        text: 'Format baris tidak valid. Gunakan format: Kode_Produk [Tab/Koma] Kode_Desain',
      });
      return;
    }

    setLoading3DConfig(true);
    try {
      // Jika ada design_code baru di bulk paste yang belum terdaftar di pallet_designs, daftarkan otomatis
      if (unknownDesigns.size > 0) {
        const autoDesigns = Array.from(unknownDesigns).map((dc) => ({
          design_code: dc,
          design_name: `Desain ${dc}`,
          file_name: dc.toLowerCase().endsWith('.glb') ? dc : `${dc}.glb`,
        }));
        await supabase
          .from('pallet_designs')
          .upsert(autoDesigns, { onConflict: 'design_code' });
      }

      const { error } = await supabase
        .from('product_pallet_mappings')
        .upsert(rowsToUpsert, { onConflict: 'product_code' });
      if (error) throw error;

      setMappingStatusMsg({
        type: 'ok',
        text: `Berhasil menyimpan ${rowsToUpsert.length} mapping produk sekaligus!`,
      });
      setBulkPasteText('');
      setShowBulkPaste(false);
      await fetch3DMappingData();
      onImportSuccess?.();
    } catch (err: any) {
      setMappingStatusMsg({
        type: 'err',
        text: 'Gagal menyimpan bulk mapping: ' + err.message,
      });
    } finally {
      setLoading3DConfig(false);
    }
  };

  // ============================================================================
  // HANDLERS: SPREADSHEET IMPORT (.XLSX / .XLS / .CSV)
  // ============================================================================

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setStatusMsg(null);
    setWarnings([]);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

        if (rows.length < 2) {
          setStatusMsg({ type: 'err', text: 'File kosong atau hanya berisi header.' });
          return;
        }

        const dataRows = rows.slice(1);
        const warnList: string[] = [];

        if (importType === 'inventory') {
          const slotTracker = new Map<string, number>();
          const formatted: any[] = [];

          dataRows.forEach((r, idx) => {
            const batch = String(r[5] || '').trim();
            if (!batch) return;

            const rawLevel = String(r[2] || '').trim();
            const rawLane = String(r[3] || '').trim().toUpperCase();
            let deep = Number(r[4]) || 0;
            const rawStatus = String(r[7] || '').trim().toLowerCase();
            const dest = String(r[8] || '-').trim() || '-';

            const isStaging =
              rawLevel.toLowerCase() === 'luar rak' ||
              rawLevel === '' ||
              rawLevel === '0' ||
              !['A', 'B', 'C', 'D', 'E'].includes(rawLane);

            const status = /\b(release|rilis)\b/i.test(rawStatus)
              ? 'Release'
              : 'Quarantine';

            if (isStaging) {
              formatted.push({
                batch_id: batch,
                zone_temp: 'STAGING',
                level: 0,
                lane: 'STAGING',
                deep: 0,
                status,
                destination: dest,
                created_by: 'EXCEL_IMPORT',
              });
            } else {
              const level = Math.min(5, Math.max(1, Number(rawLevel) || 1));
              const zone_temp = ['A', 'B', 'C'].includes(rawLane) ? '30' : '25';
              const laneKey = `${level}-${rawLane}`;
              const usedCount = (slotTracker.get(laneKey) || 0) + 1;

              if (usedCount > 28) {
                warnList.push(
                  `Baris ${idx + 2}: Rak ${laneKey} melebihi kapasitas 28 (Batch ${batch} dilewati).`
                );
                return;
              }

              if (deep < 1 || deep > 28) {
                deep = usedCount;
              }
              slotTracker.set(laneKey, usedCount);

              formatted.push({
                batch_id: batch,
                zone_temp,
                level,
                lane: rawLane,
                deep,
                status,
                destination: dest,
                created_by: 'EXCEL_IMPORT',
              });
            }
          });

          const uniqueSlotSet = new Set<string>();
          const sanitized = formatted.map((item) => {
            if (item.zone_temp === 'STAGING') return item;
            let key = `${item.level}-${item.lane}-${item.deep}`;
            if (uniqueSlotSet.has(key)) {
              for (let d = 1; d <= 28; d++) {
                const altKey = `${item.level}-${item.lane}-${d}`;
                if (!uniqueSlotSet.has(altKey)) {
                  warnList.push(
                    `Slot ganda di ${key} untuk batch ${item.batch_id}, otomatis digeser ke Deep ${d}.`
                  );
                  item.deep = d;
                  key = altKey;
                  break;
                }
              }
            }
            uniqueSlotSet.add(key);
            return item;
          });

          setRawParsedData(sanitized);
          setPreviewRows(sanitized.slice(0, 10));
        } else if (importType === 'master_codes') {
          const headers = rows[0].map((h) => String(h || '').trim());
          const mapCodes = new Map<string, any>();

          dataRows.forEach((r) => {
            const code = String(r[0] || '').trim().toUpperCase();
            if (!code) return;
            const qty = Math.min(28, Math.max(1, Number(r[7]) || 1));
            const productName = String(r[1] || r[2] || code).trim();
            const ibPerOb = Math.max(0, Math.round(Number(r[2]) || 0));
            const kubikasi = Math.max(0, Number(String(r[6] || '0').replace(',', '.')) || 0);
            const ibPerBatch = Math.max(0, Math.round(Number(String(r[11] || '0').replace(/[.,\s]/g, '')) || 0));
            const ibPerPallet = Math.max(0, Math.round(Number(String(r[13] || '0').replace(/[.,\s]/g, '')) || 0));
            const bigmamaPalletsPerBatch = Math.max(
              0,
              Math.round((Number(String(r[14] || '0').replace(',', '.')) || 0) * 100) / 100
            );

            const specs: Record<string, any> = {};
            headers.forEach((h, i) => {
              if (h && r[i] !== '') specs[h] = r[i];
            });
            specs.ib_per_ob = ibPerOb;
            specs.kubikasi = kubikasi;
            specs.ib_per_batch = ibPerBatch;
            specs.ib_per_pallet = ibPerPallet;
            specs.bigmama_pallets_per_batch = bigmamaPalletsPerBatch;

            mapCodes.set(code, {
              unique_code: code,
              sku_code: String(r[1] || '').trim() || null,
              product_name: productName,
              category: String(r[2] || '').trim() || null,
              default_pallet_qty: qty,
              raw_specs: specs,
            });
          });

          const list = Array.from(mapCodes.values());
          setRawParsedData(list);
          setPreviewRows(list.slice(0, 10));
        } else if (importType === 'release_suggestions') {
          const mapBatch = new Map<string, any>();
          dataRows.forEach((r) => {
            const batch = String(r[8] || r[0] || '').trim();
            if (!batch) return;
            mapBatch.set(batch, {
              batch_id: batch,
              product_name: String(r[1] || '').trim() || null,
              default_status: 'Release',
              default_destination: String(r[9] || '-').trim() || '-',
            });
          });

          const list = Array.from(mapBatch.values());
          setRawParsedData(list);
          setPreviewRows(list.slice(0, 10));
        }

        setWarnings(warnList);
      } catch (err: any) {
        setStatusMsg({ type: 'err', text: 'Gagal membaca file: ' + err.message });
      }
    };

    reader.readAsBinaryString(file);
  };

  const executeImport = async () => {
    if (rawParsedData.length === 0) return;
    setLoading(true);
    setStatusMsg(null);

    try {
      if (importType === 'inventory') {
        if (replaceExisting) {
          const { error: delErr } = await supabase
            .from('inventory_pallets')
            .delete()
            .neq('id', '00000000-0000-0000-0000-000000000000');
          if (delErr) throw delErr;
        }

        for (let i = 0; i < rawParsedData.length; i += 200) {
          const chunk = rawParsedData.slice(i, i + 200);
          const { error } = await supabase.from('inventory_pallets').insert(chunk);
          if (error) throw error;
        }
      } else if (importType === 'master_codes') {
        const { error } = await supabase
          .from('master_codes')
          .upsert(rawParsedData, { onConflict: 'unique_code' });
        if (error) throw error;

        // Sinkronkan juga kolom G (kubikasi), L (ib_per_batch), N (ib_per_pallet) ke muat_product_specs
        const specUpserts = rawParsedData
          .map((item: any) => {
            const rs = item.raw_specs || {};
            const ibPerOb = Math.max(0, Number(rs.ib_per_ob || 0));
            const ibPerBatch = Math.max(0, Number(rs.ib_per_batch || 0));
            const ibPerPallet = Math.max(0, Number(rs.ib_per_pallet || 0));
            const bigmamaPalletsPerBatch = Math.max(0, Number(rs.bigmama_pallets_per_batch || 0));
            const kubikasi = Math.max(0, Number(rs.kubikasi || 0));
            const obPerPallet =
              ibPerOb > 0 && ibPerPallet > 0 ? Math.max(1, Math.floor(ibPerPallet / ibPerOb)) : 20;
            const defaultObPerBatch =
              ibPerOb > 0 && ibPerBatch > 0 ? Math.round(ibPerBatch / ibPerOb) : 0;
            return {
              product_code: item.unique_code,
              product_name: item.product_name || item.unique_code,
              ib_per_ob: ibPerOb,
              ob_per_pallet: obPerPallet,
              ib_per_pallet: ibPerPallet,
              ib_per_batch: ibPerBatch,
              bigmama_pallets_per_batch: bigmamaPalletsPerBatch,
              default_ob_per_batch: defaultObPerBatch,
              kubikasi_per_ob: kubikasi,
              updated_at: new Date().toISOString(),
            };
          })
          .filter((x: any) => x.product_code);
        if (specUpserts.length > 0) {
          await supabase
            .from('muat_product_specs')
            .upsert(specUpserts, { onConflict: 'product_code' });
        }
      } else if (importType === 'release_suggestions') {
        const { error } = await supabase
          .from('release_suggestions')
          .upsert(rawParsedData, { onConflict: 'batch_id' });
        if (error) throw error;
      }

      setStatusMsg({
        type: 'ok',
        text: `Berhasil mengimpor ${rawParsedData.length} baris data ke database!`,
      });
      setRawParsedData([]);
      setPreviewRows([]);
      setFileName('');
      if (onImportSuccess) onImportSuccess();
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: 'Gagal simpan ke database: ' + err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 bg-[#F7F8FA] p-4 text-[#101828] sm:p-6">
      {/* Header & Sub-Tab Switcher di dalam Tab DATA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-4 shadow-xs">
        <div>
          <h1 className="m-0 text-base font-bold text-[#101828] sm:text-lg">
            Import &amp; Sync Data
          </h1>
          <p className="mt-0.5 text-xs text-[#667085]">
            Unggah data stok/master dari Excel, atur model 3D palet, atau pantau sinkronisasi Google Sheets.
          </p>
        </div>

        <span className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] px-2.5 py-1 text-xs font-medium text-[#475467]">
          Model 3D: <b className="text-[#101828]">{designs.length}</b> · Produk Terpetakan:{' '}
          <b className="text-[#15803D]">{mappings.length}</b>
        </span>

        <div className="flex w-full flex-wrap gap-2 border-t border-[#EAECF0] pt-3">
          <button
            type="button"
            onClick={() => setActiveSection('SPREADSHEET_IMPORT')}
            className={`min-h-[38px] cursor-pointer rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeSection === 'SPREADSHEET_IMPORT'
                ? 'bg-[#15803D] text-white shadow-xs'
                : 'border border-[#E4E7EC] bg-[#F9FAFB] text-[#344054] hover:bg-[#F2F4F7]'
            }`}
          >
            Import Excel / CSV
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('PALLET_3D_MAPPING')}
            className={`min-h-[38px] cursor-pointer rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeSection === 'PALLET_3D_MAPPING'
                ? 'bg-[#15803D] text-white shadow-xs'
                : 'border border-[#E4E7EC] bg-[#F9FAFB] text-[#344054] hover:bg-[#F2F4F7]'
            }`}
          >
            Model 3D Palet (.glb)
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveSection('SHEETS_AUTOSYNC');
              fetchSyncMonitorData();
            }}
            className={`min-h-[38px] cursor-pointer rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeSection === 'SHEETS_AUTOSYNC'
                ? 'bg-[#15803D] text-white shadow-xs'
                : 'border border-[#E4E7EC] bg-[#F9FAFB] text-[#344054] hover:bg-[#F2F4F7]'
            }`}
          >
            Sync Google Sheets
          </button>
        </div>
      </div>

      {/* ======================================================================
          BAGIAN 1: DATA INGESTION HUB (EXCEL / CSV)
         ====================================================================== */}
      {activeSection === 'SPREADSHEET_IMPORT' && (
        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#ECFDF3] text-xs font-bold text-[#15803D]">
              1
            </span>
            <h2 className="m-0 text-sm font-bold text-[#101828]">Pilih Jenis Data yang Ingin Diimpor</h2>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                setImportType('inventory');
                setPreviewRows([]);
                setRawParsedData([]);
              }}
              className={`cursor-pointer rounded-xl border p-3.5 text-left transition ${
                importType === 'inventory'
                  ? 'border-[#15803D] bg-[#ECFDF3] ring-1 ring-[#A6F4C5]'
                  : 'border-[#E4E7EC] hover:bg-[#F9FAFB]'
              }`}
            >
              <div className="text-sm font-bold text-[#101828]">
                Stok Rak (DB_MASTER)
              </div>
              <div className="mt-1 text-xs text-[#667085]">
                Kolom C: Level, D: Lane, E: Deep, F: Batch, H: Status, I: Dest
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setImportType('master_codes');
                setPreviewRows([]);
                setRawParsedData([]);
              }}
              className={`cursor-pointer rounded-xl border p-3.5 text-left transition ${
                importType === 'master_codes'
                  ? 'border-[#15803D] bg-[#ECFDF3] ring-1 ring-[#A6F4C5]'
                  : 'border-[#E4E7EC] hover:bg-[#F9FAFB]'
              }`}
            >
              <div className="text-sm font-bold text-[#101828]">
                Master Kode Produk
              </div>
              <div className="mt-1 text-xs text-[#667085]">
                Kolom A: Kode · G: Kubikasi · L: IB/Batch · N: IB/Palet · O: Plt Bigmama
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setImportType('release_suggestions');
                setPreviewRows([]);
                setRawParsedData([]);
              }}
              className={`cursor-pointer rounded-xl border p-3.5 text-left transition ${
                importType === 'release_suggestions'
                  ? 'border-[#15803D] bg-[#ECFDF3] ring-1 ring-[#A6F4C5]'
                  : 'border-[#E4E7EC] hover:bg-[#F9FAFB]'
              }`}
            >
              <div className="text-sm font-bold text-[#101828]">
                Daftar Batch Rilis
              </div>
              <div className="mt-1 text-xs text-[#667085]">
                Kolom I (atau Kolom A): Daftar Batch Rilis untuk autocomplete
              </div>
            </button>
          </div>

          <div className="mt-5 flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#ECFDF3] text-xs font-bold text-[#15803D]">
              2
            </span>
            <h3 className="m-0 text-sm font-bold text-[#101828]">Unggah File Excel atau CSV</h3>
          </div>

          <div className="mt-3 rounded-xl border-2 border-dashed border-[#D0D5DD] bg-[#F9FAFB] p-6 text-center transition hover:border-[#15803D]">
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileUpload}
              className="block w-full cursor-pointer text-sm text-[#475467] file:mr-4 file:rounded-xl file:border-0 file:bg-[#101828] file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-[#1D2939]"
            />
            {fileName && (
              <p className="mt-2 text-xs font-semibold text-[#15803D]">
                File dipilih: {fileName}
              </p>
            )}
          </div>

          {importType === 'inventory' && (
            <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-[#344054]">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="rounded border-[#D0D5DD]"
              />
              <span>Hapus stok rak lama sebelum impor</span>
            </label>
          )}

          {warnings.length > 0 && (
            <div className="mt-4 max-h-32 space-y-1 overflow-y-auto rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-3 text-xs text-[#9A3412]">
              <div className="font-semibold">
                Catatan Penyesuaian Otomatis ({warnings.length}):
              </div>
              {warnings.slice(0, 10).map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          {statusMsg && (
            <div
              className={`mt-4 rounded-xl p-3 text-sm font-semibold ${
                statusMsg.type === 'ok'
                  ? 'border border-[#A6F4C5] bg-[#ECFDF3] text-[#166534]'
                  : 'border border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          {previewRows.length > 0 && (
            <div className="mt-6">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#ECFDF3] text-xs font-bold text-[#15803D]">
                    3
                  </span>
                  <span className="text-xs font-semibold text-[#475467]">
                    Pratinjau 10 dari {rawParsedData.length} baris siap impor
                  </span>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={executeImport}
                  className="min-h-[40px] cursor-pointer rounded-xl bg-[#15803D] px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#166534] disabled:opacity-50"
                >
                  {loading
                    ? 'Mengimpor...'
                    : `Simpan ${rawParsedData.length} Data ke Database`}
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[#E4E7EC]">
                <table className="min-w-full text-left text-xs">
                  <thead className="border-b border-[#E4E7EC] bg-[#F9FAFB] font-semibold text-[#475467]">
                    <tr>
                      {Object.keys(previewRows[0]).map((k) => (
                        <th key={k} className="px-3 py-2.5">
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAECF0]">
                    {previewRows.map((row, idx) => (
                      <tr key={idx}>
                        {Object.values(row).map((val: any, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 whitespace-nowrap">
                            {typeof val === 'object'
                              ? JSON.stringify(val)
                              : String(val)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================================================================
          BAGIAN 2: 3D PALLET MAPPING (DAFTAR MODEL .GLB & MAPPING PRODUK)
         ====================================================================== */}
      {activeSection === 'PALLET_3D_MAPPING' && (
        <div className="space-y-6">
          {mappingStatusMsg && (
            <div
              className={`rounded-xl p-3.5 text-xs font-bold ${
                mappingStatusMsg.type === 'ok'
                  ? 'border border-[#87BD40] bg-[#eef8df] text-[#333333]'
                  : 'border border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {mappingStatusMsg.text}
            </div>
          )}

          {/* FORM 1: DAFTAR MODEL .GLB (pallet_designs) */}
          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#333333]">
                Daftar Model Blender (.glb)
              </h2>
              <code className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-[#525252]">
                /models/*.glb
              </code>
            </div>

            <form
              onSubmit={handleSaveDesign}
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4"
            >
              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-500 uppercase">
                  Kode Desain
                </label>
                <input
                  type="text"
                  required
                  value={newDesignCode}
                  onChange={(e) => setNewDesignCode(e.target.value)}
                  placeholder="Contoh: palletA"
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm font-bold text-[#333333] focus:border-[#87BD40] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-500 uppercase">
                  Nama Tampilan
                </label>
                <input
                  type="text"
                  value={newDesignName}
                  onChange={(e) => setNewDesignName(e.target.value)}
                  placeholder="Contoh: Palet Tipe A"
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm font-bold text-[#333333] focus:border-[#87BD40] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-500 uppercase">
                  Nama File .glb (/models/)
                </label>
                <input
                  type="text"
                  value={newDesignFile}
                  onChange={(e) => setNewDesignFile(e.target.value)}
                  placeholder="Contoh: palletA.glb"
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm font-bold text-[#333333] focus:border-[#87BD40] focus:outline-none"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={loading3DConfig}
                  className="min-h-[38px] w-full cursor-pointer rounded-xl bg-[#101828] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1D2939] disabled:opacity-50"
                >
                  + Simpan Model
                </button>
              </div>
            </form>

            {/* Daftar Model .glb Terdaftar */}
            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-4">
              {designs.map((d) => {
                const usedCount = mappings.filter(
                  (m) => m.design_code === d.design_code
                ).length;
                return (
                  <div
                    key={d.design_code}
                    className="flex items-center justify-between rounded-xl border border-gray-200 bg-[#FDFDFD] px-3.5 py-2.5"
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-black text-[#333333]">
                          {d.design_code}
                        </span>
                        <span className="rounded bg-[#eef8df] px-1.5 py-0.5 text-[10px] font-bold text-[#333333]">
                          {usedCount} produk
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-500">
                        {d.design_name} • <code>/models/{d.file_name}</code>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteDesign(d.design_code)}
                      className="cursor-pointer rounded-lg px-2 py-1 text-xs font-bold text-red-600 hover:bg-red-50"
                      title="Hapus Desain"
                    >
                      X
                    </button>
                  </div>
                );
              })}
              {designs.length === 0 && (
                <div className="col-span-full rounded-xl border border-dashed border-gray-300 p-4 text-center text-xs text-gray-400">
                  Belum ada desain palet terdaftar. Tambahkan desain di atas (misal:{' '}
                  <b>reguler</b> → <b>reguler.glb</b>).
                </div>
              )}
            </div>
          </div>

          {/* FORM 2: LIST MAPPING PRODUK KE DESAIN PALET (product_pallet_mappings) */}
          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#333333]">
                Mapping Kode Produk ke Desain Palet
              </h2>

              <button
                type="button"
                onClick={() => setShowBulkPaste((v) => !v)}
                className="cursor-pointer rounded-xl border border-[#87BD40] bg-[#eef8df] px-3.5 py-1.5 text-xs font-bold text-[#333333] transition hover:bg-[#87BD40] hover:text-[#111827]"
              >
                {showBulkPaste ? 'Tutup' : 'Paste Excel'}
              </button>
            </div>

            {/* Panel Bulk Paste dari Excel / Google Sheets */}
            {showBulkPaste && (
              <div className="mt-4 rounded-xl border-2 border-[#87BD40] bg-[#FDFDFD] p-4">
                <label className="mb-2 block text-xs font-bold text-[#333333]">
                  Format: <code>Kode_Produk [Tab/Koma] Kode_Desain</code>
                </label>
                <textarea
                  rows={5}
                  value={bulkPasteText}
                  onChange={(e) => setBulkPasteText(e.target.value)}
                  placeholder={`TVTC5\treguler\nTPARC\treguler\nTCEFX\tglime\nTGLIM\tglime`}
                  className="w-full rounded-xl border border-gray-300 bg-white p-3 font-mono text-xs text-[#333333] focus:border-[#87BD40] focus:outline-none"
                />
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowBulkPaste(false)}
                    className="cursor-pointer rounded-xl border border-gray-300 px-4 py-1.5 text-xs font-bold text-gray-600"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={loading3DConfig}
                    onClick={handleExecuteBulkPaste}
                    className="cursor-pointer rounded-xl bg-[#87BD40] px-5 py-1.5 text-xs font-bold text-[#111827] shadow hover:brightness-95 disabled:opacity-50"
                  >
                    SIMPAN BULK MAPPING
                  </button>
                </div>
              </div>
            )}

            {/* Form Input Cepat Satu Produk */}
            <form
              onSubmit={handleSaveProductMapping}
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4"
            >
              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-500 uppercase">
                  Kode Produk (5 Huruf)
                </label>
                <input
                  type="text"
                  required
                  maxLength={10}
                  value={newProductCode}
                  onChange={(e) => {
                    const code = e.target.value.toUpperCase();
                    setNewProductCode(code);
                    const trimmed = code.trim();
                    if (knownProductNames[trimmed]) {
                      setNewProductName(knownProductNames[trimmed]);
                    }
                  }}
                  placeholder="Contoh: TVTC5"
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm font-bold text-[#333333] uppercase focus:border-[#87BD40] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-500 uppercase">
                  Nama Produk (Tampil di Stiker 3D)
                </label>
                <input
                  type="text"
                  value={newProductName}
                  onChange={(e) => setNewProductName(e.target.value)}
                  placeholder="Auto-fill / Ketik Nama Produk"
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm font-bold text-[#333333] focus:border-[#87BD40] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-500 uppercase">
                  Pilih Desain Palet (.glb)
                </label>
                <select
                  value={selectedDesignCode}
                  onChange={(e) => setSelectedDesignCode(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm font-bold text-[#333333] focus:border-[#87BD40] focus:outline-none"
                >
                  <option value="">-- Pilih Desain --</option>
                  {designs.map((d) => (
                    <option key={d.design_code} value={d.design_code}>
                      {d.design_code} ({d.file_name})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={loading3DConfig || designs.length === 0}
                  className="min-h-[38px] w-full cursor-pointer rounded-xl bg-[#15803D] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#166534] disabled:opacity-50"
                >
                  + Simpan Mapping
                </button>
              </div>
            </form>

            {/* Filter Pencarian & Tabel Mapping Produk */}
            <div className="mt-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-gray-500 uppercase">
                  Daftar Mapping Produk ({filteredMappings.length} dari {mappings.length})
                </span>
                <input
                  type="text"
                  value={mappingSearch}
                  onChange={(e) => setMappingSearch(e.target.value)}
                  placeholder="Cari kode produk atau desain..."
                  className="w-64 rounded-xl border border-gray-300 px-3 py-1.5 text-xs font-bold text-[#333333] focus:border-[#87BD40] focus:outline-none"
                />
              </div>

              <div className="max-h-80 overflow-y-auto rounded-xl border border-gray-200">
                <table className="min-w-full text-left text-xs">
                  <thead className="sticky top-0 bg-gray-100 font-bold text-[#333333]">
                    <tr>
                      <th className="px-4 py-2.5">Kode Produk (5 Char)</th>
                      <th className="px-4 py-2.5">Nama Produk</th>
                      <th className="px-4 py-2.5">Desain Palet (.glb)</th>
                      <th className="px-4 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredMappings.map((m) => (
                      <tr key={m.product_code} className="hover:bg-gray-50">
                        <td className="px-4 py-2.5 font-black text-[#333333]">
                          {m.product_code}
                        </td>
                        <td className="px-4 py-2.5 text-gray-600">
                          {m.product_name || '-'}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="rounded-lg border border-[#87BD40] bg-[#eef8df] px-2.5 py-0.5 font-bold text-[#333333]">
                            {m.design_code}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setNewProductCode(m.product_code);
                              setNewProductName(m.product_name || '');
                              setSelectedDesignCode(m.design_code);
                            }}
                            className="mr-3 cursor-pointer font-bold text-[#333333] hover:text-[#87BD40]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProductMapping(m.product_code)}
                            className="cursor-pointer font-bold text-red-600 hover:underline"
                          >
                            Hapus
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredMappings.length === 0 && (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-4 py-6 text-center text-xs text-gray-400"
                        >
                          Belum ada mapping kode produk yang cocok.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================================
          BAGIAN 3: MONITOR AUTO-SYNC GOOGLE SHEETS (LIVE REALTIME)
         ====================================================================== */}
      {activeSection === 'SHEETS_AUTOSYNC' && (
        <div className="space-y-5">
          {/* Active Synced Sheet Cards (Sheet Kubikasi M-O nonaktif -> DC dari Alokasi PPIC) */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                key: 'cek_rilis',
                title: '1. Cek Rilis di luar kubikasi',
                range: 'Kolom E - O',
                purpose: 'Status QC (Release / Quarantine) & Nama Produk',
              },
              {
                key: 'pending_so',
                title: '2. Pending SO',
                range: 'Kolom F - S',
                purpose: 'Stock SO Tersedia per Kode Produk & DC (Satuan IB)',
              },
              {
                key: 'master_kode',
                title: '3. Master Kode',
                range: 'Kolom A - O',
                purpose: 'IB/OB, Kubikasi m³, IB/Batch, IB/Palet & Palet Bigmama',
              },
            ].map((card) => {
              const last = latestLogBySheet[card.key] || latestLogBySheet['all'];
              return (
                <div
                  key={card.key}
                  className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-black text-[#333333]">{card.title}</span>
                    <span className="rounded-full bg-[#EDF5E3] px-2 py-0.5 text-[10px] font-extrabold text-[#223F0B]">
                      {card.range}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-gray-600">{card.purpose}</p>
                  <div className="mt-3 rounded-xl border border-gray-100 bg-[#F8FAFC] p-2.5 text-[11px]">
                    {last ? (
                      <>
                        <div className="font-bold text-[#223F0B]">
                          Sync terakhir:{' '}
                          {new Date(last.created_at).toLocaleString('id-ID')}
                        </div>
                        <div className="mt-0.5 text-gray-600">
                          {last.summary || `${last.rows_processed} baris diproses`}
                        </div>
                      </>
                    ) : (
                      <div className="font-semibold text-gray-500">
                        Belum ada log sync tercatat.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Pending SO Table */}
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#333333]">
                Pending SO Live ({filteredPendingSo.length})
              </h3>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={soSearch}
                  onChange={(e) => setSoSearch(e.target.value)}
                  placeholder="Cari kode produk / DC..."
                  className="w-56 rounded-xl border border-gray-300 px-3 py-1.5 text-xs font-bold text-[#333333] focus:border-[#87BD40] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={fetchSyncMonitorData}
                  disabled={loadingSyncMonitor}
                  className="cursor-pointer rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-[#333333] hover:bg-gray-100"
                >
                  {loadingSyncMonitor ? 'Memuat...' : 'Refresh'}
                </button>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto rounded-xl border border-gray-200">
              <table className="min-w-full text-left text-xs">
                <thead className="sticky top-0 bg-gray-100 font-bold text-[#333333]">
                  <tr>
                    <th className="px-3 py-2">Kode Produk</th>
                    <th className="px-3 py-2">Nama Produk</th>
                    <th className="px-3 py-2">DC</th>
                    <th className="px-3 py-2 text-right">Sisa SO (IB)</th>
                    <th className="px-3 py-2 text-right">Est. OB</th>
                    <th className="px-3 py-2 text-right">Jml SO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredPendingSo.slice(0, 120).map((row) => (
                    <tr key={`${row.product_code}-${row.destination}`} className="hover:bg-gray-50">
                      <td className="px-3 py-2 font-black text-[#333333]">{row.product_code}</td>
                      <td className="max-w-[260px] truncate px-3 py-2 text-gray-600">
                        {row.product_name || '-'}
                      </td>
                      <td className="px-3 py-2">
                        <span className="rounded bg-[#EDF5E3] px-2 py-0.5 text-[10px] font-extrabold text-[#223F0B]">
                          {row.destination}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-black text-[#223F0B] tabular-nums">
                        {Number(row.remaining_qty_ib || 0).toLocaleString('id-ID')} IB
                      </td>
                      <td className="px-3 py-2 text-right text-gray-600 tabular-nums">
                        {Number(row.remaining_qty_ob || 0).toLocaleString('id-ID')} OB
                      </td>
                      <td className="px-3 py-2 text-right text-gray-500 tabular-nums">
                        {row.so_count}
                      </td>
                    </tr>
                  ))}
                  {filteredPendingSo.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-xs text-gray-400">
                        Belum ada data Pending SO tersinkron.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Riwayat Log Sync Realtime */}
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="mb-3 text-base font-bold text-[#333333]">
              Riwayat Auto-Sync Terbaru ({syncLogs.length})
            </h3>
            <div className="max-h-60 overflow-y-auto rounded-xl border border-gray-200">
              <table className="min-w-full text-left text-xs">
                <thead className="sticky top-0 bg-gray-100 font-bold text-[#333333]">
                  <tr>
                    <th className="px-3 py-2">Waktu</th>
                    <th className="px-3 py-2">Sheet</th>
                    <th className="px-3 py-2">Pemicu</th>
                    <th className="px-3 py-2">Ringkasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {syncLogs.map((lg) => (
                    <tr key={lg.id} className="hover:bg-gray-50">
                      <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px] text-gray-600">
                        {new Date(lg.created_at).toLocaleString('id-ID')}
                      </td>
                      <td className="px-3 py-2 font-black text-[#333333] uppercase">
                        {lg.sheet_name}
                      </td>
                      <td className="px-3 py-2 text-gray-600">{lg.trigger_source}</td>
                      <td className="px-3 py-2 text-gray-700">{lg.summary || '-'}</td>
                    </tr>
                  ))}
                  {syncLogs.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-5 text-center text-xs text-gray-400">
                        Belum ada riwayat sync.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
