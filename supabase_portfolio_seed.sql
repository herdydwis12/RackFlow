-- ============================================================================
-- RACKRADAR V2 PORTFOLIO EDITION - DATA DUMMY STERIL (0% DATA KANTOR)
-- Jalankan SETELAH supabase_portfolio_schema.sql selesai di Supabase SQL Editor.
-- Mengisi data realistis untuk seluruh 16 menu:
--   3D Digital Twin (.glb), SHUFFLE, EYE 2D, INBOUND, MUAT, ALOKASI SPV,
--   ALOKASI PPIC, KEEP MOBIL, ORDER MOBIL, MONITOR MUAT, TV LIVE, & CHAT.
-- ============================================================================

BEGIN;

-- Bersihkan data operasional lama jika script seed dijalankan ulang
TRUNCATE TABLE
  public.loading_check_logs,
  public.loading_session_items,
  public.loading_sessions,
  public.pallet_pull_requests,
  public.live_operations_feed,
  public.fleet_dispatch_plans,
  public.ppic_allocation_ledger,
  public.spv_ready_shipments,
  public.inventory_pallets,
  public.pending_so_summary,
  public.release_suggestions
RESTART IDENTITY CASCADE;

-- ============================================================================
-- 1. PENGATURAN GLOBAL & RUANG CHAT UTAMA
-- ============================================================================
INSERT INTO public.app_settings (key, value, updated_by)
VALUES
  ('app_theme', '{"theme": "default"}'::jsonb, 'demo-seed'),
  ('christmas_theme', '{"enabled": false}'::jsonb, 'demo-seed')
ON CONFLICT (key) DO UPDATE SET
  value = EXCLUDED.value,
  updated_at = now();

