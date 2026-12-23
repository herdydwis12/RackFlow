-- ============================================================================
-- RACKRADAR V2 PORTFOLIO EDITION - FULL DATABASE SCHEMA (100% STERIL / 0 DATA KANTOR)
-- Jalankan 1x di Supabase SQL Editor pada project portofolio baru Anda.
-- Mencakup: 23 Tabel, Constraints, Indexes, Semua RPC, Triggers, RLS, Storage & Realtime.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. TABLES (23 TABEL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.app_settings (
  key text NOT NULL,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_settings_pkey PRIMARY KEY (key)
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  batch_id text NOT NULL,
  activity text NOT NULL,
  from_loc text NOT NULL,
  to_loc text NOT NULL,
  status text DEFAULT '-'::text,
  destination text DEFAULT '-'::text,
  user_name text NOT NULL DEFAULT '-'::text,
  CONSTRAINT audit_logs_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.chat_rooms (
  id text NOT NULL,
  room_type text NOT NULL,
  name text NOT NULL,
  description text,
  member_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_rooms_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.fleet_dispatch_plans (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  plan_date date NOT NULL,
  destination text NOT NULL,
  bigmama_enabled boolean NOT NULL DEFAULT false,
  bigmama_max_pallets integer NOT NULL DEFAULT 36,
  bigmama_pallets_used numeric(8, 2) NOT NULL DEFAULT 0,
  bigmama_m3 numeric(10, 3) NOT NULL DEFAULT 0,
  total_balance_ib integer NOT NULL DEFAULT 0,
  total_balance_m3 numeric(10, 3) NOT NULL DEFAULT 0,
  keep_today_ib integer NOT NULL DEFAULT 0,
  keep_today_m3 numeric(10, 3) NOT NULL DEFAULT 0,
  remaining_m3 numeric(10, 3) NOT NULL DEFAULT 0,
  count_bigmama integer NOT NULL DEFAULT 0,
  count_cdd integer NOT NULL DEFAULT 0,
  count_fuso integer NOT NULL DEFAULT 0,
  count_bup integer NOT NULL DEFAULT 0,
  trucks_detail jsonb NOT NULL DEFAULT '[]'::jsonb,
  bigmama_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  keep_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  updated_by text,
  updated_by_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fleet_dispatch_plans_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.inventory_pallets (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  batch_id text NOT NULL,
  zone_temp text NOT NULL,
  level integer NOT NULL,
  lane text NOT NULL,
  deep integer NOT NULL,
  status text NOT NULL DEFAULT 'Quarantine'::text,
  destination text NOT NULL DEFAULT '-'::text,
  created_by text DEFAULT '-'::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  is_hold boolean NOT NULL DEFAULT false,
  hold_reason text,
  hold_by text,
  hold_at timestamptz,
  CONSTRAINT inventory_pallets_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.live_loading_state (
  destination text NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  operator_name text NOT NULL DEFAULT ''::text,
  no_kendaraan text NOT NULL DEFAULT ''::text,
  current_batch_id text,
  current_product_code text,
  current_product_name text,
  current_pallet_no integer,
  total_batches integer NOT NULL DEFAULT 0,
  total_ob_planned integer NOT NULL DEFAULT 0,
  total_ob_loaded integer NOT NULL DEFAULT 0,
  total_ob_remaining integer NOT NULL DEFAULT 0,
  total_pallets_planned integer NOT NULL DEFAULT 0,
  total_pallets_loaded integer NOT NULL DEFAULT 0,
  ppic_target_ob integer NOT NULL DEFAULT 0,
  items_summary jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_action_text text NOT NULL DEFAULT ''::text,
  started_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  rows_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  vehicle_type text NOT NULL DEFAULT 'CDD'::text,
  kir_date date,
  loading_date date,
  total_ib_planned integer NOT NULL DEFAULT 0,
  total_ib_loaded integer NOT NULL DEFAULT 0,
  total_kubikasi numeric(10, 3) NOT NULL DEFAULT 0,
  CONSTRAINT live_loading_state_pkey PRIMARY KEY (destination)
);

CREATE TABLE IF NOT EXISTS public.live_operations_feed (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  batch_id text NOT NULL DEFAULT ''::text,
  product_code text,
  product_name text,
  qty_pallets integer NOT NULL DEFAULT 1,
  from_loc text NOT NULL DEFAULT ''::text,
  to_loc text NOT NULL DEFAULT ''::text,
  door_mode text NOT NULL DEFAULT 'front'::text,
  status text NOT NULL DEFAULT 'Release'::text,
  destination text NOT NULL DEFAULT '-'::text,
  operator_name text NOT NULL DEFAULT 'Operator'::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_operations_feed_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.loading_check_logs (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  session_id uuid NOT NULL,
  load_sequence integer NOT NULL,
  batch_id text NOT NULL,
  product_code text NOT NULL,
  item_type text NOT NULL,
  pallet_no integer,
  planned_qty integer NOT NULL,
  loaded_qty integer NOT NULL,
  unit text NOT NULL,
  is_partial boolean NOT NULL DEFAULT false,
  checked_by text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loading_check_logs_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.loading_session_items (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  row_order integer NOT NULL,
  product_code text NOT NULL,
  batch_id text NOT NULL,
  suhu_pengiriman text NOT NULL DEFAULT '30 °C'::text,
  ob_per_batch integer NOT NULL DEFAULT 0,
  ib_per_ob integer NOT NULL DEFAULT 0,
  eceran_planned integer NOT NULL DEFAULT 0,
  eceran_loaded integer NOT NULL DEFAULT 0,
  eceran_checked boolean NOT NULL DEFAULT false,
  eceran_checked_at timestamptz,
  eceran_load_seq integer,
  ob_per_pallet integer NOT NULL DEFAULT 20,
  jumlah_ib_planned integer NOT NULL DEFAULT 0,
  jumlah_ib_loaded integer NOT NULL DEFAULT 0,
  sisa_belum_shipping integer NOT NULL DEFAULT 0,
  rack_location text,
  qc_status text,
  so_available boolean DEFAULT true,
  paraf_checker text,
  pallets_data jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loading_session_items_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.loading_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  doc_code text NOT NULL,
  destination text NOT NULL,
  loading_date date NOT NULL DEFAULT CURRENT_DATE,
  start_time timestamptz NOT NULL DEFAULT now(),
  end_time timestamptz,
  no_surat_jalan text,
  no_kendaraan text,
  no_muat_segel text,
  admin_logistik text,
  operator_logistik text NOT NULL,
  spv_logistik text,
  user_id uuid,
  status text NOT NULL DEFAULT 'SAVED'::text,
  total_ob_planned integer NOT NULL DEFAULT 0,
  total_ob_loaded integer NOT NULL DEFAULT 0,
  total_ib_loaded integer NOT NULL DEFAULT 0,
  total_pallets_loaded integer NOT NULL DEFAULT 0,
  total_kubikasi numeric(10, 2),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  vehicle_type text DEFAULT 'CDD'::text,
  kir_date date,
  CONSTRAINT loading_sessions_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.master_codes (
  unique_code text NOT NULL,
  sku_code text,
  product_name text NOT NULL,
  category text,
  default_pallet_qty integer NOT NULL DEFAULT 1,
  raw_specs jsonb DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT master_codes_pkey PRIMARY KEY (unique_code)
);

CREATE TABLE IF NOT EXISTS public.muat_product_specs (
  product_code text NOT NULL,
  product_name text,
  suhu_pengiriman text NOT NULL DEFAULT '30 °C'::text,
  ib_per_ob integer NOT NULL DEFAULT 1,
  ob_per_pallet integer NOT NULL DEFAULT 20,
  default_ob_per_batch integer NOT NULL DEFAULT 0,
  so_stock_ob integer NOT NULL DEFAULT 0,
  so_stock_ib integer NOT NULL DEFAULT 0,
  so_number text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  kubikasi_per_ob numeric(12, 6) NOT NULL DEFAULT 0,
  ib_per_pallet integer NOT NULL DEFAULT 0,
  ib_per_batch integer NOT NULL DEFAULT 0,
  bigmama_pallets_per_batch numeric(6, 2) NOT NULL DEFAULT 0,
  CONSTRAINT muat_product_specs_pkey PRIMARY KEY (product_code)
);

CREATE TABLE IF NOT EXISTS public.pallet_designs (
  design_code text NOT NULL,
  design_name text NOT NULL,
  file_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pallet_designs_pkey PRIMARY KEY (design_code)
);

CREATE TABLE IF NOT EXISTS public.pallet_pull_requests (
  batch_id text NOT NULL,
  product_code text,
  destination text NOT NULL DEFAULT 'JAKARTA'::text,
  requested_by text NOT NULL DEFAULT 'Operator'::text,
  requested_by_id uuid,
  rack_location text,
  status text NOT NULL DEFAULT 'PENDING'::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  fulfilled_at timestamptz,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  requester_name text NOT NULL DEFAULT ''::text,
  requester_dept text NOT NULL DEFAULT 'MUAT'::text,
  request_source_role text NOT NULL DEFAULT 'operator'::text,
  reason_category text NOT NULL DEFAULT 'Muat Pengiriman'::text,
  reason_detail text,
  fulfilled_by text,
  duration_seconds integer,
  CONSTRAINT pallet_pull_requests_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.pending_so_summary (
  product_code text NOT NULL,
  destination text NOT NULL,
  product_name text,
  so_qty_ib numeric NOT NULL DEFAULT 0,
  shipped_qty_ib numeric NOT NULL DEFAULT 0,
  remaining_qty_ib numeric NOT NULL DEFAULT 0,
  remaining_qty_ob integer NOT NULL DEFAULT 0,
  storage_temp text,
  so_count integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pending_so_summary_pkey PRIMARY KEY (product_code, destination)
);

CREATE TABLE IF NOT EXISTS public.ppic_allocation_ledger (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  destination text NOT NULL,
  product_code text NOT NULL,
  product_name text,
  entry_type text NOT NULL DEFAULT 'ALLOCATE'::text,
  delta_batches integer NOT NULL DEFAULT 0,
  ref_doc_code text,
  notes text,
  created_by text,
  created_by_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  delta_ib integer NOT NULL DEFAULT 0,
  CONSTRAINT ppic_allocation_ledger_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.ppic_shipment_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  destination text NOT NULL,
  product_code text NOT NULL,
  batch_id text NOT NULL DEFAULT ''::text,
  requested_ob integer NOT NULL DEFAULT 0,
  ib_per_ob integer NOT NULL DEFAULT 0,
  eceran integer NOT NULL DEFAULT 0,
  ob_per_pallet integer NOT NULL DEFAULT 0,
  suhu_pengiriman text NOT NULL DEFAULT '30 °C'::text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ppic_shipment_requests_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.product_pallet_mappings (
  product_code text NOT NULL,
  product_name text,
  design_code text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_pallet_mappings_pkey PRIMARY KEY (product_code)
);

CREATE TABLE IF NOT EXISTS public.release_suggestions (
  batch_id text NOT NULL,
  product_name text,
  default_status text DEFAULT 'Quarantine'::text,
  default_destination text DEFAULT '-'::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT release_suggestions_pkey PRIMARY KEY (batch_id)
);

CREATE TABLE IF NOT EXISTS public.sheet_sync_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  sheet_name text NOT NULL,
  trigger_source text NOT NULL DEFAULT 'apps_script'::text,
  rows_processed integer NOT NULL DEFAULT 0,
  rows_updated integer NOT NULL DEFAULT 0,
  summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sheet_sync_logs_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.spv_ready_shipments (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  ready_date date NOT NULL DEFAULT CURRENT_DATE,
  product_code text NOT NULL,
  product_name text,
  batch_id text NOT NULL,
  qty_ib integer NOT NULL DEFAULT 0,
  qty_ob integer NOT NULL DEFAULT 0,
  rack_location text,
  status text NOT NULL DEFAULT 'READY'::text,
  allocated_destination text,
  notes text,
  submitted_by text,
  submitted_by_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT spv_ready_shipments_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid NOT NULL,
  employee_id text,
  full_name text NOT NULL,
  role text NOT NULL DEFAULT 'operator'::text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  allowed_menus text[],
  allowed_permissions text[],
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_profiles_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.warehouse_messages (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  sender_name text NOT NULL,
  sender_role text NOT NULL DEFAULT 'operator'::text,
  message text NOT NULL,
  batch_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  room_id text NOT NULL DEFAULT 'global_gudang'::text,
  reply_to_id uuid,
  reply_to_sender text,
  reply_to_preview text,
  attachment_url text,
  attachment_name text,
  attachment_type text,
  CONSTRAINT warehouse_messages_pkey PRIMARY KEY (id)
);

-- ============================================================================
-- 2. CONSTRAINTS (UNIQUE, CHECK, FOREIGN KEY)
-- ============================================================================

DO $$ BEGIN
  ALTER TABLE public.fleet_dispatch_plans ADD CONSTRAINT uq_fleet_dispatch_plans_date_dest UNIQUE (plan_date, destination);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_employee_id_key UNIQUE (employee_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.chat_rooms ADD CONSTRAINT chat_rooms_room_type_check CHECK ((room_type = ANY (ARRAY['global'::text, 'group'::text, 'dm'::text, 'self'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.fleet_dispatch_plans ADD CONSTRAINT fleet_dispatch_plans_bigmama_max_pallets_check CHECK (((bigmama_max_pallets >= 0) AND (bigmama_max_pallets <= 100)));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.fleet_dispatch_plans ADD CONSTRAINT fleet_dispatch_plans_count_bigmama_check CHECK ((count_bigmama >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.fleet_dispatch_plans ADD CONSTRAINT fleet_dispatch_plans_count_bup_check CHECK ((count_bup >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.fleet_dispatch_plans ADD CONSTRAINT fleet_dispatch_plans_count_cdd_check CHECK ((count_cdd >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.fleet_dispatch_plans ADD CONSTRAINT fleet_dispatch_plans_count_fuso_check CHECK ((count_fuso >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.fleet_dispatch_plans ADD CONSTRAINT fleet_dispatch_plans_destination_check CHECK ((destination = ANY (ARRAY['DC1'::text, 'DC2'::text, 'DC3'::text, 'STUFFING'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.inventory_pallets ADD CONSTRAINT inventory_pallets_deep_check CHECK (((deep >= 0) AND (deep <= 28)));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.inventory_pallets ADD CONSTRAINT inventory_pallets_lane_check CHECK ((lane = ANY (ARRAY['A'::text, 'B'::text, 'C'::text, 'D'::text, 'E'::text, 'STAGING'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.inventory_pallets ADD CONSTRAINT inventory_pallets_level_check CHECK (((level >= 0) AND (level <= 5)));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.inventory_pallets ADD CONSTRAINT inventory_pallets_status_check CHECK ((status = ANY (ARRAY['Release'::text, 'Quarantine'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.inventory_pallets ADD CONSTRAINT inventory_pallets_zone_temp_check CHECK ((zone_temp = ANY (ARRAY['30'::text, '25'::text, 'STAGING'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.live_operations_feed ADD CONSTRAINT live_operations_feed_event_type_check CHECK ((event_type = ANY (ARRAY['INBOUND'::text, 'MOVE'::text, 'UNLOAD'::text, 'RESTOCK'::text, 'COMPACT'::text, 'UNDO'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.loading_check_logs ADD CONSTRAINT loading_check_logs_item_type_check CHECK ((item_type = ANY (ARRAY['PALLET'::text, 'ECERAN'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.loading_check_logs ADD CONSTRAINT loading_check_logs_unit_check CHECK ((unit = ANY (ARRAY['OB'::text, 'IB'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.loading_sessions ADD CONSTRAINT loading_sessions_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'IN_PROGRESS'::text, 'SAVED'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.master_codes ADD CONSTRAINT master_codes_default_pallet_qty_check CHECK (((default_pallet_qty >= 1) AND (default_pallet_qty <= 28)));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.muat_product_specs ADD CONSTRAINT muat_product_specs_default_ob_per_batch_check CHECK ((default_ob_per_batch >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.muat_product_specs ADD CONSTRAINT muat_product_specs_ib_per_ob_check CHECK ((ib_per_ob >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.muat_product_specs ADD CONSTRAINT muat_product_specs_ob_per_pallet_check CHECK ((ob_per_pallet >= 1));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.muat_product_specs ADD CONSTRAINT muat_product_specs_so_stock_ib_check CHECK ((so_stock_ib >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.muat_product_specs ADD CONSTRAINT muat_product_specs_so_stock_ob_check CHECK ((so_stock_ob >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.pallet_pull_requests ADD CONSTRAINT pallet_pull_requests_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'FULFILLED'::text, 'CANCELLED'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.ppic_shipment_requests ADD CONSTRAINT ppic_shipment_requests_eceran_check CHECK ((eceran >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.ppic_shipment_requests ADD CONSTRAINT ppic_shipment_requests_ib_per_ob_check CHECK ((ib_per_ob >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.ppic_shipment_requests ADD CONSTRAINT ppic_shipment_requests_ob_per_pallet_check CHECK ((ob_per_pallet >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.ppic_shipment_requests ADD CONSTRAINT ppic_shipment_requests_requested_ob_check CHECK ((requested_ob >= 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.release_suggestions ADD CONSTRAINT release_suggestions_default_status_check CHECK ((default_status = ANY (ARRAY['Release'::text, 'Quarantine'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'operator'::text, 'spv_qa_prod'::text, 'spv'::text, 'qa'::text, 'prod'::text, 'ppic'::text, 'viewer'::text])));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.warehouse_messages ADD CONSTRAINT warehouse_messages_content_check CHECK ((((char_length(TRIM(BOTH FROM COALESCE(message, ''::text))) > 0) AND (char_length(COALESCE(message, ''::text)) <= 2000)) OR (attachment_url IS NOT NULL)));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.chat_rooms ADD CONSTRAINT chat_rooms_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.fleet_dispatch_plans ADD CONSTRAINT fleet_dispatch_plans_updated_by_id_fkey FOREIGN KEY (updated_by_id) REFERENCES auth.users(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.loading_check_logs ADD CONSTRAINT loading_check_logs_session_id_fkey FOREIGN KEY (session_id) REFERENCES loading_sessions(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.loading_session_items ADD CONSTRAINT loading_session_items_session_id_fkey FOREIGN KEY (session_id) REFERENCES loading_sessions(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.loading_sessions ADD CONSTRAINT loading_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.pallet_pull_requests ADD CONSTRAINT pallet_pull_requests_requested_by_id_fkey FOREIGN KEY (requested_by_id) REFERENCES auth.users(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.ppic_allocation_ledger ADD CONSTRAINT ppic_allocation_ledger_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES auth.users(id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.product_pallet_mappings ADD CONSTRAINT product_pallet_mappings_design_code_fkey FOREIGN KEY (design_code) REFERENCES pallet_designs(design_code) ON UPDATE CASCADE ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.spv_ready_shipments ADD CONSTRAINT spv_ready_shipments_submitted_by_id_fkey FOREIGN KEY (submitted_by_id) REFERENCES auth.users(id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.warehouse_messages ADD CONSTRAINT warehouse_messages_reply_to_id_fkey FOREIGN KEY (reply_to_id) REFERENCES warehouse_messages(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.warehouse_messages ADD CONSTRAINT warehouse_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- 3. INDEXES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_chat_rooms_members ON public.chat_rooms USING gin (member_ids);
CREATE INDEX IF NOT EXISTS idx_fleet_dispatch_plans_date ON public.fleet_dispatch_plans USING btree (plan_date DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_pallets_is_hold ON public.inventory_pallets USING btree (is_hold) WHERE (is_hold = true);
CREATE INDEX IF NOT EXISTS idx_pallets_batch ON public.inventory_pallets USING btree (batch_id);
CREATE INDEX IF NOT EXISTS idx_pallets_loc ON public.inventory_pallets USING btree (level, lane, deep);
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_rack_slot ON public.inventory_pallets USING btree (level, lane, deep) WHERE (zone_temp <> 'STAGING'::text);
CREATE INDEX IF NOT EXISTS idx_live_operations_feed_created ON public.live_operations_feed USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_loading_check_logs_batch ON public.loading_check_logs USING btree (batch_id);
CREATE INDEX IF NOT EXISTS idx_loading_check_logs_session_seq ON public.loading_check_logs USING btree (session_id, load_sequence);
CREATE INDEX IF NOT EXISTS idx_loading_items_batch ON public.loading_session_items USING btree (batch_id);
CREATE INDEX IF NOT EXISTS idx_loading_items_session ON public.loading_session_items USING btree (session_id, row_order);
CREATE INDEX IF NOT EXISTS idx_loading_sessions_created_at ON public.loading_sessions USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_loading_sessions_dest_date ON public.loading_sessions USING btree (destination, loading_date DESC);
CREATE INDEX IF NOT EXISTS idx_pallet_pull_requests_status ON public.pallet_pull_requests USING btree (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pull_requests_active_batch ON public.pallet_pull_requests USING btree (upper(batch_id)) WHERE (status = 'PENDING'::text);
CREATE INDEX IF NOT EXISTS idx_pull_requests_created_desc ON public.pallet_pull_requests USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ppic_ledger_date ON public.ppic_allocation_ledger USING btree (entry_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ppic_ledger_dc_prod ON public.ppic_allocation_ledger USING btree (upper(destination), upper(product_code), entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_ppic_requests_dest ON public.ppic_shipment_requests USING btree (destination) WHERE (is_active = true);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ppic_requests_dest_prod_batch ON public.ppic_shipment_requests USING btree (upper(destination), upper(product_code), upper(COALESCE(batch_id, ''::text)));
CREATE INDEX IF NOT EXISTS idx_product_pallet_mappings_design_code ON public.product_pallet_mappings USING btree (design_code);
CREATE INDEX IF NOT EXISTS idx_sheet_sync_logs_created ON public.sheet_sync_logs USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_spv_ready_batch ON public.spv_ready_shipments USING btree (upper(batch_id));
CREATE INDEX IF NOT EXISTS idx_spv_ready_date ON public.spv_ready_shipments USING btree (ready_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_spv_ready_prod_status ON public.spv_ready_shipments USING btree (upper(product_code), status);
CREATE INDEX IF NOT EXISTS idx_warehouse_messages_created_at ON public.warehouse_messages USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_warehouse_messages_room_created ON public.warehouse_messages USING btree (room_id, created_at DESC);

-- ============================================================================
-- 4. FUNCTIONS & RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_calc_pull_request_duration()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.status = 'FULFILLED' THEN
    IF NEW.fulfilled_at IS NULL THEN
      NEW.fulfilled_at := NOW();
    END IF;
    NEW.duration_seconds := GREATEST(0, EXTRACT(EPOCH FROM (NEW.fulfilled_at - NEW.created_at))::int);
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_sync_pallet_on_batch_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_clean_batch TEXT;
  v_ref_status TEXT;
  v_ref_dest TEXT;
  v_spv_dest TEXT;
BEGIN
  v_clean_batch := upper(trim(regexp_replace(coalesce(NEW.batch_id, ''), E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g')));
  IF v_clean_batch <> '' THEN
    NEW.batch_id := v_clean_batch;
  END IF;

  SELECT r.default_status, r.default_destination
  INTO v_ref_status, v_ref_dest
  FROM public.release_suggestions r
  WHERE upper(trim(regexp_replace(r.batch_id, E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g'))) = v_clean_batch
  LIMIT 1;

  -- Default selalu Quarantine kecuali secara eksplisit berstatus Release pada Cek Rilis
  NEW.status := CASE
    WHEN lower(trim(coalesce(v_ref_status, ''))) LIKE '%rel%' THEN 'Release'
    ELSE 'Quarantine'
  END;

  -- Jika destination masih kosong/-, isi otomatis dari alokasi batch SPV/PPIC atau Kubikasi
  IF trim(coalesce(NEW.destination, '')) IN ('', '-') THEN
    SELECT s.allocated_destination
    INTO v_spv_dest
    FROM public.spv_ready_shipments s
    WHERE upper(trim(regexp_replace(s.batch_id, E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g'))) = v_clean_batch
      AND coalesce(s.status, '') <> 'CANCELLED'
      AND trim(coalesce(s.allocated_destination, '')) NOT IN ('', '-')
    ORDER BY s.ready_date DESC, s.updated_at DESC
    LIMIT 1;

    IF v_spv_dest IS NOT NULL THEN
      NEW.destination := upper(trim(v_spv_dest));
    ELSIF trim(coalesce(v_ref_dest, '')) NOT IN ('', '-') THEN
      NEW.destination := upper(trim(v_ref_dest));
    ELSE
      NEW.destination := '-';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  user_count INT;
BEGIN
  SELECT COUNT(*) INTO user_count FROM public.user_profiles;
  INSERT INTO public.user_profiles (id, employee_id, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'employee_id', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    CASE WHEN user_count = 0 THEN 'admin' ELSE COALESCE(NEW.raw_user_meta_data->>'role', 'operator') END
  );
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.has_export_access()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_role TEXT;
  v_active BOOLEAN;
  v_menus TEXT[];
  v_perms TEXT[];
BEGIN
  SELECT LOWER(COALESCE(role, 'operator')), COALESCE(is_active, TRUE), allowed_menus, allowed_permissions
  INTO v_role, v_active, v_menus, v_perms
  FROM public.user_profiles
  WHERE id = auth.uid();

  IF NOT FOUND OR v_active = FALSE THEN
    RETURN FALSE;
  END IF;

  IF v_role = 'admin' THEN
    RETURN TRUE;
  END IF;

  IF (v_perms IS NOT NULL AND 'can_export_db' = ANY(v_perms))
     OR (v_menus IS NOT NULL AND 'DATABASE' = ANY(v_menus)) THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.has_user_permission(p_perm text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_role TEXT;
  v_active BOOLEAN;
  v_perms TEXT[];
BEGIN
  SELECT LOWER(COALESCE(role, 'operator')), COALESCE(is_active, TRUE), allowed_permissions
  INTO v_role, v_active, v_perms
  FROM public.user_profiles
  WHERE id = auth.uid();

  IF NOT FOUND OR v_active = FALSE THEN
    RETURN FALSE;
  END IF;

  IF v_role = 'admin' THEN
    RETURN TRUE;
  END IF;

  IF v_perms IS NOT NULL THEN
    RETURN p_perm = ANY(v_perms);
  END IF;

  IF v_role = 'operator' THEN
    RETURN p_perm = ANY(ARRAY['can_inbound', 'can_shuffle', 'can_compact', 'can_request_pull_muat', 'can_muat_write']);
  ELSIF v_role IN ('spv_qa_prod', 'spv', 'qa', 'prod', 'viewer') THEN
    RETURN p_perm = 'can_request_pull_spv';
  END IF;

  RETURN FALSE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT role FROM public.user_profiles WHERE id = auth.uid();
$function$;

CREATE OR REPLACE FUNCTION public.rpc_admin_list_users()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_result JSONB;
BEGIN
  IF LOWER(COALESCE(public.get_my_role(), '')) <> 'admin' THEN
    RAISE EXCEPTION 'Hanya Admin yang dapat mengakses manajemen akun.';
  END IF;

  -- Pastikan semua user di auth.users punya baris di user_profiles
  INSERT INTO public.user_profiles (id, employee_id, full_name, role, is_active)
  SELECT
    u.id,
    SPLIT_PART(COALESCE(u.email, u.id::TEXT), '@', 1),
    COALESCE(NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''), SPLIT_PART(COALESCE(u.email, 'User'), '@', 1)),
    'operator',
    TRUE
  FROM auth.users u
  WHERE NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u.id);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', u.id,
        'email', u.email,
        'employee_id', p.employee_id,
        'full_name', p.full_name,
        'role', p.role,
        'is_active', COALESCE(p.is_active, TRUE),
        'allowed_menus', p.allowed_menus,
        'allowed_permissions', p.allowed_permissions,
        'notes', p.notes,
        'created_at', u.created_at,
        'updated_at', p.updated_at,
        'last_sign_in_at', u.last_sign_in_at
      )
      ORDER BY (CASE WHEN LOWER(p.role) = 'admin' THEN 0 ELSE 1 END), u.created_at ASC
    ),
    '[]'::JSONB
  )
  INTO v_result
  FROM auth.users u
  JOIN public.user_profiles p ON p.id = u.id;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_admin_save_user_access(p_target_user_id uuid, p_full_name text, p_employee_id text, p_role text, p_is_active boolean, p_allowed_menus text[], p_allowed_permissions text[], p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_norm_role TEXT := LOWER(TRIM(COALESCE(p_role, 'operator')));
  v_clean_menus TEXT[] := COALESCE(p_allowed_menus, ARRAY[]::TEXT[]);
  v_clean_perms TEXT[] := COALESCE(p_allowed_permissions, ARRAY[]::TEXT[]);
BEGIN
  IF LOWER(COALESCE(public.get_my_role(), '')) <> 'admin' THEN
    RAISE EXCEPTION 'Hanya Admin yang berwenang mengubah role dan hak akses akun.';
  END IF;

  IF v_norm_role NOT IN ('admin', 'operator', 'spv_qa_prod', 'ppic') THEN
    RAISE EXCEPTION 'Role tidak valid: %', p_role;
  END IF;

  -- Proteksi agar Admin tidak mengunci dirinya sendiri
  IF p_target_user_id = auth.uid() THEN
    IF v_norm_role <> 'admin' THEN
      RAISE EXCEPTION 'Akun Admin yang sedang login tidak boleh menurunkan perannya sendiri.';
    END IF;
    IF COALESCE(p_is_active, TRUE) = FALSE THEN
      RAISE EXCEPTION 'Akun Admin yang sedang login tidak boleh dinonaktifkan sendiri.';
    END IF;
    IF NOT ('ADMIN' = ANY(v_clean_menus)) THEN
      v_clean_menus := array_append(v_clean_menus, 'ADMIN');
    END IF;
  END IF;

  UPDATE public.user_profiles
  SET
    full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), full_name),
    employee_id = COALESCE(NULLIF(TRIM(p_employee_id), ''), employee_id),
    role = v_norm_role,
    is_active = COALESCE(p_is_active, TRUE),
    allowed_menus = v_clean_menus,
    allowed_permissions = v_clean_perms,
    notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    updated_at = NOW()
  WHERE id = p_target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun pengguna tidak ditemukan di user_profiles.';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'id', p_target_user_id,
    'role', v_norm_role,
    'is_active', COALESCE(p_is_active, TRUE),
    'allowed_menus', v_clean_menus,
    'allowed_permissions', v_clean_perms
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_clear_staging_batches(p_batch_ids text[], p_reason text DEFAULT 'SUDAH_KIRIM'::text, p_doc_code text DEFAULT NULL::text, p_user_name text DEFAULT 'Operator'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_id UUID := auth.uid();
  v_caller_role TEXT;
  v_caller_active BOOLEAN;
  v_caller_perms TEXT[];
  v_raw TEXT;
  v_batch TEXT;
  v_cnt INT;
  v_dest TEXT;
  v_total_pallets INT := 0;
  v_total_batches INT := 0;
  v_to_label TEXT;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT lower(coalesce(role, '')), coalesce(is_active, true), allowed_permissions
  INTO v_caller_role, v_caller_active, v_caller_perms
  FROM public.user_profiles
  WHERE id = v_caller_id;

  IF NOT coalesce(v_caller_active, false) THEN
    RAISE EXCEPTION 'Akun tidak aktif';
  END IF;

  IF v_caller_role NOT IN ('admin', 'operator')
     AND NOT ('can_clear_staging' = ANY(coalesce(v_caller_perms, ARRAY[]::TEXT[]))) THEN
    RAISE EXCEPTION 'Hanya Admin atau Operator yang dapat menghapus batch Staging';
  END IF;

  IF p_batch_ids IS NULL OR array_length(p_batch_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'deleted_pallets', 0, 'deleted_batches', 0);
  END IF;

  v_to_label := upper(coalesce(nullif(trim(p_reason), ''), 'SUDAH_KIRIM'));
  IF nullif(trim(coalesce(p_doc_code, '')), '') IS NOT NULL THEN
    v_to_label := v_to_label || ' [' || trim(p_doc_code) || ']';
  END IF;

  FOREACH v_raw IN ARRAY p_batch_ids LOOP
    v_batch := upper(trim(coalesce(v_raw, '')));
    IF v_batch = '' THEN
      CONTINUE;
    END IF;

    SELECT coalesce(max(destination), '-')
    INTO v_dest
    FROM public.inventory_pallets
    WHERE upper(trim(batch_id)) = v_batch
      AND (
        coalesce(level, -1) = 0
        OR upper(coalesce(lane, '')) = 'STAGING'
        OR coalesce(deep, -1) = 0
        OR upper(coalesce(zone_temp, '')) = 'STAGING'
      );

    DELETE FROM public.inventory_pallets
    WHERE upper(trim(batch_id)) = v_batch
      AND (
        coalesce(level, -1) = 0
        OR upper(coalesce(lane, '')) = 'STAGING'
        OR coalesce(deep, -1) = 0
        OR upper(coalesce(zone_temp, '')) = 'STAGING'
      );

    GET DIAGNOSTICS v_cnt = ROW_COUNT;

    IF v_cnt > 0 THEN
      v_total_pallets := v_total_pallets + v_cnt;
      v_total_batches := v_total_batches + 1;

      INSERT INTO public.audit_logs (
        batch_id,
        activity,
        from_loc,
        to_loc,
        status,
        destination,
        user_name
      ) VALUES (
        v_batch,
        'STAGING_CLEAR',
        'STAGING (' || v_cnt || ' Plt)',
        v_to_label,
        'CLEARED',
        coalesce(v_dest, '-'),
        coalesce(nullif(trim(p_user_name), ''), 'Operator')
      );
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_pallets', v_total_pallets,
    'deleted_batches', v_total_batches
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_compact_lane(p_level integer, p_lane text, p_user_name text DEFAULT '-'::text, p_write_log boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ids uuid[];
  v_lane text := UPPER(TRIM(p_lane));
  v_zone text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_level || '-' || v_lane));
  v_zone := CASE WHEN v_lane IN ('A', 'B', 'C') THEN '30' ELSE '25' END;

  SELECT ARRAY_AGG(id ORDER BY deep ASC, id ASC)
  INTO v_ids
  FROM public.inventory_pallets
  WHERE level = p_level AND lane = v_lane AND zone_temp <> 'STAGING';

  IF v_ids IS NOT NULL AND array_length(v_ids, 1) > 0 THEN
    -- Parkir sementara ke STAGING dalam transaksi agar bebas bentrok idx_unique_rack_slot dan tetap <= 28
    UPDATE public.inventory_pallets
    SET zone_temp = 'STAGING'
    WHERE id = ANY(v_ids);

    WITH ordered AS (
      SELECT u.id, u.ord::INT AS new_deep
      FROM unnest(v_ids) WITH ORDINALITY AS u(id, ord)
    )
    UPDATE public.inventory_pallets p
    SET zone_temp = v_zone, deep = o.new_deep, updated_at = NOW()
    FROM ordered o
    WHERE p.id = o.id;
  END IF;

  IF p_write_log THEN
    INSERT INTO public.audit_logs (batch_id, activity, from_loc, to_loc, status, destination, user_name)
    VALUES ('LV' || p_level || '-' || v_lane, 'SHIFT/COMPACT', 'System', 'System', 'Sorted', '-', p_user_name);
  END IF;

  RETURN jsonb_build_object('success', true, 'message', 'Sukses dipadatkan!');
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_db_export_chat_logs(p_start_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_end_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rows JSONB;
BEGIN
  IF NOT public.has_export_access() THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak memiliki izin Export Database.';
  END IF;

  SELECT COALESCE(jsonb_agg(m ORDER BY m.created_at DESC), '[]'::JSONB)
  INTO v_rows
  FROM (
    SELECT
      wm.id,
      wm.created_at,
      COALESCE(wm.room_id, 'global_gudang') AS room_id,
      COALESCE(cr.name, CASE WHEN COALESCE(wm.room_id, 'global_gudang') = 'global_gudang' THEN 'Grup Gudang Utama' ELSE wm.room_id END) AS room_name,
      COALESCE(cr.room_type, 'global') AS room_type,
      wm.sender_name,
      wm.sender_role,
      wm.message,
      wm.batch_ref,
      wm.reply_to_sender,
      wm.reply_to_preview,
      wm.attachment_name,
      wm.attachment_type,
      wm.attachment_url
    FROM public.warehouse_messages wm
    LEFT JOIN public.chat_rooms cr ON cr.id = wm.room_id
    WHERE (p_start_at IS NULL OR wm.created_at >= p_start_at)
      AND (p_end_at IS NULL OR wm.created_at <= p_end_at)
    ORDER BY wm.created_at DESC
  ) m;

  RETURN v_rows;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_db_export_counts(p_start_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_end_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pull_cnt INT;
  v_audit_cnt INT;
  v_live_cnt INT;
  v_muat_sessions_cnt INT;
  v_muat_checks_cnt INT;
  v_chat_cnt INT;
BEGIN
  IF NOT public.has_export_access() THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak memiliki izin Export Database.';
  END IF;

  SELECT COUNT(*)::INT INTO v_pull_cnt
  FROM public.pallet_pull_requests
  WHERE (p_start_at IS NULL OR created_at >= p_start_at)
    AND (p_end_at IS NULL OR created_at <= p_end_at);

  SELECT COUNT(*)::INT INTO v_audit_cnt
  FROM public.audit_logs
  WHERE (p_start_at IS NULL OR created_at >= p_start_at)
    AND (p_end_at IS NULL OR created_at <= p_end_at);

  SELECT COUNT(*)::INT INTO v_live_cnt
  FROM public.live_operations_feed
  WHERE (p_start_at IS NULL OR created_at >= p_start_at)
    AND (p_end_at IS NULL OR created_at <= p_end_at);

  SELECT COUNT(*)::INT INTO v_muat_sessions_cnt
  FROM public.loading_sessions
  WHERE (p_start_at IS NULL OR created_at >= p_start_at)
    AND (p_end_at IS NULL OR created_at <= p_end_at);

  SELECT COUNT(*)::INT INTO v_muat_checks_cnt
  FROM public.loading_check_logs c
  JOIN public.loading_sessions s ON s.id = c.session_id
  WHERE (p_start_at IS NULL OR s.created_at >= p_start_at)
    AND (p_end_at IS NULL OR s.created_at <= p_end_at);

  SELECT COUNT(*)::INT INTO v_chat_cnt
  FROM public.warehouse_messages
  WHERE (p_start_at IS NULL OR created_at >= p_start_at)
    AND (p_end_at IS NULL OR created_at <= p_end_at);

  RETURN jsonb_build_object(
    'pull_requests', v_pull_cnt,
    'shuttle_audit', v_audit_cnt,
    'shuttle_live', v_live_cnt,
    'muat_sessions', v_muat_sessions_cnt,
    'muat_checks', v_muat_checks_cnt,
    'chat_messages', v_chat_cnt
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_db_export_muat_logs(p_start_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_end_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sessions JSONB;
  v_items JSONB;
  v_checks JSONB;
BEGIN
  IF NOT public.has_export_access() THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak memiliki izin Export Database.';
  END IF;

  SELECT COALESCE(jsonb_agg(s ORDER BY s.created_at DESC), '[]'::JSONB)
  INTO v_sessions
  FROM (
    SELECT id, doc_code, destination, loading_date, start_time, end_time, no_surat_jalan,
           no_kendaraan, vehicle_type, kir_date, admin_logistik, operator_logistik, spv_logistik, status,
           total_ob_planned, total_ob_loaded, total_ib_loaded, total_pallets_loaded,
           total_kubikasi, notes, created_at
    FROM public.loading_sessions
    WHERE (p_start_at IS NULL OR created_at >= p_start_at)
      AND (p_end_at IS NULL OR created_at <= p_end_at)
    ORDER BY created_at DESC
  ) s;

  SELECT COALESCE(jsonb_agg(i ORDER BY i.session_created_at DESC, i.row_order ASC), '[]'::JSONB)
  INTO v_items
  FROM (
    SELECT it.id, it.session_id, s.doc_code, s.destination, s.loading_date, s.no_kendaraan,
           s.vehicle_type, s.kir_date, s.operator_logistik, s.created_at AS session_created_at,
           it.row_order, it.product_code, it.batch_id, it.suhu_pengiriman, it.ob_per_batch,
           it.ib_per_ob, it.eceran_planned, it.eceran_loaded, it.eceran_checked, it.ob_per_pallet,
           it.jumlah_ib_planned, it.jumlah_ib_loaded, it.sisa_belum_shipping,
           it.rack_location, it.qc_status, it.so_available
    FROM public.loading_session_items it
    JOIN public.loading_sessions s ON s.id = it.session_id
    WHERE (p_start_at IS NULL OR s.created_at >= p_start_at)
      AND (p_end_at IS NULL OR s.created_at <= p_end_at)
  ) i;

  SELECT COALESCE(jsonb_agg(c ORDER BY c.checked_at DESC, c.load_sequence ASC), '[]'::JSONB)
  INTO v_checks
  FROM (
    SELECT cl.id, cl.session_id, s.doc_code, s.destination, s.no_kendaraan, cl.load_sequence,
           cl.batch_id, cl.product_code, cl.item_type, cl.pallet_no, cl.planned_qty,
           cl.loaded_qty, cl.unit, cl.is_partial, cl.checked_by, cl.checked_at
    FROM public.loading_check_logs cl
    JOIN public.loading_sessions s ON s.id = cl.session_id
    WHERE (p_start_at IS NULL OR s.created_at >= p_start_at)
      AND (p_end_at IS NULL OR s.created_at <= p_end_at)
  ) c;

  RETURN jsonb_build_object('sessions', v_sessions, 'items', v_items, 'check_logs', v_checks);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_db_export_pull_requests(p_start_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_end_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rows JSONB;
BEGIN
  IF NOT public.has_export_access() THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak memiliki izin Export Database.';
  END IF;

  SELECT COALESCE(jsonb_agg(t ORDER BY t.created_at DESC), '[]'::JSONB)
  INTO v_rows
  FROM (
    SELECT
      id,
      created_at,
      fulfilled_at,
      duration_seconds,
      request_source_role,
      requester_dept,
      requester_name,
      requested_by,
      reason_category,
      reason_detail,
      batch_id,
      product_code,
      rack_location,
      destination,
      status,
      fulfilled_by
    FROM public.pallet_pull_requests
    WHERE (p_start_at IS NULL OR created_at >= p_start_at)
      AND (p_end_at IS NULL OR created_at <= p_end_at)
    ORDER BY created_at DESC
  ) t;

  RETURN v_rows;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_db_export_shuttle_logs(p_start_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_end_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_audit JSONB;
  v_live JSONB;
BEGIN
  IF NOT public.has_export_access() THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak memiliki izin Export Database.';
  END IF;

  SELECT COALESCE(jsonb_agg(a ORDER BY a.created_at DESC), '[]'::JSONB)
  INTO v_audit
  FROM (
    SELECT id, created_at, activity, batch_id, from_loc, to_loc, status, destination, user_name
    FROM public.audit_logs
    WHERE (p_start_at IS NULL OR created_at >= p_start_at)
      AND (p_end_at IS NULL OR created_at <= p_end_at)
    ORDER BY created_at DESC
  ) a;

  SELECT COALESCE(jsonb_agg(l ORDER BY l.created_at DESC), '[]'::JSONB)
  INTO v_live
  FROM (
    SELECT
      id,
      created_at,
      event_type,
      batch_id,
      product_code,
      product_name,
      qty_pallets,
      from_loc,
      to_loc,
      door_mode,
      status,
      destination,
      operator_name
    FROM public.live_operations_feed
    WHERE (p_start_at IS NULL OR created_at >= p_start_at)
      AND (p_end_at IS NULL OR created_at <= p_end_at)
    ORDER BY created_at DESC
  ) l;

  RETURN jsonb_build_object('audit_logs', v_audit, 'live_feed', v_live);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_list_chat_users()
 RETURNS TABLE(id uuid, display_name text, email_handle text, role text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  SELECT
    u.id,
    COALESCE(NULLIF(TRIM(p.full_name), ''), split_part(u.email, '@', 1), 'User') AS display_name,
    COALESCE(split_part(u.email, '@', 1), 'user') AS email_handle,
    LOWER(COALESCE(p.role, 'operator')) AS role
  FROM auth.users u
  LEFT JOIN public.user_profiles p ON p.id = u.id
  WHERE COALESCE(p.is_active, true) = true
  ORDER BY display_name ASC;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_move_pallet(p_batch_id text, p_origin_key text, p_target_key text, p_mode text, p_user_name text DEFAULT '-'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_moving_ids UUID[];
  v_existing_target_ids UUID[];
  v_qty_move INT;
  v_status TEXT;
  v_dest TEXT;
  v_target_lvl INT;
  v_target_lane TEXT;
  v_target_zone TEXT;
  v_target_count INT;
  v_target_max_deep INT;
  v_start_deep INT;
  v_origin_parts TEXT[];
  v_act TEXT;
BEGIN
  IF NOT public.has_user_permission('can_shuffle') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Akses ditolak: Akun Anda tidak memiliki izin Pindah Batch.');
  END IF;

  SELECT ARRAY_AGG(id ORDER BY deep ASC, id ASC), COUNT(*), MAX(status), MAX(destination)
  INTO v_moving_ids, v_qty_move, v_status, v_dest
  FROM public.inventory_pallets
  WHERE UPPER(TRIM(batch_id)) = UPPER(TRIM(p_batch_id));

  IF v_qty_move = 0 OR v_moving_ids IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Error: Batch tidak ditemukan!');
  END IF;

  IF p_target_key = 'staging' THEN
    UPDATE public.inventory_pallets
    SET
      zone_temp = 'STAGING',
      level = 0,
      lane = 'STAGING',
      deep = 0,
      updated_at = NOW()
    WHERE id = ANY(v_moving_ids);
  ELSE
    v_target_lvl := SPLIT_PART(p_target_key, '-', 1)::INT;
    v_target_lane := UPPER(TRIM(SPLIT_PART(p_target_key, '-', 2)));
    v_target_zone := CASE WHEN v_target_lane IN ('A', 'B', 'C') THEN '30' ELSE '25' END;

    PERFORM pg_advisory_xact_lock(hashtext(v_target_lvl || '-' || v_target_lane));

    SELECT COUNT(*), COALESCE(MAX(deep), 0), ARRAY_AGG(id ORDER BY deep ASC, id ASC)
    INTO v_target_count, v_target_max_deep, v_existing_target_ids
    FROM public.inventory_pallets
    WHERE level = v_target_lvl
      AND lane = v_target_lane
      AND zone_temp <> 'STAGING'
      AND NOT (id = ANY(v_moving_ids));

    IF (v_target_count + v_qty_move) > 28 THEN
      RETURN jsonb_build_object('success', false, 'message', 'Error: Rak Tujuan Penuh! (Max 28)');
    END IF;

    UPDATE public.inventory_pallets
    SET zone_temp = 'STAGING', deep = 0
    WHERE id = ANY(v_moving_ids);

    IF p_mode = 'front' AND v_target_count > 0 AND v_existing_target_ids IS NOT NULL THEN
      UPDATE public.inventory_pallets
      SET zone_temp = 'STAGING'
      WHERE id = ANY(v_existing_target_ids);

      WITH shifted AS (
        SELECT u.id, (v_qty_move + u.ord)::INT AS new_deep
        FROM unnest(v_existing_target_ids) WITH ORDINALITY AS u(id, ord)
      )
      UPDATE public.inventory_pallets p
      SET zone_temp = v_target_zone, deep = s.new_deep, updated_at = NOW()
      FROM shifted s
      WHERE p.id = s.id;

      v_start_deep := 1;
    ELSE
      IF (v_target_max_deep + v_qty_move) > 28 AND v_existing_target_ids IS NOT NULL THEN
        PERFORM public.rpc_compact_lane(v_target_lvl, v_target_lane, p_user_name, FALSE);
        v_start_deep := v_target_count + 1;
      ELSE
        v_start_deep := v_target_max_deep + 1;
      END IF;
    END IF;

    WITH moving AS (
      SELECT u.id, (v_start_deep + u.ord - 1)::INT AS new_deep
      FROM unnest(v_moving_ids) WITH ORDINALITY AS u(id, ord)
    )
    UPDATE public.inventory_pallets p
    SET
      zone_temp = v_target_zone,
      level = v_target_lvl,
      lane = v_target_lane,
      deep = m.new_deep,
      updated_at = NOW()
    FROM moving m
    WHERE p.id = m.id;
  END IF;

  IF p_origin_key <> 'staging' AND p_origin_key <> p_target_key THEN
    v_origin_parts := STRING_TO_ARRAY(p_origin_key, '-');
    PERFORM public.rpc_compact_lane(v_origin_parts[1]::INT, v_origin_parts[2], p_user_name, FALSE);
  END IF;

  v_act := CASE
    WHEN p_target_key = 'staging' THEN 'UNLOAD'
    WHEN p_origin_key = 'staging' THEN 'RESTOCK'
    ELSE 'MOVE'
  END;

  INSERT INTO public.audit_logs (batch_id, activity, from_loc, to_loc, status, destination, user_name)
  VALUES (TRIM(p_batch_id), v_act, p_origin_key, p_target_key, v_status, v_dest, p_user_name);

  RETURN jsonb_build_object(
    'success', true,
    'moved_qty', v_qty_move,
    'message', 'Sukses memindahkan ' || v_qty_move || ' palet!'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_process_inbound(p_batch_id text, p_level integer, p_lane text, p_qty_pallet integer, p_mode text, p_status text DEFAULT ''::text, p_destination text DEFAULT ''::text, p_user_name text DEFAULT '-'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_lane TEXT := UPPER(TRIM(p_lane));
  v_zone TEXT;
  v_existing_ids UUID[];
  v_existing_count INT;
  v_max_deep INT;
  v_start_deep INT;
  v_final_status TEXT;
  v_final_dest TEXT;
  v_ref_status TEXT;
  v_ref_dest TEXT;
  i INT;
BEGIN
  IF NOT public.has_user_permission('can_inbound') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Akses ditolak: Akun Anda tidak memiliki izin Inbound.');
  END IF;

  p_batch_id := UPPER(TRIM(regexp_replace(COALESCE(p_batch_id, ''), E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g')));
  IF p_batch_id = '' OR p_qty_pallet < 1 OR p_qty_pallet > 28 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Data batch atau jumlah palet tidak valid.');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_level || '-' || v_lane));

  IF EXISTS (SELECT 1 FROM public.inventory_pallets WHERE UPPER(TRIM(batch_id)) = UPPER(p_batch_id)) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Batch ' || p_batch_id || ' sudah ada di database!');
  END IF;

  SELECT default_status, default_destination
  INTO v_ref_status, v_ref_dest
  FROM public.release_suggestions
  WHERE UPPER(TRIM(batch_id)) = UPPER(p_batch_id)
  LIMIT 1;

  -- Status awal default selalu 'Quarantine' kecuali sudah eksplisit 'Release' di Cek Rilis
  v_final_status := COALESCE(NULLIF(TRIM(v_ref_status), ''), NULLIF(TRIM(p_status), ''), 'Quarantine');
  v_final_dest := CASE
    WHEN TRIM(COALESCE(p_destination, '')) NOT IN ('', '-') THEN TRIM(p_destination)
    ELSE COALESCE(NULLIF(TRIM(v_ref_dest), ''), '-')
  END;

  v_zone := CASE WHEN v_lane IN ('A', 'B', 'C') THEN '30' ELSE '25' END;

  SELECT COUNT(*), COALESCE(MAX(deep), 0), ARRAY_AGG(id ORDER BY deep ASC, id ASC)
  INTO v_existing_count, v_max_deep, v_existing_ids
  FROM public.inventory_pallets
  WHERE level = p_level AND lane = v_lane AND zone_temp <> 'STAGING';

  IF (v_existing_count + p_qty_pallet) > 28 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Rak Penuh! Sisa slot hanya ' || (28 - v_existing_count) || ' palet.');
  END IF;

  IF p_mode = 'front' THEN
    IF v_existing_ids IS NOT NULL AND array_length(v_existing_ids, 1) > 0 THEN
      UPDATE public.inventory_pallets SET zone_temp = 'STAGING' WHERE id = ANY(v_existing_ids);
      WITH shifted AS (
        SELECT u.id, (p_qty_pallet + u.ord)::INT AS new_deep
        FROM unnest(v_existing_ids) WITH ORDINALITY AS u(id, ord)
      )
      UPDATE public.inventory_pallets p
      SET zone_temp = v_zone, deep = s.new_deep, updated_at = NOW()
      FROM shifted s WHERE p.id = s.id;
    END IF;
    v_start_deep := 1;
  ELSE
    IF (v_max_deep + p_qty_pallet) > 28 AND v_existing_ids IS NOT NULL THEN
      PERFORM public.rpc_compact_lane(p_level, v_lane, p_user_name, FALSE);
      v_start_deep := v_existing_count + 1;
    ELSE
      v_start_deep := v_max_deep + 1;
    END IF;
  END IF;

  FOR i IN 0..(p_qty_pallet - 1) LOOP
    INSERT INTO public.inventory_pallets (batch_id, zone_temp, level, lane, deep, status, destination, created_by)
    VALUES (p_batch_id, v_zone, p_level, v_lane, v_start_deep + i, v_final_status, v_final_dest, p_user_name);
  END LOOP;

  INSERT INTO public.audit_logs (batch_id, activity, from_loc, to_loc, status, destination, user_name)
  VALUES (
    p_batch_id, 'INBOUND',
    CASE WHEN p_mode = 'front' THEN 'Pintu Depan' ELSE 'Pintu Belakang' END,
    p_level || '-' || v_lane, v_final_status, v_final_dest, p_user_name
  );

  RETURN jsonb_build_object(
    'success', true,
    'savedData', jsonb_build_object(
      'batch', p_batch_id, 'level', p_level, 'lane', v_lane,
      'deep', v_start_deep, 'qty', p_qty_pallet,
      'status', v_final_status, 'destination', v_final_dest
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_record_muat_shipment_deduction(p_destination text, p_doc_code text, p_batches jsonb, p_user_name text DEFAULT 'Operator'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_dc TEXT;
  v_item RECORD;
  v_cur_batches INTEGER;
  v_cur_ib INTEGER;
  v_deduct_b INTEGER;
  v_deduct_ib INTEGER;
  v_total_deducted_b INTEGER := 0;
  v_total_deducted_ib INTEGER := 0;
  v_batch_ids TEXT[];
BEGIN
  v_dc := upper(trim(coalesce(p_destination, '')));
  IF v_dc IN ('JAKARTA', 'HUB JAKARTA', 'DC 1', 'DC1') THEN
    v_dc := 'DC1';
  ELSIF v_dc IN ('SURABAYA', 'HUB SURABAYA', 'DC 2', 'DC2') THEN
    v_dc := 'DC2';
  ELSIF v_dc IN ('CIKARANG', 'HUB CIKARANG', 'DC 3', 'DC3') THEN
    v_dc := 'DC3';
  ELSIF v_dc IN ('EXPORT', 'STUFFING', 'DD / STUFFING', 'DD') THEN
    v_dc := 'STUFFING';
  END IF;

  IF p_batches IS NULL OR jsonb_typeof(p_batches) <> 'array' THEN
    RETURN jsonb_build_object('success', true, 'deducted_batches', 0, 'deducted_ib', 0);
  END IF;

  FOR v_item IN
    SELECT
      upper(trim(coalesce(elem->>'product_code', ''))) AS product_code,
      count(*)::integer AS batch_count,
      coalesce(sum(greatest(0, coalesce((elem->>'qty_ib')::integer, 0))), 0)::integer AS total_ib
    FROM jsonb_array_elements(p_batches) AS elem
    WHERE trim(coalesce(elem->>'product_code', '')) <> ''
    GROUP BY 1
  LOOP
    SELECT
      coalesce(sum(delta_batches), 0)::integer,
      coalesce(sum(delta_ib), 0)::integer
    INTO v_cur_batches, v_cur_ib
    FROM public.ppic_allocation_ledger
    WHERE upper(destination) = v_dc
      AND upper(product_code) = v_item.product_code;

    IF v_cur_batches > 0 OR v_cur_ib > 0 THEN
      v_deduct_b := CASE WHEN v_cur_batches > 0 THEN LEAST(v_cur_batches, v_item.batch_count) ELSE 0 END;
      v_deduct_ib := CASE WHEN v_cur_ib > 0 THEN LEAST(v_cur_ib, v_item.total_ib) ELSE 0 END;
      IF v_deduct_b > 0 OR v_deduct_ib > 0 THEN
        INSERT INTO public.ppic_allocation_ledger (
          entry_date, destination, product_code, entry_type, delta_batches, delta_ib, ref_doc_code, notes, created_by
        )
        VALUES (
          CURRENT_DATE,
          v_dc,
          v_item.product_code,
          'SHIPPED',
          -v_deduct_b,
          -v_deduct_ib,
          p_doc_code,
          format('Terkirim %s batch / %s IB via %s (%s)', v_item.batch_count, v_item.total_ib, coalesce(p_doc_code, 'MUAT'), coalesce(p_destination, v_dc)),
          coalesce(nullif(trim(p_user_name), ''), 'Operator')
        );
        v_total_deducted_b := v_total_deducted_b + v_deduct_b;
        v_total_deducted_ib := v_total_deducted_ib + v_deduct_ib;
      END IF;
    END IF;
  END LOOP;

  SELECT array_agg(upper(trim(regexp_replace(coalesce(elem->>'batch_id', ''), '[\u200B-\u200F\u202A-\u202E\uFEFF]', '', 'g'))))
  INTO v_batch_ids
  FROM jsonb_array_elements(p_batches) AS elem
  WHERE trim(coalesce(elem->>'batch_id', '')) <> '';

  IF v_batch_ids IS NOT NULL AND array_length(v_batch_ids, 1) > 0 THEN
    UPDATE public.spv_ready_shipments
    SET status = 'SHIPPED',
        allocated_destination = coalesce(nullif(allocated_destination, ''), v_dc),
        updated_at = NOW()
    WHERE upper(trim(batch_id)) = ANY(v_batch_ids)
      AND status IN ('READY', 'ALLOCATED');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'dc', v_dc,
    'deducted_batches', v_total_deducted_b,
    'deducted_ib', v_total_deducted_ib
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_set_batch_hold(p_batch_id text, p_is_hold boolean, p_reason text DEFAULT NULL::text, p_user_name text DEFAULT 'Admin'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_clean_batch TEXT;
  v_is_admin BOOLEAN := false;
  v_updated INT := 0;
  v_clean_reason TEXT;
  v_actor TEXT;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND lower(coalesce(up.role, '')) = 'admin'
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin yang dapat Hold atau Lepas Hold barang di rak.';
  END IF;

  v_clean_batch := upper(trim(regexp_replace(coalesce(p_batch_id, ''), E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g')));
  IF v_clean_batch = '' THEN
    RAISE EXCEPTION 'Nomor batch tidak boleh kosong.';
  END IF;

  v_clean_reason := nullif(trim(coalesce(p_reason, '')), '');
  v_actor := coalesce(nullif(trim(p_user_name), ''), 'Admin');

  UPDATE public.inventory_pallets
  SET
    is_hold = coalesce(p_is_hold, false),
    hold_reason = CASE WHEN coalesce(p_is_hold, false) THEN v_clean_reason ELSE NULL END,
    hold_by = CASE WHEN coalesce(p_is_hold, false) THEN v_actor ELSE NULL END,
    hold_at = CASE WHEN coalesce(p_is_hold, false) THEN now() ELSE NULL END,
    updated_at = now()
  WHERE upper(trim(regexp_replace(batch_id, E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g'))) = v_clean_batch;

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  INSERT INTO public.audit_logs (batch_id, activity, from_loc, to_loc, status, destination, user_name)
  VALUES (
    v_clean_batch,
    CASE WHEN coalesce(p_is_hold, false) THEN 'HOLD' ELSE 'UNHOLD' END,
    '-',
    coalesce(v_clean_reason, CASE WHEN coalesce(p_is_hold, false) THEN 'HOLD_ADMIN' ELSE 'RELEASE_HOLD' END),
    CASE WHEN coalesce(p_is_hold, false) THEN 'HOLD' ELSE 'ACTIVE' END,
    '-',
    v_actor
  );

  RETURN jsonb_build_object(
    'success', true,
    'batch_id', v_clean_batch,
    'is_hold', coalesce(p_is_hold, false),
    'hold_reason', CASE WHEN coalesce(p_is_hold, false) THEN v_clean_reason ELSE NULL END,
    'updated_pallets', v_updated
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_sync_batch_metadata(p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_upserted INT := 0;
  v_updated_pallets INT := 0;
BEGIN
  -- A. Simpan/Perbarui ke tabel referensi rilis (untuk Autocomplete & Inbound baru)
  WITH incoming AS (
    SELECT DISTINCT ON (TRIM(x->>'batch_id'))
      TRIM(x->>'batch_id') AS batch_id,
      NULLIF(TRIM(x->>'product_name'), '') AS product_name,
      CASE WHEN LOWER(TRIM(x->>'status')) LIKE '%quar%' THEN 'Quarantine' ELSE 'Release' END AS status,
      COALESCE(NULLIF(TRIM(x->>'destination'), ''), '-') AS destination
    FROM jsonb_array_elements(p_items) AS x
    WHERE TRIM(COALESCE(x->>'batch_id', '')) <> ''
  )
  INSERT INTO public.release_suggestions (batch_id, product_name, default_status, default_destination, updated_at)
  SELECT batch_id, product_name, status, destination, NOW()
  FROM incoming
  ON CONFLICT (batch_id) DO UPDATE SET
    product_name = COALESCE(EXCLUDED.product_name, public.release_suggestions.product_name),
    default_status = EXCLUDED.default_status,
    default_destination = EXCLUDED.default_destination,
    updated_at = NOW();

  GET DIAGNOSTICS v_upserted = ROW_COUNT;

  -- B. Perbarui status & destinasi palet yang SUDAH ADA di dalam rak 3D / Staging
  WITH incoming AS (
    SELECT DISTINCT ON (TRIM(x->>'batch_id'))
      TRIM(x->>'batch_id') AS batch_id,
      CASE WHEN LOWER(TRIM(x->>'status')) LIKE '%quar%' THEN 'Quarantine' ELSE 'Release' END AS status,
      COALESCE(NULLIF(TRIM(x->>'destination'), ''), '-') AS destination
    FROM jsonb_array_elements(p_items) AS x
    WHERE TRIM(COALESCE(x->>'batch_id', '')) <> ''
  )
  UPDATE public.inventory_pallets p
  SET
    status = i.status,
    destination = i.destination,
    updated_at = NOW()
  FROM incoming i
  WHERE p.batch_id = i.batch_id
    AND (p.status IS DISTINCT FROM i.status OR p.destination IS DISTINCT FROM i.destination);

  GET DIAGNOSTICS v_updated_pallets = ROW_COUNT;

  RETURN jsonb_build_object(
    'success', true,
    'synced_references', v_upserted,
    'updated_active_pallets', v_updated_pallets
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_sync_cek_rilis(p_items jsonb, p_replace_all boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_upserted INT := 0;
  v_updated_pallets INT := 0;
  v_demoted_pallets INT := 0;
BEGIN
  WITH cleaned AS (
    SELECT
      UPPER(TRIM(regexp_replace(COALESCE(x->>'batch_id', ''), E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g'))) AS batch_id,
      NULLIF(TRIM(COALESCE(x->>'product_name', '')), '') AS product_name,
      CASE WHEN LOWER(TRIM(COALESCE(x->>'status', ''))) LIKE '%rel%' THEN 'Release' ELSE 'Quarantine' END AS status
    FROM jsonb_array_elements(p_items) AS x
  ),
  incoming AS (
    SELECT DISTINCT ON (batch_id)
      batch_id,
      product_name,
      status
    FROM cleaned
    WHERE batch_id <> ''
    ORDER BY batch_id, (CASE WHEN status = 'Quarantine' THEN 0 ELSE 1 END)
  )
  INSERT INTO public.release_suggestions (batch_id, product_name, default_status, default_destination, updated_at)
  SELECT batch_id, product_name, status, '-', NOW()
  FROM incoming
  ON CONFLICT (batch_id) DO UPDATE SET
    product_name = COALESCE(EXCLUDED.product_name, public.release_suggestions.product_name),
    default_status = EXCLUDED.default_status,
    updated_at = NOW();

  GET DIAGNOSTICS v_upserted = ROW_COUNT;

  IF p_replace_all THEN
    WITH released_set AS (
      SELECT DISTINCT UPPER(TRIM(regexp_replace(COALESCE(x->>'batch_id', ''), E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g'))) AS batch_id
      FROM jsonb_array_elements(p_items) AS x
      WHERE LOWER(TRIM(COALESCE(x->>'status', ''))) LIKE '%rel%'
        AND TRIM(COALESCE(x->>'batch_id', '')) <> ''
    )
    UPDATE public.release_suggestions r
    SET default_status = 'Quarantine', updated_at = NOW()
    WHERE r.default_status = 'Release'
      AND UPPER(TRIM(r.batch_id)) NOT IN (SELECT batch_id FROM released_set);
  END IF;

  WITH cleaned AS (
    SELECT
      UPPER(TRIM(regexp_replace(COALESCE(x->>'batch_id', ''), E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g'))) AS batch_id,
      CASE WHEN LOWER(TRIM(COALESCE(x->>'status', ''))) LIKE '%rel%' THEN 'Release' ELSE 'Quarantine' END AS status
    FROM jsonb_array_elements(p_items) AS x
  ),
  incoming AS (
    SELECT DISTINCT ON (batch_id) batch_id, status
    FROM cleaned
    WHERE batch_id <> ''
    ORDER BY batch_id, (CASE WHEN status = 'Quarantine' THEN 0 ELSE 1 END)
  )
  UPDATE public.inventory_pallets p
  SET status = i.status, updated_at = NOW()
  FROM incoming i
  WHERE UPPER(TRIM(p.batch_id)) = i.batch_id
    AND p.status IS DISTINCT FROM i.status;

  GET DIAGNOSTICS v_updated_pallets = ROW_COUNT;

  IF p_replace_all THEN
    WITH released_set AS (
      SELECT DISTINCT UPPER(TRIM(regexp_replace(COALESCE(x->>'batch_id', ''), E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g'))) AS batch_id
      FROM jsonb_array_elements(p_items) AS x
      WHERE LOWER(TRIM(COALESCE(x->>'status', ''))) LIKE '%rel%'
        AND TRIM(COALESCE(x->>'batch_id', '')) <> ''
    )
    UPDATE public.inventory_pallets p
    SET status = 'Quarantine', updated_at = NOW()
    WHERE p.status = 'Release'
      AND UPPER(TRIM(p.batch_id)) NOT IN (SELECT batch_id FROM released_set);

    GET DIAGNOSTICS v_demoted_pallets = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'sheet', 'cek_rilis',
    'synced_references', v_upserted,
    'updated_active_pallets', v_updated_pallets + v_demoted_pallets
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_sync_kubikasi(p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN jsonb_build_object(
    'success', true,
    'sheet', 'kubikasi',
    'disabled', true,
    'synced_destinations', 0,
    'updated_active_pallets', 0,
    'message', 'Sync sheet Kubikasi dinonaktifkan; tujuan DC dikelola penuh dari Alokasi PPIC.'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_sync_pending_so(p_items jsonb, p_replace_all boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_upserted INT := 0;
  v_specs_updated INT := 0;
BEGIN
  IF p_replace_all THEN
    DELETE FROM public.pending_so_summary WHERE product_code IS NOT NULL;
  END IF;

  WITH incoming AS (
    SELECT
      UPPER(TRIM(x->>'product_code')) AS product_code,
      UPPER(COALESCE(NULLIF(TRIM(x->>'destination'), ''), 'DC1')) AS destination,
      MAX(NULLIF(TRIM(x->>'product_name'), '')) AS product_name,
      SUM(GREATEST(0, COALESCE((x->>'so_qty_ib')::numeric, 0))) AS so_qty_ib,
      SUM(GREATEST(0, COALESCE((x->>'shipped_qty_ib')::numeric, 0))) AS shipped_qty_ib,
      SUM(GREATEST(0, COALESCE((x->>'remaining_qty_ib')::numeric, 0))) AS remaining_qty_ib,
      MAX(NULLIF(TRIM(x->>'storage_temp'), '')) AS storage_temp,
      SUM(GREATEST(1, COALESCE((x->>'so_count')::int, 1))) AS so_count
    FROM jsonb_array_elements(p_items) AS x
    WHERE TRIM(COALESCE(x->>'product_code', '')) <> ''
    GROUP BY UPPER(TRIM(x->>'product_code')), UPPER(COALESCE(NULLIF(TRIM(x->>'destination'), ''), 'DC1'))
  ),
  computed AS (
    SELECT
      i.product_code,
      i.destination,
      COALESCE(i.product_name, m.product_name, i.product_code) AS product_name,
      i.so_qty_ib,
      i.shipped_qty_ib,
      i.remaining_qty_ib,
      CASE
        WHEN COALESCE(m.ib_per_ob, 0) > 0 THEN FLOOR(i.remaining_qty_ib / m.ib_per_ob)::int
        ELSE FLOOR(i.remaining_qty_ib)::int
      END AS remaining_qty_ob,
      COALESCE(i.storage_temp, m.suhu_pengiriman, '30 °C') AS storage_temp,
      i.so_count
    FROM incoming i
    LEFT JOIN public.muat_product_specs m ON UPPER(m.product_code) = i.product_code
  )
  INSERT INTO public.pending_so_summary (
    product_code, destination, product_name,
    so_qty_ib, shipped_qty_ib, remaining_qty_ib, remaining_qty_ob,
    storage_temp, so_count, updated_at
  )
  SELECT
    product_code, destination, product_name,
    so_qty_ib, shipped_qty_ib, remaining_qty_ib, remaining_qty_ob,
    storage_temp, so_count, NOW()
  FROM computed
  ON CONFLICT (product_code, destination) DO UPDATE SET
    product_name = COALESCE(EXCLUDED.product_name, public.pending_so_summary.product_name),
    so_qty_ib = EXCLUDED.so_qty_ib,
    shipped_qty_ib = EXCLUDED.shipped_qty_ib,
    remaining_qty_ib = EXCLUDED.remaining_qty_ib,
    remaining_qty_ob = EXCLUDED.remaining_qty_ob,
    storage_temp = COALESCE(EXCLUDED.storage_temp, public.pending_so_summary.storage_temp),
    so_count = EXCLUDED.so_count,
    updated_at = NOW();

  GET DIAGNOSTICS v_upserted = ROW_COUNT;

  IF p_replace_all THEN
    UPDATE public.muat_product_specs
    SET so_stock_ob = 0, updated_at = NOW()
    WHERE UPPER(product_code) NOT IN (SELECT DISTINCT product_code FROM public.pending_so_summary);
  END IF;

  WITH totals AS (
    SELECT
      product_code,
      MAX(product_name) AS product_name,
      SUM(remaining_qty_ob)::int AS total_ob,
      MAX(storage_temp) AS storage_temp
    FROM public.pending_so_summary
    GROUP BY product_code
  )
  INSERT INTO public.muat_product_specs (product_code, product_name, ib_per_ob, ob_per_pallet, suhu_pengiriman, so_stock_ob, updated_at)
  SELECT
    t.product_code,
    COALESCE(t.product_name, t.product_code),
    0,
    20,
    CASE WHEN LOWER(COALESCE(t.storage_temp, '')) LIKE '%25%' THEN '25 °C' ELSE '30 °C' END,
    t.total_ob,
    NOW()
  FROM totals t
  ON CONFLICT (product_code) DO UPDATE SET
    product_name = COALESCE(NULLIF(public.muat_product_specs.product_name, ''), EXCLUDED.product_name),
    so_stock_ob = EXCLUDED.so_stock_ob,
    suhu_pengiriman = COALESCE(EXCLUDED.suhu_pengiriman, public.muat_product_specs.suhu_pengiriman),
    updated_at = NOW();

  GET DIAGNOSTICS v_specs_updated = ROW_COUNT;

  RETURN jsonb_build_object(
    'success', true,
    'sheet', 'pending_so',
    'synced_so_rows', v_upserted,
    'updated_product_specs', v_specs_updated
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_undo_inbound(p_batch_id text, p_user_name text DEFAULT '-'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_level INT;
  v_lane TEXT;
  v_zone TEXT;
  v_deleted INT;
BEGIN
  IF public.get_my_role() NOT IN ('admin', 'operator') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Akses ditolak.');
  END IF;

  SELECT level, lane, zone_temp INTO v_level, v_lane, v_zone
  FROM public.inventory_pallets WHERE batch_id = p_batch_id LIMIT 1;

  DELETE FROM public.inventory_pallets WHERE batch_id = p_batch_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  IF v_deleted > 0 THEN
    IF v_zone <> 'STAGING' THEN
      PERFORM public.rpc_compact_lane(v_level, v_lane, p_user_name, FALSE);
    END IF;
    INSERT INTO public.audit_logs (batch_id, activity, from_loc, to_loc, status, destination, user_name)
    VALUES (p_batch_id, 'UNDO_INBOUND', 'System', 'Deleted', 'Deleted', '-', p_user_name);
    RETURN jsonb_build_object('success', true);
  END IF;

  RETURN jsonb_build_object('success', false, 'message', 'Batch ID tidak ditemukan.');
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_update_batch_destination(p_batch_id text, p_destination text, p_user_name text DEFAULT 'Operator'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_clean_batch TEXT;
  v_clean_dest TEXT;
  v_updated_pallets INTEGER := 0;
  v_can_edit_dc BOOLEAN := false;
BEGIN
  -- Trust-boundary check: akun SPV / QA / PROD tidak boleh ubah tujuan DC
  IF coalesce(auth.role(), '') = 'service_role' THEN
    v_can_edit_dc := true;
  ELSIF auth.uid() IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.user_profiles up
      WHERE up.id = auth.uid()
        AND coalesce(up.is_active, true) = true
        AND lower(coalesce(up.role, '')) NOT IN ('spv', 'qa', 'prod', 'spv_qa_prod')
        AND (
          lower(coalesce(up.role, '')) IN ('admin', 'operator', 'ppic')
          OR 'can_shuffle' = ANY(coalesce(up.allowed_permissions, ARRAY[]::text[]))
          OR 'can_ppic_allocate' = ANY(coalesce(up.allowed_permissions, ARRAY[]::text[]))
        )
    ) INTO v_can_edit_dc;
  END IF;

  IF NOT v_can_edit_dc THEN
    RAISE EXCEPTION 'Akses ditolak: akun SPV / QA / PROD tidak dapat mengubah tujuan DC batch.';
  END IF;

  v_clean_batch := upper(trim(regexp_replace(coalesce(p_batch_id, ''), E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g')));
  IF v_clean_batch = '' THEN
    RAISE EXCEPTION 'Nomor batch tidak boleh kosong';
  END IF;

  v_clean_dest := upper(trim(coalesce(p_destination, '-')));
  IF v_clean_dest = '' OR v_clean_dest = 'KOSONG' THEN
    v_clean_dest := '-';
  END IF;

  UPDATE public.inventory_pallets
  SET destination = v_clean_dest
  WHERE upper(trim(regexp_replace(batch_id, E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g'))) = v_clean_batch;
  GET DIAGNOSTICS v_updated_pallets = ROW_COUNT;

  UPDATE public.release_suggestions
  SET default_destination = v_clean_dest
  WHERE upper(trim(regexp_replace(batch_id, E'[\\u200B-\\u200F\\u202A-\\u202E\\uFEFF]', '', 'g'))) = v_clean_batch;

  INSERT INTO public.audit_logs (batch_id, activity, from_loc, to_loc, status, destination, user_name)
  VALUES (v_clean_batch, 'EDIT_DC', '-', v_clean_dest, 'OK', v_clean_dest, coalesce(nullif(trim(p_user_name), ''), 'Operator'));

  RETURN jsonb_build_object(
    'success', true,
    'batch_id', v_clean_batch,
    'destination', v_clean_dest,
    'updated_pallets', v_updated_pallets
  );
END;
$function$;

-- ============================================================================
-- 5. FUNCTION EXECUTE GRANTS
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.fn_calc_pull_request_duration() FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_calc_pull_request_duration() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.fn_sync_pallet_on_batch_change() FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_sync_pallet_on_batch_change() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.has_export_access() FROM anon;
GRANT EXECUTE ON FUNCTION public.has_export_access() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.has_user_permission(p_perm text) FROM anon;
GRANT EXECUTE ON FUNCTION public.has_user_permission(p_perm text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.get_my_role() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_admin_list_users() FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_users() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_admin_save_user_access(p_target_user_id uuid, p_full_name text, p_employee_id text, p_role text, p_is_active boolean, p_allowed_menus text[], p_allowed_permissions text[], p_notes text) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_save_user_access(p_target_user_id uuid, p_full_name text, p_employee_id text, p_role text, p_is_active boolean, p_allowed_menus text[], p_allowed_permissions text[], p_notes text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_clear_staging_batches(p_batch_ids text[], p_reason text, p_doc_code text, p_user_name text) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_clear_staging_batches(p_batch_ids text[], p_reason text, p_doc_code text, p_user_name text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_compact_lane(p_level integer, p_lane text, p_user_name text, p_write_log boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_compact_lane(p_level integer, p_lane text, p_user_name text, p_write_log boolean) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_db_export_chat_logs(p_start_at timestamp with time zone, p_end_at timestamp with time zone) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_db_export_chat_logs(p_start_at timestamp with time zone, p_end_at timestamp with time zone) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_db_export_counts(p_start_at timestamp with time zone, p_end_at timestamp with time zone) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_db_export_counts(p_start_at timestamp with time zone, p_end_at timestamp with time zone) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_db_export_muat_logs(p_start_at timestamp with time zone, p_end_at timestamp with time zone) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_db_export_muat_logs(p_start_at timestamp with time zone, p_end_at timestamp with time zone) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_db_export_pull_requests(p_start_at timestamp with time zone, p_end_at timestamp with time zone) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_db_export_pull_requests(p_start_at timestamp with time zone, p_end_at timestamp with time zone) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_db_export_shuttle_logs(p_start_at timestamp with time zone, p_end_at timestamp with time zone) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_db_export_shuttle_logs(p_start_at timestamp with time zone, p_end_at timestamp with time zone) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_list_chat_users() FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_chat_users() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_move_pallet(p_batch_id text, p_origin_key text, p_target_key text, p_mode text, p_user_name text) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_move_pallet(p_batch_id text, p_origin_key text, p_target_key text, p_mode text, p_user_name text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_process_inbound(p_batch_id text, p_level integer, p_lane text, p_qty_pallet integer, p_mode text, p_status text, p_destination text, p_user_name text) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_process_inbound(p_batch_id text, p_level integer, p_lane text, p_qty_pallet integer, p_mode text, p_status text, p_destination text, p_user_name text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_record_muat_shipment_deduction(p_destination text, p_doc_code text, p_batches jsonb, p_user_name text) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_muat_shipment_deduction(p_destination text, p_doc_code text, p_batches jsonb, p_user_name text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_set_batch_hold(p_batch_id text, p_is_hold boolean, p_reason text, p_user_name text) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_batch_hold(p_batch_id text, p_is_hold boolean, p_reason text, p_user_name text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_sync_batch_metadata(p_items jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_batch_metadata(p_items jsonb) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_sync_cek_rilis(p_items jsonb, p_replace_all boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_cek_rilis(p_items jsonb, p_replace_all boolean) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_sync_kubikasi(p_items jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_kubikasi(p_items jsonb) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_sync_pending_so(p_items jsonb, p_replace_all boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_pending_so(p_items jsonb, p_replace_all boolean) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_undo_inbound(p_batch_id text, p_user_name text) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_undo_inbound(p_batch_id text, p_user_name text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_update_batch_destination(p_batch_id text, p_destination text, p_user_name text) FROM anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_batch_destination(p_batch_id text, p_destination text, p_user_name text) TO authenticated, service_role;

-- ============================================================================
-- 6. TRIGGERS (AUTH.USERS & PUBLIC TABLES)
-- ============================================================================

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

DROP TRIGGER IF EXISTS trg_inventory_pallets_sync_on_batch_change ON public.inventory_pallets;
CREATE TRIGGER trg_inventory_pallets_sync_on_batch_change
  BEFORE INSERT OR UPDATE OF batch_id ON public.inventory_pallets
  FOR EACH ROW EXECUTE FUNCTION public.fn_sync_pallet_on_batch_change();

DROP TRIGGER IF EXISTS trg_pull_request_duration ON public.pallet_pull_requests;
CREATE TRIGGER trg_pull_request_duration
  BEFORE INSERT OR UPDATE ON public.pallet_pull_requests
  FOR EACH ROW EXECUTE FUNCTION public.fn_calc_pull_request_duration();

-- ============================================================================
-- 7. ROW LEVEL SECURITY & POLICIES
-- ============================================================================

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fleet_dispatch_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_pallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_loading_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_operations_feed ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loading_check_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loading_session_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loading_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.muat_product_specs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_pull_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pending_so_summary ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ppic_allocation_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ppic_shipment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_pallet_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.release_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sheet_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spv_ready_shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_settings_admin_write" ON public.app_settings;
CREATE POLICY "app_settings_admin_write" ON public.app_settings FOR ALL TO authenticated USING ((lower(COALESCE(get_my_role(), ''::text)) = 'admin'::text)) WITH CHECK ((lower(COALESCE(get_my_role(), ''::text)) = 'admin'::text));
DROP POLICY IF EXISTS "app_settings_read_all" ON public.app_settings;
CREATE POLICY "app_settings_read_all" ON public.app_settings FOR SELECT TO anon,authenticated USING (true);
DROP POLICY IF EXISTS "Admin & Operator bisa catat log audit" ON public.audit_logs;
CREATE POLICY "Admin & Operator bisa catat log audit" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK ((get_my_role() = ANY (ARRAY['admin'::text, 'operator'::text])));
DROP POLICY IF EXISTS "Authenticated user bisa baca log audit" ON public.audit_logs;
CREATE POLICY "Authenticated user bisa baca log audit" ON public.audit_logs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "chat_rooms_insert_auth" ON public.chat_rooms;
CREATE POLICY "chat_rooms_insert_auth" ON public.chat_rooms FOR INSERT TO authenticated WITH CHECK (((room_type = ANY (ARRAY['group'::text, 'dm'::text, 'self'::text])) AND (auth.uid() = ANY (member_ids))));
DROP POLICY IF EXISTS "chat_rooms_select_member" ON public.chat_rooms;
CREATE POLICY "chat_rooms_select_member" ON public.chat_rooms FOR SELECT TO authenticated USING (((room_type = 'global'::text) OR (auth.uid() = ANY (member_ids)) OR (created_by = auth.uid())));
DROP POLICY IF EXISTS "chat_rooms_update_member" ON public.chat_rooms;
CREATE POLICY "chat_rooms_update_member" ON public.chat_rooms FOR UPDATE TO authenticated USING (((room_type <> 'global'::text) AND ((auth.uid() = ANY (member_ids)) OR (created_by = auth.uid())))) WITH CHECK (((room_type <> 'global'::text) AND ((auth.uid() = ANY (member_ids)) OR (created_by = auth.uid()))));
DROP POLICY IF EXISTS "fleet_plans_select_auth" ON public.fleet_dispatch_plans;
CREATE POLICY "fleet_plans_select_auth" ON public.fleet_dispatch_plans FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "fleet_plans_write_logistics" ON public.fleet_dispatch_plans;
CREATE POLICY "fleet_plans_write_logistics" ON public.fleet_dispatch_plans FOR ALL TO authenticated USING ((EXISTS ( SELECT 1
   FROM user_profiles up
  WHERE ((up.id = ( SELECT auth.uid() AS uid)) AND ((lower(COALESCE(up.role, ''::text)) = ANY (ARRAY['admin'::text, 'spv_qa_prod'::text, 'spv'::text, 'qa'::text, 'prod'::text])) OR ('can_fleet_plan'::text = ANY (COALESCE(up.allowed_permissions, ARRAY[]::text[])))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM user_profiles up
  WHERE ((up.id = ( SELECT auth.uid() AS uid)) AND ((lower(COALESCE(up.role, ''::text)) = ANY (ARRAY['admin'::text, 'spv_qa_prod'::text, 'spv'::text, 'qa'::text, 'prod'::text])) OR ('can_fleet_plan'::text = ANY (COALESCE(up.allowed_permissions, ARRAY[]::text[]))))))));
DROP POLICY IF EXISTS "Admin & Operator bisa ubah stok rak" ON public.inventory_pallets;
CREATE POLICY "Admin & Operator bisa ubah stok rak" ON public.inventory_pallets FOR ALL TO authenticated USING ((get_my_role() = ANY (ARRAY['admin'::text, 'operator'::text])));
DROP POLICY IF EXISTS "Authenticated user bisa baca stok rak" ON public.inventory_pallets;
CREATE POLICY "Authenticated user bisa baca stok rak" ON public.inventory_pallets FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "live_loading_insert_auth" ON public.live_loading_state;
CREATE POLICY "live_loading_insert_auth" ON public.live_loading_state FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "live_loading_select_auth" ON public.live_loading_state;
CREATE POLICY "live_loading_select_auth" ON public.live_loading_state FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "live_loading_update_auth" ON public.live_loading_state;
CREATE POLICY "live_loading_update_auth" ON public.live_loading_state FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "live_ops_insert_auth" ON public.live_operations_feed;
CREATE POLICY "live_ops_insert_auth" ON public.live_operations_feed FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "live_ops_select_auth" ON public.live_operations_feed;
CREATE POLICY "live_ops_select_auth" ON public.live_operations_feed FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "loading_logs_select_auth" ON public.loading_check_logs;
CREATE POLICY "loading_logs_select_auth" ON public.loading_check_logs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "loading_logs_write_ops" ON public.loading_check_logs;
CREATE POLICY "loading_logs_write_ops" ON public.loading_check_logs FOR ALL TO authenticated USING (has_user_permission('can_muat_write'::text)) WITH CHECK (has_user_permission('can_muat_write'::text));
DROP POLICY IF EXISTS "loading_items_select_auth" ON public.loading_session_items;
CREATE POLICY "loading_items_select_auth" ON public.loading_session_items FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "loading_items_write_ops" ON public.loading_session_items;
CREATE POLICY "loading_items_write_ops" ON public.loading_session_items FOR ALL TO authenticated USING (has_user_permission('can_muat_write'::text)) WITH CHECK (has_user_permission('can_muat_write'::text));
DROP POLICY IF EXISTS "loading_sessions_delete_admin" ON public.loading_sessions;
CREATE POLICY "loading_sessions_delete_admin" ON public.loading_sessions FOR DELETE TO authenticated USING ((lower(COALESCE(get_my_role(), ''::text)) = 'admin'::text));
DROP POLICY IF EXISTS "loading_sessions_insert_ops" ON public.loading_sessions;
CREATE POLICY "loading_sessions_insert_ops" ON public.loading_sessions FOR INSERT TO authenticated WITH CHECK (has_user_permission('can_muat_write'::text));
DROP POLICY IF EXISTS "loading_sessions_select_auth" ON public.loading_sessions;
CREATE POLICY "loading_sessions_select_auth" ON public.loading_sessions FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "loading_sessions_update_ops" ON public.loading_sessions;
CREATE POLICY "loading_sessions_update_ops" ON public.loading_sessions FOR UPDATE TO authenticated USING (has_user_permission('can_muat_write'::text)) WITH CHECK (has_user_permission('can_muat_write'::text));
DROP POLICY IF EXISTS "Admin & Operator bisa baca master kode" ON public.master_codes;
CREATE POLICY "Admin & Operator bisa baca master kode" ON public.master_codes FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Hanya Admin bisa import/edit master kode" ON public.master_codes;
CREATE POLICY "Hanya Admin bisa import/edit master kode" ON public.master_codes FOR ALL TO authenticated USING ((get_my_role() = 'admin'::text));
DROP POLICY IF EXISTS "muat_specs_select_auth" ON public.muat_product_specs;
CREATE POLICY "muat_specs_select_auth" ON public.muat_product_specs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "muat_specs_write_ops" ON public.muat_product_specs;
CREATE POLICY "muat_specs_write_ops" ON public.muat_product_specs FOR ALL TO authenticated USING ((lower(COALESCE(get_my_role(), ''::text)) = ANY (ARRAY['admin'::text, 'operator'::text]))) WITH CHECK ((lower(COALESCE(get_my_role(), ''::text)) = ANY (ARRAY['admin'::text, 'operator'::text])));
DROP POLICY IF EXISTS "pallet_designs_admin_all" ON public.pallet_designs;
CREATE POLICY "pallet_designs_admin_all" ON public.pallet_designs FOR ALL TO authenticated USING ((EXISTS ( SELECT 1
   FROM user_profiles
  WHERE ((user_profiles.id = auth.uid()) AND (lower(user_profiles.role) = 'admin'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM user_profiles
  WHERE ((user_profiles.id = auth.uid()) AND (lower(user_profiles.role) = 'admin'::text)))));
DROP POLICY IF EXISTS "pallet_designs_select_authenticated" ON public.pallet_designs;
CREATE POLICY "pallet_designs_select_authenticated" ON public.pallet_designs FOR SELECT TO anon,authenticated USING (true);
DROP POLICY IF EXISTS "pull_req_delete_auth" ON public.pallet_pull_requests;
CREATE POLICY "pull_req_delete_auth" ON public.pallet_pull_requests FOR DELETE TO authenticated USING (true);
DROP POLICY IF EXISTS "pull_req_insert_auth" ON public.pallet_pull_requests;
CREATE POLICY "pull_req_insert_auth" ON public.pallet_pull_requests FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "pull_req_select_auth" ON public.pallet_pull_requests;
CREATE POLICY "pull_req_select_auth" ON public.pallet_pull_requests FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "pull_req_update_auth" ON public.pallet_pull_requests;
CREATE POLICY "pull_req_update_auth" ON public.pallet_pull_requests FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "pending_so_admin_write" ON public.pending_so_summary;
CREATE POLICY "pending_so_admin_write" ON public.pending_so_summary FOR ALL TO authenticated USING ((lower(COALESCE(get_my_role(), ''::text)) = 'admin'::text)) WITH CHECK ((lower(COALESCE(get_my_role(), ''::text)) = 'admin'::text));
DROP POLICY IF EXISTS "pending_so_select_auth" ON public.pending_so_summary;
CREATE POLICY "pending_so_select_auth" ON public.pending_so_summary FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ppic_ledger_select_auth" ON public.ppic_allocation_ledger;
CREATE POLICY "ppic_ledger_select_auth" ON public.ppic_allocation_ledger FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ppic_ledger_write_ppic_admin" ON public.ppic_allocation_ledger;
CREATE POLICY "ppic_ledger_write_ppic_admin" ON public.ppic_allocation_ledger FOR ALL TO authenticated USING ((EXISTS ( SELECT 1
   FROM user_profiles up
  WHERE ((up.id = auth.uid()) AND ((lower(COALESCE(up.role, ''::text)) = ANY (ARRAY['admin'::text, 'ppic'::text])) OR ('can_ppic_allocate'::text = ANY (COALESCE(up.allowed_permissions, ARRAY[]::text[])))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM user_profiles up
  WHERE ((up.id = auth.uid()) AND ((lower(COALESCE(up.role, ''::text)) = ANY (ARRAY['admin'::text, 'ppic'::text])) OR ('can_ppic_allocate'::text = ANY (COALESCE(up.allowed_permissions, ARRAY[]::text[]))))))));
DROP POLICY IF EXISTS "ppic_req_select_auth" ON public.ppic_shipment_requests;
CREATE POLICY "ppic_req_select_auth" ON public.ppic_shipment_requests FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ppic_req_write_ops" ON public.ppic_shipment_requests;
CREATE POLICY "ppic_req_write_ops" ON public.ppic_shipment_requests FOR ALL TO authenticated USING ((lower(COALESCE(get_my_role(), ''::text)) = ANY (ARRAY['admin'::text, 'operator'::text]))) WITH CHECK ((lower(COALESCE(get_my_role(), ''::text)) = ANY (ARRAY['admin'::text, 'operator'::text])));
DROP POLICY IF EXISTS "product_pallet_mappings_admin_all" ON public.product_pallet_mappings;
CREATE POLICY "product_pallet_mappings_admin_all" ON public.product_pallet_mappings FOR ALL TO authenticated USING ((EXISTS ( SELECT 1
   FROM user_profiles
  WHERE ((user_profiles.id = auth.uid()) AND (lower(user_profiles.role) = 'admin'::text))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM user_profiles
  WHERE ((user_profiles.id = auth.uid()) AND (lower(user_profiles.role) = 'admin'::text)))));
DROP POLICY IF EXISTS "product_pallet_mappings_select_authenticated" ON public.product_pallet_mappings;
CREATE POLICY "product_pallet_mappings_select_authenticated" ON public.product_pallet_mappings FOR SELECT TO anon,authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated user bisa baca suggestion rilis" ON public.release_suggestions;
CREATE POLICY "Authenticated user bisa baca suggestion rilis" ON public.release_suggestions FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Hanya Admin bisa import/edit suggestion rilis" ON public.release_suggestions;
CREATE POLICY "Hanya Admin bisa import/edit suggestion rilis" ON public.release_suggestions FOR ALL TO authenticated USING ((get_my_role() = 'admin'::text));
DROP POLICY IF EXISTS "sheet_sync_logs_select_auth" ON public.sheet_sync_logs;
CREATE POLICY "sheet_sync_logs_select_auth" ON public.sheet_sync_logs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "spv_ready_select_auth" ON public.spv_ready_shipments;
CREATE POLICY "spv_ready_select_auth" ON public.spv_ready_shipments FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "spv_ready_write_spv_ppic_admin" ON public.spv_ready_shipments;
CREATE POLICY "spv_ready_write_spv_ppic_admin" ON public.spv_ready_shipments FOR ALL TO authenticated USING ((EXISTS ( SELECT 1
   FROM user_profiles up
  WHERE ((up.id = auth.uid()) AND ((lower(COALESCE(up.role, ''::text)) = ANY (ARRAY['admin'::text, 'spv_qa_prod'::text, 'spv'::text, 'qa'::text, 'prod'::text, 'ppic'::text])) OR ('can_spv_ready_ship'::text = ANY (COALESCE(up.allowed_permissions, ARRAY[]::text[]))) OR ('can_ppic_allocate'::text = ANY (COALESCE(up.allowed_permissions, ARRAY[]::text[])))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM user_profiles up
  WHERE ((up.id = auth.uid()) AND ((lower(COALESCE(up.role, ''::text)) = ANY (ARRAY['admin'::text, 'spv_qa_prod'::text, 'spv'::text, 'qa'::text, 'prod'::text, 'ppic'::text])) OR ('can_spv_ready_ship'::text = ANY (COALESCE(up.allowed_permissions, ARRAY[]::text[]))) OR ('can_ppic_allocate'::text = ANY (COALESCE(up.allowed_permissions, ARRAY[]::text[]))))))));
DROP POLICY IF EXISTS "Hanya admin ubah role user" ON public.user_profiles;
CREATE POLICY "Hanya admin ubah role user" ON public.user_profiles FOR UPDATE TO public USING ((get_my_role() = 'admin'::text));
DROP POLICY IF EXISTS "User bisa baca profil sendiri & admin baca semua" ON public.user_profiles;
CREATE POLICY "User bisa baca profil sendiri & admin baca semua" ON public.user_profiles FOR SELECT TO public USING (((auth.uid() = id) OR (get_my_role() = 'admin'::text)));
DROP POLICY IF EXISTS "user_profiles_admin_update" ON public.user_profiles;
CREATE POLICY "user_profiles_admin_update" ON public.user_profiles FOR UPDATE TO authenticated USING ((lower(COALESCE(get_my_role(), ''::text)) = 'admin'::text)) WITH CHECK ((lower(COALESCE(get_my_role(), ''::text)) = 'admin'::text));
DROP POLICY IF EXISTS "warehouse_messages_delete_own_or_admin" ON public.warehouse_messages;
CREATE POLICY "warehouse_messages_delete_own_or_admin" ON public.warehouse_messages FOR DELETE TO authenticated USING (((auth.uid() = user_id) OR (lower(COALESCE(get_my_role(), ''::text)) = 'admin'::text)));
DROP POLICY IF EXISTS "warehouse_messages_insert_own" ON public.warehouse_messages;
CREATE POLICY "warehouse_messages_insert_own" ON public.warehouse_messages FOR INSERT TO authenticated WITH CHECK (((auth.uid() = user_id) AND ((room_id = 'global_gudang'::text) OR (EXISTS ( SELECT 1
   FROM chat_rooms r
  WHERE ((r.id = warehouse_messages.room_id) AND ((r.room_type = 'global'::text) OR (auth.uid() = ANY (r.member_ids)))))))));
DROP POLICY IF EXISTS "warehouse_messages_select_authenticated" ON public.warehouse_messages;
CREATE POLICY "warehouse_messages_select_authenticated" ON public.warehouse_messages FOR SELECT TO authenticated USING (((room_id = 'global_gudang'::text) OR (EXISTS ( SELECT 1
   FROM chat_rooms r
  WHERE ((r.id = warehouse_messages.room_id) AND ((r.room_type = 'global'::text) OR (auth.uid() = ANY (r.member_ids))))))));

-- ============================================================================
-- 7B. TABLE & SEQUENCE PRIVILEGES (WAJIB DI SUPABASE BARU AGAR RLS BEKERJA)
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON public.app_settings, public.pallet_designs, public.product_pallet_mappings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO authenticated, service_role;

-- ============================================================================
-- 8. STORAGE BUCKET (CHAT ATTACHMENTS)
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('chat-attachments', 'chat-attachments', true, 10485760)
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS "chat_attachments_delete_own" ON storage.objects;
CREATE POLICY "chat_attachments_delete_own" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'chat-attachments'::text) AND (owner = auth.uid())));
DROP POLICY IF EXISTS "chat_attachments_insert_auth" ON storage.objects;
CREATE POLICY "chat_attachments_insert_auth" ON storage.objects FOR INSERT TO authenticated WITH CHECK ((bucket_id = 'chat-attachments'::text));
DROP POLICY IF EXISTS "chat_attachments_select_public" ON storage.objects;
CREATE POLICY "chat_attachments_select_public" ON storage.objects FOR SELECT TO public USING ((bucket_id = 'chat-attachments'::text));

-- ============================================================================
-- 9. SUPABASE REALTIME PUBLICATION (16 TABEL LIVE)
-- ============================================================================

DO $$
DECLARE
  v_tbl TEXT;
  v_tables TEXT[] := ARRAY['app_settings', 'chat_rooms', 'fleet_dispatch_plans', 'inventory_pallets', 'live_loading_state', 'live_operations_feed', 'loading_sessions', 'muat_product_specs', 'pallet_pull_requests', 'pending_so_summary', 'ppic_allocation_ledger', 'ppic_shipment_requests', 'sheet_sync_logs', 'spv_ready_shipments', 'user_profiles', 'warehouse_messages'];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;
