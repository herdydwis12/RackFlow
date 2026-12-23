# RackFlow · 3D Shuttle Warehouse & Dispatch ERP

**RackFlow** adalah sistem operasional gudang dan pengiriman modern berbasis web untuk gudang rak *Radio Shuttle* (25°C & 30°C), dirancang untuk menggantikan kertas ceklis muat, koordinasi manual via chat/WA, dan perhitungan armada di Excel.

## Fitur Utama

- **3D Digital Twin Shuttle Rack (`Three.js` / `@react-three/fiber`):** Visualisasi 700 slot rak (Zona 25°C & 30°C, 5 Level, 28 Deep) dengan model palet 3D `.glb`, mode X-Ray, heatmap okupansi, Forklift POV, dan interaksi langsung.
- **0ms Optimistic Field Operations (`Inbound`, `Shuffle`, `Eye 2D`):** Pindah rak per-batch 2-tap untuk operator HP, auto-compact lorong, undo 1-klik, dan kotak aksi batch terpadu sesuai role (`Ubah DC`, `Admin Hold`, `Request Turun`).
- **Checklist Muat Digital (Tablet) & Monitor Muat Live (Admin SJ):** Perhitungan otomatis OB/palet, eceran, stok SO (IB), batas kubikasi armada (`CDD`, `FUSO`, `BUP`), serta pantauan baca-saja real-time untuk pembuatan Surat Jalan.
- **Alur Alokasi Harian & Perencanaan Armada (`SPV -> PPIC -> Keep Mobil -> Pesan Mobil`):** Carry-over alokasi harian otomatis, mode alokasi per produk maupun per batch, keep mobil hari ini, serta rekomendasi order truk besok otomatis + format salin WhatsApp.
- **Layar TV Live Gudang:** Papan pantau animasi real-time yang menghubungkan aktivitas tim Forklift dengan progres tim Muat di dermaga.
- **RBAC 4 Peran & Export Log Excel:** Hak akses granular (`Admin`, `Operator`, `SPV/QA/PROD`, `PPIC`), chat tim real-time, dan ekspor laporan `.xlsx` berdasarkan rentang tanggal.

## Tech Stack

- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS v4, Three.js (`@react-three/fiber`, `@react-three/drei`)
- **Backend & Realtime:** Supabase (PostgreSQL, Row-Level Security, RPC, Auth, Realtime, Storage)
- **Edge Hosting & Sync API:** Cloudflare Workers (`wrangler.jsonc`) + Google Sheets Auto-Sync (`google_sheets_auto_sync.gs`)

## Setup Cepat (Demo / Client Baru)

1. Jalankan `supabase_portfolio_schema.sql` lalu `supabase_portfolio_seed.sql` di Supabase SQL Editor.
2. Buat akun di **Supabase Auth -> Users** dan tetapkan peran di `public.user_profiles`.
3. Isi `web-app/.env.local` (lokal) atau **Cloudflare Build & Runtime Variables**:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` *(khusus Runtime Secret backend `/api/sync`)*
   - `SYNC_API_KEY` *(khusus Runtime Secret backend `/api/sync`)*
4. Jalankan lokal:
   ```bash
   cd web-app
   npm ci
   npm run dev
   ```
5. Deploy Cloudflare Workers:
   ```bash
   npx wrangler deploy
   ```