INSERT INTO public.chat_rooms (id, room_type, name, description, member_ids)
VALUES (
  'global_gudang',
  'global',
  'Grup Operasional Gudang',
  'Koordinasi harian tim Forklift, Muat, SPV/QA, PPIC & Admin Logistik',
  '{}'::uuid[]
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 2. DESAIN MODEL 3D BLENDER (.GLB) & MAPPING PRODUK
-- File tersedia langsung di web-app/public/models/ (reguler.glb & glime.glb)
-- ============================================================================
INSERT INTO public.pallet_designs (design_code, design_name, file_name)
VALUES
  ('reguler', 'Palet Karton Reguler', 'reguler.glb'),
  ('glime', 'Palet Tinggi / Tall Box', 'glime.glb')
ON CONFLICT (design_code) DO UPDATE SET
  design_name = EXCLUDED.design_name,
  file_name = EXCLUDED.file_name;

-- ============================================================================
-- 3. MASTER KODE PRODUK & SPESIFIKASI MUAT / KUBIKASI (10 SKU DUMMY GENERIK)
-- ============================================================================
INSERT INTO public.master_codes (unique_code, sku_code, product_name, category, default_pallet_qty, raw_specs)
VALUES
  ('TVTC5', 'SKU-1001', 'VITAMIN C 500MG TABLET / 10X10', '30C', 4, '{"ib_per_ob": 50, "kubikasi": 0.045, "ib_per_batch": 4000, "ib_per_pallet": 1000, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 4}'::jsonb),
  ('TPARC', 'SKU-1002', 'PARACETAMOL 500MG CAPLET / 10X10', '30C', 5, '{"ib_per_ob": 40, "kubikasi": 0.052, "ib_per_batch": 4000, "ib_per_pallet": 800, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 5}'::jsonb),
  ('TAMLD', 'SKU-1003', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', '30C', 4, '{"ib_per_ob": 60, "kubikasi": 0.038, "ib_per_batch": 4800, "ib_per_pallet": 1200, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 4}'::jsonb),
  ('TOMEZ', 'SKU-1004', 'ANTACID CHEWABLE TABLET / 10X10', '30C', 6, '{"ib_per_ob": 50, "kubikasi": 0.048, "ib_per_batch": 6000, "ib_per_pallet": 1000, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 6}'::jsonb),
  ('TCALC', 'SKU-1005', 'CALCIUM LACTATE 500MG / 10X10', '30C', 4, '{"ib_per_ob": 40, "kubikasi": 0.042, "ib_per_batch": 3200, "ib_per_pallet": 800, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 4}'::jsonb),
  ('TCEFX', 'SKU-2001', 'PROBIOTIC SACHET BOX / 30 PCS', '25C', 4, '{"ib_per_ob": 30, "kubikasi": 0.055, "ib_per_batch": 2400, "ib_per_pallet": 600, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 4}'::jsonb),
  ('TGLIM', 'SKU-2002', 'ELECTROLYTE ORAL POWDER / 25 PCS', '25C', 5, '{"ib_per_ob": 50, "kubikasi": 0.040, "ib_per_batch": 5000, "ib_per_pallet": 1000, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 5}'::jsonb),
  ('TSYRP', 'SKU-2003', 'HERBAL COUGH SYRUP 120ML / BOX', '25C', 6, '{"ib_per_ob": 24, "kubikasi": 0.062, "ib_per_batch": 2880, "ib_per_pallet": 480, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 6}'::jsonb),
  ('TVITD', 'SKU-2004', 'VITAMIN D3 1000IU SOFTGEL / 30', '25C', 3, '{"ib_per_ob": 80, "kubikasi": 0.032, "ib_per_batch": 4800, "ib_per_pallet": 1600, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 3}'::jsonb),
  ('TDEXP', 'SKU-9001', 'EXPORT WELLNESS PACK 500G', '30C', 5, '{"ib_per_ob": 20, "kubikasi": 0.075, "ib_per_batch": 2000, "ib_per_pallet": 400, "ob_per_pallet": 20, "bigmama_pallets_per_batch": 5}'::jsonb)
ON CONFLICT (unique_code) DO UPDATE SET
  sku_code = EXCLUDED.sku_code,
  product_name = EXCLUDED.product_name,
  category = EXCLUDED.category,
  default_pallet_qty = EXCLUDED.default_pallet_qty,
  raw_specs = EXCLUDED.raw_specs,
  updated_at = now();

INSERT INTO public.muat_product_specs (
  product_code, product_name, suhu_pengiriman, ib_per_ob, ob_per_pallet,
  default_ob_per_batch, so_stock_ob, so_stock_ib, kubikasi_per_ob,
  ib_per_pallet, ib_per_batch, bigmama_pallets_per_batch
)
VALUES
  ('TVTC5', 'VITAMIN C 500MG TABLET / 10X10', '30 °C', 50, 20, 80, 1440, 72000, 0.045000, 1000, 4000, 4.00),
  ('TPARC', 'PARACETAMOL 500MG CAPLET / 10X10', '30 °C', 40, 20, 100, 1300, 52000, 0.052000, 800, 4000, 5.00),
  ('TAMLD', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', '30 °C', 60, 20, 80, 950, 57000, 0.038000, 1200, 4800, 4.00),
  ('TOMEZ', 'ANTACID CHEWABLE TABLET / 10X10', '30 °C', 50, 20, 120, 1100, 55000, 0.048000, 1000, 6000, 6.00),
  ('TCALC', 'CALCIUM LACTATE 500MG / 10X10', '30 °C', 40, 20, 80, 820, 32800, 0.042000, 800, 3200, 4.00),
  ('TCEFX', 'PROBIOTIC SACHET BOX / 30 PCS', '25 °C', 30, 20, 80, 760, 22800, 0.055000, 600, 2400, 4.00),
  ('TGLIM', 'ELECTROLYTE ORAL POWDER / 25 PCS', '25 °C', 50, 20, 100, 920, 46000, 0.040000, 1000, 5000, 5.00),
  ('TSYRP', 'HERBAL COUGH SYRUP 120ML / BOX', '25 °C', 24, 20, 120, 960, 23040, 0.062000, 480, 2880, 6.00),
  ('TVITD', 'VITAMIN D3 1000IU SOFTGEL / 30', '25 °C', 80, 20, 60, 580, 46400, 0.032000, 1600, 4800, 3.00),
  ('TDEXP', 'EXPORT WELLNESS PACK 500G', '30 °C', 20, 20, 100, 400, 8000, 0.075000, 400, 2000, 5.00)
ON CONFLICT (product_code) DO UPDATE SET
  product_name = EXCLUDED.product_name,
  suhu_pengiriman = EXCLUDED.suhu_pengiriman,
  ib_per_ob = EXCLUDED.ib_per_ob,
  ob_per_pallet = EXCLUDED.ob_per_pallet,
  default_ob_per_batch = EXCLUDED.default_ob_per_batch,
  so_stock_ob = EXCLUDED.so_stock_ob,
  so_stock_ib = EXCLUDED.so_stock_ib,
  kubikasi_per_ob = EXCLUDED.kubikasi_per_ob,
  ib_per_pallet = EXCLUDED.ib_per_pallet,
  ib_per_batch = EXCLUDED.ib_per_batch,
  bigmama_pallets_per_batch = EXCLUDED.bigmama_pallets_per_batch,
  updated_at = now();

INSERT INTO public.product_pallet_mappings (product_code, product_name, design_code)
VALUES
  ('TVTC5', 'VITAMIN C 500MG TABLET / 10X10', 'reguler'),
  ('TPARC', 'PARACETAMOL 500MG CAPLET / 10X10', 'reguler'),
  ('TAMLD', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', 'glime'),
  ('TOMEZ', 'ANTACID CHEWABLE TABLET / 10X10', 'reguler'),
  ('TCALC', 'CALCIUM LACTATE 500MG / 10X10', 'reguler'),
  ('TCEFX', 'PROBIOTIC SACHET BOX / 30 PCS', 'glime'),
  ('TGLIM', 'ELECTROLYTE ORAL POWDER / 25 PCS', 'glime'),
  ('TSYRP', 'HERBAL COUGH SYRUP 120ML / BOX', 'reguler'),
  ('TVITD', 'VITAMIN D3 1000IU SOFTGEL / 30', 'glime'),
  ('TDEXP', 'EXPORT WELLNESS PACK 500G', 'reguler')
ON CONFLICT (product_code) DO UPDATE SET
  product_name = EXCLUDED.product_name,
  design_code = EXCLUDED.design_code,
  updated_at = now();

-- ============================================================================
-- 4. REFERENSI STATUS QC (WAJIB DIISI SEBELUM INVENTORY PALLETS KARENA TRIGGER!)
-- ============================================================================
INSERT INTO public.release_suggestions (batch_id, product_name, default_status, default_destination)
VALUES
  -- Zone 30C (Release)
  ('HTVTC526001', 'VITAMIN C 500MG TABLET / 10X10', 'Release', 'DC1'),
  ('HTVTC526002', 'VITAMIN C 500MG TABLET / 10X10', 'Release', 'DC1'),
  ('HTVTC526003', 'VITAMIN C 500MG TABLET / 10X10', 'Release', 'DC2'),
  ('HTVTC526004', 'VITAMIN C 500MG TABLET / 10X10', 'Release', 'DC3'),
  ('HTVTC526005', 'VITAMIN C 500MG TABLET / 10X10', 'Release', '-'),
  ('HTPARC26001', 'PARACETAMOL 500MG CAPLET / 10X10', 'Release', 'DC1'),
  ('HTPARC26002', 'PARACETAMOL 500MG CAPLET / 10X10', 'Release', 'DC2'),
  ('HTPARC26003', 'PARACETAMOL 500MG CAPLET / 10X10', 'Release', 'DC3'),
  ('HTPARC26004', 'PARACETAMOL 500MG CAPLET / 10X10', 'Release', 'DC1'),
  ('HTAMLD26001', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', 'Release', 'DC1'),
  ('HTAMLD26002', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', 'Release', 'DC3'),
  ('HTAMLD26003', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', 'Release', 'DC2'),
  ('HTOMEZ26001', 'ANTACID CHEWABLE TABLET / 10X10', 'Release', 'DC1'),
  ('HTOMEZ26002', 'ANTACID CHEWABLE TABLET / 10X10', 'Release', 'DC3'),
  ('HTOMEZ26003', 'ANTACID CHEWABLE TABLET / 10X10', 'Release', 'DC2'),
  ('HTCALC26001', 'CALCIUM LACTATE 500MG / 10X10', 'Release', 'DC1'),
  ('HTCALC26002', 'CALCIUM LACTATE 500MG / 10X10', 'Release', 'DC2'),
  ('HTCALC26003', 'CALCIUM LACTATE 500MG / 10X10', 'Release', '-'),
  ('HTDEXP26001', 'EXPORT WELLNESS PACK 500G', 'Release', 'STUFFING'),
  ('HTDEXP26002', 'EXPORT WELLNESS PACK 500G', 'Release', 'STUFFING'),
  -- Zone 30C (Quarantine)
  ('HTVTC526009', 'VITAMIN C 500MG TABLET / 10X10', 'Quarantine', '-'),
  ('HTPARC26009', 'PARACETAMOL 500MG CAPLET / 10X10', 'Quarantine', '-'),
  ('HTOMEZ26009', 'ANTACID CHEWABLE TABLET / 10X10', 'Quarantine', '-'),
  ('HTCALC26009', 'CALCIUM LACTATE 500MG / 10X10', 'Quarantine', '-'),
  -- Zone 25C (Release)
  ('HTCEFX26001', 'PROBIOTIC SACHET BOX / 30 PCS', 'Release', 'DC1'),
  ('HTCEFX26002', 'PROBIOTIC SACHET BOX / 30 PCS', 'Release', 'DC2'),
  ('HTCEFX26003', 'PROBIOTIC SACHET BOX / 30 PCS', 'Release', 'DC3'),
  ('HTGLIM26001', 'ELECTROLYTE ORAL POWDER / 25 PCS', 'Release', 'DC1'),
  ('HTGLIM26002', 'ELECTROLYTE ORAL POWDER / 25 PCS', 'Release', 'DC3'),
  ('HTGLIM26003', 'ELECTROLYTE ORAL POWDER / 25 PCS', 'Release', 'DC2'),
  ('HTSYRP26001', 'HERBAL COUGH SYRUP 120ML / BOX', 'Release', 'DC1'),
  ('HTSYRP26002', 'HERBAL COUGH SYRUP 120ML / BOX', 'Release', 'DC3'),
  ('HTSYRP26003', 'HERBAL COUGH SYRUP 120ML / BOX', 'Release', 'DC2'),
  ('HTVITD26001', 'VITAMIN D3 1000IU SOFTGEL / 30', 'Release', 'DC1'),
  ('HTVITD26002', 'VITAMIN D3 1000IU SOFTGEL / 30', 'Release', 'DC2'),
  ('HTVITD26003', 'VITAMIN D3 1000IU SOFTGEL / 30', 'Release', 'DC3'),
  -- Zone 25C (Quarantine)
  ('HTCEFX26009', 'PROBIOTIC SACHET BOX / 30 PCS', 'Quarantine', '-'),
  ('HTGLIM26009', 'ELECTROLYTE ORAL POWDER / 25 PCS', 'Quarantine', '-'),
  ('HTSYRP26009', 'HERBAL COUGH SYRUP 120ML / BOX', 'Quarantine', '-'),
  -- Extra batch belum di rak (untuk coba autocomplete menu INBOUND!)
  ('HTVTC526015', 'VITAMIN C 500MG TABLET / 10X10', 'Release', 'DC1'),
  ('HTPARC26015', 'PARACETAMOL 500MG CAPLET / 10X10', 'Release', 'DC2'),
  ('HTCEFX26015', 'PROBIOTIC SACHET BOX / 30 PCS', 'Quarantine', '-'),
  ('HTSYRP26015', 'HERBAL COUGH SYRUP 120ML / BOX', 'Release', 'DC3');

-- ============================================================================
-- 5. STOK PALET DI RAK 3D & AREA TRANSIT (~182 PALET, ZONA 25°C & 30°C)
-- ============================================================================
DO $$
DECLARE
  v_seed JSONB := '[
    {"b":"HTVTC526001","z":"30","l":1,"ln":"C","q":4,"d":"DC1","h":false,"hr":null},
    {"b":"HTPARC26001","z":"30","l":1,"ln":"C","q":5,"d":"DC1","h":false,"hr":null},
    {"b":"HTAMLD26001","z":"30","l":1,"ln":"C","q":4,"d":"DC1","h":false,"hr":null},
    {"b":"HTOMEZ26001","z":"30","l":2,"ln":"C","q":6,"d":"DC1","h":false,"hr":null},
    {"b":"HTVTC526002","z":"30","l":2,"ln":"C","q":4,"d":"DC1","h":false,"hr":null},
    {"b":"HTCALC26001","z":"30","l":3,"ln":"C","q":4,"d":"DC1","h":true,"hr":"Cek sampel QC sebelum muat"},
    {"b":"HTPARC26009","z":"30","l":3,"ln":"C","q":5,"d":"-","h":false,"hr":null},
    {"b":"HTDEXP26001","z":"30","l":4,"ln":"C","q":5,"d":"STUFFING","h":false,"hr":null},
    {"b":"HTDEXP26002","z":"30","l":5,"ln":"C","q":5,"d":"STUFFING","h":false,"hr":null},

    {"b":"HTVTC526003","z":"30","l":1,"ln":"B","q":4,"d":"DC2","h":false,"hr":null},
    {"b":"HTPARC26002","z":"30","l":1,"ln":"B","q":5,"d":"DC2","h":false,"hr":null},
    {"b":"HTOMEZ26002","z":"30","l":1,"ln":"B","q":6,"d":"DC3","h":false,"hr":null},
    {"b":"HTAMLD26002","z":"30","l":2,"ln":"B","q":4,"d":"DC3","h":false,"hr":null},
    {"b":"HTCALC26002","z":"30","l":2,"ln":"B","q":4,"d":"DC2","h":false,"hr":null},
    {"b":"HTVTC526009","z":"30","l":3,"ln":"B","q":4,"d":"-","h":false,"hr":null},
    {"b":"HTOMEZ26003","z":"30","l":4,"ln":"B","q":6,"d":"DC2","h":false,"hr":null},
    {"b":"HTCALC26003","z":"30","l":5,"ln":"B","q":4,"d":"-","h":false,"hr":null},

    {"b":"HTVTC526004","z":"30","l":1,"ln":"A","q":4,"d":"DC3","h":false,"hr":null},
    {"b":"HTPARC26003","z":"30","l":1,"ln":"A","q":5,"d":"DC3","h":false,"hr":null},
    {"b":"HTAMLD26003","z":"30","l":2,"ln":"A","q":4,"d":"DC2","h":false,"hr":null},
    {"b":"HTVTC526005","z":"30","l":2,"ln":"A","q":4,"d":"-","h":false,"hr":null},
    {"b":"HTOMEZ26009","z":"30","l":3,"ln":"A","q":6,"d":"-","h":false,"hr":null},
    {"b":"HTCALC26009","z":"30","l":4,"ln":"A","q":4,"d":"-","h":false,"hr":null},

    {"b":"HTCEFX26001","z":"25","l":1,"ln":"E","q":4,"d":"DC1","h":false,"hr":null},
    {"b":"HTGLIM26001","z":"25","l":1,"ln":"E","q":5,"d":"DC1","h":false,"hr":null},
    {"b":"HTSYRP26001","z":"25","l":1,"ln":"E","q":6,"d":"DC1","h":false,"hr":null},
    {"b":"HTVITD26001","z":"25","l":2,"ln":"E","q":3,"d":"DC1","h":false,"hr":null},
    {"b":"HTCEFX26002","z":"25","l":2,"ln":"E","q":4,"d":"DC2","h":false,"hr":null},
    {"b":"HTGLIM26009","z":"25","l":3,"ln":"E","q":5,"d":"-","h":false,"hr":null},
    {"b":"HTSYRP26002","z":"25","l":4,"ln":"E","q":6,"d":"DC3","h":true,"hr":"Tahan jadwal kirim besok"},
    {"b":"HTVITD26002","z":"25","l":5,"ln":"E","q":3,"d":"DC2","h":false,"hr":null},

    {"b":"HTCEFX26003","z":"25","l":1,"ln":"D","q":4,"d":"DC3","h":false,"hr":null},
    {"b":"HTGLIM26002","z":"25","l":1,"ln":"D","q":5,"d":"DC3","h":false,"hr":null},
    {"b":"HTSYRP26003","z":"25","l":2,"ln":"D","q":6,"d":"DC2","h":false,"hr":null},
    {"b":"HTVITD26003","z":"25","l":2,"ln":"D","q":3,"d":"DC3","h":false,"hr":null},
    {"b":"HTCEFX26009","z":"25","l":3,"ln":"D","q":4,"d":"-","h":false,"hr":null},
    {"b":"HTSYRP26009","z":"25","l":4,"ln":"D","q":6,"d":"-","h":false,"hr":null},

    {"b":"HTPARC26004","z":"STAGING","l":0,"ln":"STAGING","q":5,"d":"DC1","h":false,"hr":null},
    {"b":"HTGLIM26003","z":"STAGING","l":0,"ln":"STAGING","q":5,"d":"DC2","h":false,"hr":null}
  ]'::jsonb;
  v_item JSONB;
  v_deep INT;
  v_i INT;
BEGIN
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_seed) LOOP
    IF (v_item->>'z') = 'STAGING' THEN
      FOR v_i IN 1..(v_item->>'q')::int LOOP
        INSERT INTO public.inventory_pallets (batch_id, zone_temp, level, lane, deep, destination, created_by, is_hold, hold_reason, hold_by, hold_at)
        VALUES (
          v_item->>'b', 'STAGING', 0, 'STAGING', 0, v_item->>'d', 'Demo Seed',
          (v_item->>'h')::boolean, v_item->>'hr',
          CASE WHEN (v_item->>'h')::boolean THEN 'Demo Admin' ELSE NULL END,
          CASE WHEN (v_item->>'h')::boolean THEN now() ELSE NULL END
        );
      END LOOP;
    ELSE
      SELECT COALESCE(MAX(deep), 0) INTO v_deep
      FROM public.inventory_pallets
      WHERE level = (v_item->>'l')::int
        AND lane = (v_item->>'ln')
        AND zone_temp <> 'STAGING';

      FOR v_i IN 1..(v_item->>'q')::int LOOP
        INSERT INTO public.inventory_pallets (batch_id, zone_temp, level, lane, deep, destination, created_by, is_hold, hold_reason, hold_by, hold_at)
        VALUES (
          v_item->>'b', v_item->>'z', (v_item->>'l')::int, v_item->>'ln', v_deep + v_i, v_item->>'d', 'Demo Seed',
          (v_item->>'h')::boolean, v_item->>'hr',
          CASE WHEN (v_item->>'h')::boolean THEN 'Demo Admin' ELSE NULL END,
          CASE WHEN (v_item->>'h')::boolean THEN now() ELSE NULL END
        );
      END LOOP;
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 6. PENDING SO LIVE PER PRODUK & DC (SATUAN IB)
-- ============================================================================
INSERT INTO public.pending_so_summary (
  product_code, destination, product_name, so_qty_ib, shipped_qty_ib,
  remaining_qty_ib, remaining_qty_ob, storage_temp, so_count
)
VALUES
  ('TVTC5', 'DC1', 'VITAMIN C 500MG TABLET / 10X10', 36000, 4000, 32000, 640, '30 °C', 6),
  ('TVTC5', 'DC2', 'VITAMIN C 500MG TABLET / 10X10', 24000, 4000, 20000, 400, '30 °C', 4),
  ('TVTC5', 'DC3', 'VITAMIN C 500MG TABLET / 10X10', 20000, 0, 20000, 400, '30 °C', 3),
  ('TPARC', 'DC1', 'PARACETAMOL 500MG CAPLET / 10X10', 28000, 4000, 24000, 600, '30 °C', 5),
  ('TPARC', 'DC2', 'PARACETAMOL 500MG CAPLET / 10X10', 16000, 0, 16000, 400, '30 °C', 3),
  ('TPARC', 'DC3', 'PARACETAMOL 500MG CAPLET / 10X10', 12000, 0, 12000, 300, '30 °C', 2),
  ('TAMLD', 'DC1', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', 24000, 0, 24000, 400, '30 °C', 4),
  ('TAMLD', 'DC2', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', 15000, 0, 15000, 250, '30 °C', 2),
  ('TAMLD', 'DC3', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', 18000, 0, 18000, 300, '30 °C', 3),
  ('TOMEZ', 'DC1', 'ANTACID CHEWABLE TABLET / 10X10', 25000, 0, 25000, 500, '30 °C', 4),
  ('TOMEZ', 'DC2', 'ANTACID CHEWABLE TABLET / 10X10', 15000, 0, 15000, 300, '30 °C', 2),
  ('TOMEZ', 'DC3', 'ANTACID CHEWABLE TABLET / 10X10', 15000, 0, 15000, 300, '30 °C', 3),
  ('TCALC', 'DC1', 'CALCIUM LACTATE 500MG / 10X10', 16000, 0, 16000, 400, '30 °C', 3),
  ('TCALC', 'DC2', 'CALCIUM LACTATE 500MG / 10X10', 16800, 0, 16800, 420, '30 °C', 3),
  ('TCEFX', 'DC1', 'PROBIOTIC SACHET BOX / 30 PCS', 9600, 0, 9600, 320, '25 °C', 3),
  ('TCEFX', 'DC2', 'PROBIOTIC SACHET BOX / 30 PCS', 7200, 0, 7200, 240, '25 °C', 2),
  ('TCEFX', 'DC3', 'PROBIOTIC SACHET BOX / 30 PCS', 6000, 0, 6000, 200, '25 °C', 2),
  ('TGLIM', 'DC1', 'ELECTROLYTE ORAL POWDER / 25 PCS', 20000, 0, 20000, 400, '25 °C', 4),
  ('TGLIM', 'DC2', 'ELECTROLYTE ORAL POWDER / 25 PCS', 12000, 0, 12000, 240, '25 °C', 2),
  ('TGLIM', 'DC3', 'ELECTROLYTE ORAL POWDER / 25 PCS', 14000, 0, 14000, 280, '25 °C', 3),
  ('TSYRP', 'DC1', 'HERBAL COUGH SYRUP 120ML / BOX', 11520, 0, 11520, 480, '25 °C', 4),
  ('TSYRP', 'DC2', 'HERBAL COUGH SYRUP 120ML / BOX', 5760, 0, 5760, 240, '25 °C', 2),
  ('TSYRP', 'DC3', 'HERBAL COUGH SYRUP 120ML / BOX', 5760, 0, 5760, 240, '25 °C', 2),
  ('TVITD', 'DC1', 'VITAMIN D3 1000IU SOFTGEL / 30', 19200, 0, 19200, 240, '25 °C', 3),
  ('TVITD', 'DC2', 'VITAMIN D3 1000IU SOFTGEL / 30', 14400, 0, 14400, 180, '25 °C', 2),
  ('TVITD', 'DC3', 'VITAMIN D3 1000IU SOFTGEL / 30', 12800, 0, 12800, 160, '25 °C', 2);

-- ============================================================================
-- 7. ALOKASI SPV SIAP KIRIM & ALOKASI HARIAN PPIC (UNTUK PPIC, KEEP & ORDER MOBIL)
-- ============================================================================
INSERT INTO public.spv_ready_shipments (
  ready_date, product_code, product_name, batch_id, qty_ib, qty_ob,
  rack_location, status, allocated_destination, submitted_by
)
VALUES
  (CURRENT_DATE, 'TVTC5', 'VITAMIN C 500MG TABLET / 10X10', 'HTVTC526001', 4000, 80, 'C-1', 'ALLOCATED', 'DC1', 'Demo SPV'),
  (CURRENT_DATE, 'TVTC5', 'VITAMIN C 500MG TABLET / 10X10', 'HTVTC526002', 4000, 80, 'C-2', 'ALLOCATED', 'DC1', 'Demo SPV'),
  (CURRENT_DATE, 'TPARC', 'PARACETAMOL 500MG CAPLET / 10X10', 'HTPARC26001', 4000, 100, 'C-1', 'ALLOCATED', 'DC1', 'Demo SPV'),
  (CURRENT_DATE, 'TAMLD', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', 'HTAMLD26001', 4800, 80, 'C-1', 'ALLOCATED', 'DC1', 'Demo SPV'),
  (CURRENT_DATE, 'TOMEZ', 'ANTACID CHEWABLE TABLET / 10X10', 'HTOMEZ26001', 6000, 120, 'C-2', 'ALLOCATED', 'DC1', 'Demo SPV'),
  (CURRENT_DATE, 'TCEFX', 'PROBIOTIC SACHET BOX / 30 PCS', 'HTCEFX26001', 2400, 80, 'E-1', 'ALLOCATED', 'DC1', 'Demo SPV'),
  (CURRENT_DATE, 'TGLIM', 'ELECTROLYTE ORAL POWDER / 25 PCS', 'HTGLIM26001', 5000, 100, 'E-1', 'ALLOCATED', 'DC1', 'Demo SPV'),
  (CURRENT_DATE, 'TSYRP', 'HERBAL COUGH SYRUP 120ML / BOX', 'HTSYRP26001', 2880, 120, 'E-1', 'ALLOCATED', 'DC1', 'Demo SPV'),
  (CURRENT_DATE, 'TVTC5', 'VITAMIN C 500MG TABLET / 10X10', 'HTVTC526003', 4000, 80, 'B-1', 'ALLOCATED', 'DC2', 'Demo SPV'),
  (CURRENT_DATE, 'TPARC', 'PARACETAMOL 500MG CAPLET / 10X10', 'HTPARC26002', 4000, 100, 'B-1', 'ALLOCATED', 'DC2', 'Demo SPV'),
  (CURRENT_DATE, 'TSYRP', 'HERBAL COUGH SYRUP 120ML / BOX', 'HTSYRP26003', 2880, 120, 'D-2', 'ALLOCATED', 'DC2', 'Demo SPV'),
  (CURRENT_DATE, 'TOMEZ', 'ANTACID CHEWABLE TABLET / 10X10', 'HTOMEZ26002', 6000, 120, 'B-1', 'ALLOCATED', 'DC3', 'Demo SPV'),
  (CURRENT_DATE, 'TGLIM', 'ELECTROLYTE ORAL POWDER / 25 PCS', 'HTGLIM26002', 5000, 100, 'D-1', 'ALLOCATED', 'DC3', 'Demo SPV'),
  (CURRENT_DATE, 'TCEFX', 'PROBIOTIC SACHET BOX / 30 PCS', 'HTCEFX26003', 2400, 80, 'D-1', 'ALLOCATED', 'DC3', 'Demo SPV'),
  (CURRENT_DATE, 'TVITD', 'VITAMIN D3 1000IU SOFTGEL / 30', 'HTVITD26003', 4800, 60, 'D-2', 'READY', NULL, 'Demo SPV');

INSERT INTO public.ppic_allocation_ledger (
  entry_date, destination, product_code, product_name, entry_type,
  delta_batches, delta_ib, notes, created_by
)
VALUES
  (CURRENT_DATE, 'DC1', 'TVTC5', 'VITAMIN C 500MG TABLET / 10X10', 'ALLOCATE', 2, 8000, 'Alokasi demo DC1', 'Demo PPIC'),
  (CURRENT_DATE, 'DC1', 'TPARC', 'PARACETAMOL 500MG CAPLET / 10X10', 'ALLOCATE', 2, 8000, 'Alokasi demo DC1', 'Demo PPIC'),
  (CURRENT_DATE, 'DC1', 'TAMLD', 'HERBAL MULTIVITAMIN CAPSULE / 10X10', 'ALLOCATE', 1, 4800, 'Alokasi demo DC1', 'Demo PPIC'),
  (CURRENT_DATE, 'DC1', 'TOMEZ', 'ANTACID CHEWABLE TABLET / 10X10', 'ALLOCATE', 1, 6000, 'Alokasi demo DC1', 'Demo PPIC'),
  (CURRENT_DATE, 'DC1', 'TCEFX', 'PROBIOTIC SACHET BOX / 30 PCS', 'ALLOCATE', 1, 2400, 'Alokasi demo DC1', 'Demo PPIC'),
  (CURRENT_DATE, 'DC1', 'TGLIM', 'ELECTROLYTE ORAL POWDER / 25 PCS', 'ALLOCATE', 1, 5000, 'Alokasi demo DC1', 'Demo PPIC'),
  (CURRENT_DATE, 'DC1', 'TSYRP', 'HERBAL COUGH SYRUP 120ML / BOX', 'ALLOCATE', 1, 2880, 'Alokasi demo DC1', 'Demo PPIC'),
  (CURRENT_DATE, 'DC1', 'TVITD', 'VITAMIN D3 1000IU SOFTGEL / 30', 'ALLOCATE', 1, 4800, 'Alokasi demo DC1', 'Demo PPIC'),

  (CURRENT_DATE, 'DC2', 'TVTC5', 'VITAMIN C 500MG TABLET / 10X10', 'ALLOCATE', 1, 4000, 'Alokasi demo DC2', 'Demo PPIC'),
  (CURRENT_DATE, 'DC2', 'TPARC', 'PARACETAMOL 500MG CAPLET / 10X10', 'ALLOCATE', 1, 4000, 'Alokasi demo DC2', 'Demo PPIC'),
  (CURRENT_DATE, 'DC2', 'TOMEZ', 'ANTACID CHEWABLE TABLET / 10X10', 'ALLOCATE', 1, 6000, 'Alokasi demo DC2', 'Demo PPIC'),
  (CURRENT_DATE, 'DC2', 'TSYRP', 'HERBAL COUGH SYRUP 120ML / BOX', 'ALLOCATE', 1, 2880, 'Alokasi demo DC2', 'Demo PPIC'),

  (CURRENT_DATE, 'DC3', 'TVTC5', 'VITAMIN C 500MG TABLET / 10X10', 'ALLOCATE', 1, 4000, 'Alokasi demo DC3', 'Demo PPIC'),
  (CURRENT_DATE, 'DC3', 'TPARC', 'PARACETAMOL 500MG CAPLET / 10X10', 'ALLOCATE', 1, 4000, 'Alokasi demo DC3', 'Demo PPIC'),
  (CURRENT_DATE, 'DC3', 'TOMEZ', 'ANTACID CHEWABLE TABLET / 10X10', 'ALLOCATE', 1, 6000, 'Alokasi demo DC3', 'Demo PPIC'),
  (CURRENT_DATE, 'DC3', 'TCEFX', 'PROBIOTIC SACHET BOX / 30 PCS', 'ALLOCATE', 1, 2400, 'Alokasi demo DC3', 'Demo PPIC'),
  (CURRENT_DATE, 'DC3', 'TGLIM', 'ELECTROLYTE ORAL POWDER / 25 PCS', 'ALLOCATE', 1, 5000, 'Alokasi demo DC3', 'Demo PPIC');

-- ============================================================================
-- 8. CONTOH 3 BINTANG REQUEST TURUN (EMAS=ADMIN, BIRU=SPV/QA, UNGU=OPERATOR)
-- ============================================================================
INSERT INTO public.pallet_pull_requests (
  batch_id, product_code, destination, requested_by, rack_location,
  status, requester_name, requester_dept, request_source_role, reason_category, reason_detail
)
VALUES
  ('HTVTC526001', 'TVTC5', 'DC1', 'Demo Operator', 'Rak C-1', 'PENDING', 'Andi (Muat)', 'MUAT', 'operator', 'Muat Pengiriman', 'Prioritas truk DC1 gelombang pagi'),
  ('HTCEFX26001', 'TCEFX', 'DC1', 'Demo SPV', 'Rak E-1', 'PENDING', 'Sinta (QA)', 'QA', 'spv_qa_prod', 'Sampling QA', 'Ambil 2 box sampel stabilitas'),
  ('HTOMEZ26002', 'TOMEZ', 'DC3', 'Demo Admin', 'Rak B-1', 'PENDING', 'Admin Logistik', 'ADMIN', 'admin', 'Permintaan Ekspedisi', 'Tambahan muatan FUSO DC3');

-- ============================================================================
-- 9. CONTOH RENCANA ARMADA HARI INI (UNTUK MENU KEEP MOBIL) & TV LIVE
-- ============================================================================
INSERT INTO public.fleet_dispatch_plans (
  plan_date, destination, bigmama_enabled, bigmama_max_pallets, bigmama_pallets_used,
  bigmama_m3, total_balance_ib, total_balance_m3, keep_today_ib, keep_today_m3,
  remaining_m3, count_bigmama, count_cdd, count_fuso, count_bup, trucks_detail, updated_by
)
VALUES
  (
    CURRENT_DATE, 'DC1', true, 36, 32, 34.5, 41880, 56.2, 0, 0, 21.7,
    1, 0, 1, 0,
    '[{"id":"BM-1","type":"BIGMAMA","label":"Bigmama 1 (DC1)","loaded":true},{"id":"FUSO-1","type":"FUSO","label":"FUSO 1 (DC1)","loaded":false}]'::jsonb,
    'Demo Admin'
  ),
  (
    CURRENT_DATE, 'DC3', true, 36, 20, 22.4, 21400, 22.4, 0, 0, 0,
    1, 0, 0, 0,
    '[{"id":"BM-2","type":"BIGMAMA","label":"Bigmama 2 (DC3)","loaded":false}]'::jsonb,
    'Demo Admin'
  )
ON CONFLICT (plan_date, destination) DO NOTHING;

INSERT INTO public.live_operations_feed (
  event_type, batch_id, product_code, product_name, qty_pallets,
  from_loc, to_loc, door_mode, status, destination, operator_name
)
VALUES
  ('UNLOAD', 'HTPARC26004', 'TPARC', 'PARACETAMOL 500MG CAPLET / 10X10', 5, '1-C', 'STAGING', 'front', 'Release', 'DC1', 'Budi Forklift'),
  ('INBOUND', 'HTVITD26003', 'TVITD', 'VITAMIN D3 1000IU SOFTGEL / 30', 3, 'Pintu Belakang', '2-D', 'back', 'Release', 'DC3', 'Rizky Forklift');

INSERT INTO public.live_loading_state (
  destination, is_active, operator_name, no_kendaraan, vehicle_type,
  current_batch_id, current_product_code, current_product_name, current_pallet_no,
  total_batches, total_ob_planned, total_ob_loaded, total_ob_remaining,
  total_pallets_planned, total_pallets_loaded, total_ib_planned, total_ib_loaded,
  total_kubikasi, last_action_text, started_at
)
VALUES (
  'JAKARTA', true, 'Andi Muat', 'B 9124 TXD', 'FUSO',
  'HTPARC26004', 'TPARC', 'PARACETAMOL 500MG CAPLET / 10X10', 3,
  2, 180, 120, 60, 9, 6, 8000, 5200, 11.8,
  'Palet #3 HTPARC26004 masuk ke truk FUSO DC1', now() - interval '8 minutes'
)
ON CONFLICT (destination) DO UPDATE SET
  is_active = EXCLUDED.is_active,
  operator_name = EXCLUDED.operator_name,
  no_kendaraan = EXCLUDED.no_kendaraan,
  vehicle_type = EXCLUDED.vehicle_type,
  current_batch_id = EXCLUDED.current_batch_id,
  current_product_code = EXCLUDED.current_product_code,
  current_product_name = EXCLUDED.current_product_name,
  current_pallet_no = EXCLUDED.current_pallet_no,
  total_batches = EXCLUDED.total_batches,
  total_ob_planned = EXCLUDED.total_ob_planned,
  total_ob_loaded = EXCLUDED.total_ob_loaded,
  total_ob_remaining = EXCLUDED.total_ob_remaining,
  total_pallets_planned = EXCLUDED.total_pallets_planned,
  total_pallets_loaded = EXCLUDED.total_pallets_loaded,
  total_ib_planned = EXCLUDED.total_ib_planned,
  total_ib_loaded = EXCLUDED.total_ib_loaded,
  total_kubikasi = EXCLUDED.total_kubikasi,
  last_action_text = EXCLUDED.last_action_text,
  updated_at = now();

INSERT INTO public.audit_logs (batch_id, activity, from_loc, to_loc, status, destination, user_name)
VALUES
  ('HTPARC26004', 'UNLOAD', '1-C', 'staging', 'Release', 'DC1', 'Budi Forklift'),
  ('HTVITD26003', 'INBOUND', 'Pintu Belakang', '2-D', 'Release', 'DC3', 'Rizky Forklift'),
  ('HTCALC26001', 'HOLD', '-', 'Cek sampel QC sebelum muat', 'HOLD', 'DC1', 'Demo Admin');

COMMIT;

-- ============================================================================
-- LANGKAH TAMBAHAN SETELAH BUAT 4 USER DI AUTHENTICATION -> USERS:
-- Jalankan query di bawah ini SEKALI setelah Anda membuat 4 email demo:
--   1. admin@demo.rackradar.app
--   2. operator@demo.rackradar.app
--   3. spv@demo.rackradar.app
--   4. ppic@demo.rackradar.app
-- ============================================================================
/*
UPDATE public.user_profiles p
SET
  full_name = CASE u.email
    WHEN 'admin@demo.rackradar.app' THEN 'Admin Logistik (Demo)'
    WHEN 'operator@demo.rackradar.app' THEN 'Operator Forklift (Demo)'
    WHEN 'spv@demo.rackradar.app' THEN 'SPV / QA Gudang (Demo)'
    WHEN 'ppic@demo.rackradar.app' THEN 'Planner PPIC (Demo)'
    ELSE p.full_name
  END,
  role = CASE u.email
    WHEN 'admin@demo.rackradar.app' THEN 'admin'
    WHEN 'operator@demo.rackradar.app' THEN 'operator'
    WHEN 'spv@demo.rackradar.app' THEN 'spv_qa_prod'
    WHEN 'ppic@demo.rackradar.app' THEN 'ppic'
    ELSE p.role
  END,
  is_active = true
FROM auth.users u
WHERE u.id = p.id
  AND u.email IN (
    'admin@demo.rackradar.app',
    'operator@demo.rackradar.app',
    'spv@demo.rackradar.app',
    'ppic@demo.rackradar.app'
  );
*/
