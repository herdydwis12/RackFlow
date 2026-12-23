export type AppRole = 'admin' | 'operator' | 'spv_qa_prod' | 'ppic';

export type TabId =
  | 'INBOUND'
  | 'SHUFFLE'
  | 'STAGING'
  | 'EYE'
  | '3D'
  | 'LIVE'
  | 'MUAT'
  | 'MONITOR_MUAT'
  | 'SIAP_KIRIM'
  | 'PPIC'
  | 'KEEP_MOBIL'
  | 'ORDER_MOBIL'
  | 'CHAT'
  | 'DATA'
  | 'DATABASE'
  | 'ADMIN';

export type ActiveViewId = 'HOME' | TabId;

export type PermissionId =
  | 'can_inbound'
  | 'can_shuffle'
  | 'can_clear_staging'
  | 'can_compact'
  | 'can_request_pull_spv'
  | 'can_request_pull_muat'
  | 'can_muat_write'
  | 'can_spv_ready_ship'
  | 'can_ppic_allocate'
  | 'can_fleet_plan'
  | 'can_export_db';

export type MenuGroupName =
  | 'Gudang & Rak'
  | 'Alur Pengiriman'
  | 'Komunikasi & Layar'
  | 'Pengaturan';

export interface MenuOption {
  id: TabId;
  label: string;
  shortLabel: string;
  group: MenuGroupName;
  stepNo?: number;
  hint: string;
  guideSteps: string[];
}

export interface PermissionOption {
  id: PermissionId;
  label: string;
  group: string;
}

export interface RolePreset {
  id: AppRole;
  label: string;
  shortLabel: string;
  summary: string;
  defaultMenus: TabId[];
  defaultPermissions: PermissionId[];
}

export const MENU_GROUP_ORDER: MenuGroupName[] = [
  'Gudang & Rak',
  'Alur Pengiriman',
  'Komunikasi & Layar',
  'Pengaturan',
];

export const ALL_MENU_OPTIONS: MenuOption[] = [
  {
    id: 'INBOUND',
    label: 'Barang Masuk',
    shortLabel: 'Masuk',
    group: 'Gudang & Rak',
    hint: 'Catat palet produksi baru yang masuk ke lorong rak.',
    guideSteps: [
      'Pilih pintu masuk: Belakang (isi normal ke dalam) atau Depan (dorong stok lama mundur).',
      'Ketik kode/nomor batch, lalu cek jumlah palet dan lokasi Level serta Lane tujuan.',
      'Pastikan kapasitas rak cukup, lalu tekan Simpan ke Rak.',
    ],
  },
  {
    id: 'SHUFFLE',
    label: 'Pindah Rak',
    shortLabel: 'Pindah',
    group: 'Gudang & Rak',
    hint: 'Pindahkan satu batch antar rak atau turunkan ke area Transit.',
    guideSteps: [
      'Pilih zona Suhu (25°C di kiri, 30°C di kanan) dan sisi pintu Depan / Belakang.',
      'Ketuk 1 kali rak asal (kartu akan tersorot biru), lalu ketuk rak tujuan atau kotak Transit di bawah.',
      'Jika salah ketuk, tekan tombol Batalkan di banner atas dalam 8 detik atau buka Riwayat.',
    ],
  },
  {
    id: 'EYE',
    label: 'Peta Lorong 2D',
    shortLabel: 'Peta 2D',
    group: 'Gudang & Rak',
    hint: 'Lihat isi lengkap tiap lorong dari Deep 28 sampai Deep 1.',
    guideSteps: [
      'Pilih Suhu 25°C atau 30°C, lalu pilih Level 1 sampai 5.',
      'Gunakan kotak Cari Batch di kanan atas untuk langsung melompat ke posisi barang.',
      'Tekan tombol Padatkan di atas lorong untuk merapatkan celah kosong, atau ketuk batch untuk Request Turun (SPV).',
    ],
  },
  {
    id: '3D',
    label: 'Gudang 3D',
    shortLabel: '3D',
    group: 'Gudang & Rak',
    hint: 'Tampilan visual 3D seluruh rak gudang, robot shuttle, dan area transit.',
    guideSteps: [
      'Geser layar untuk memutar sudut pandang, cubit/scroll untuk zoom.',
      'Ketuk palet untuk melihat detail batch, status QC, dan aksi pindah cepat.',
      'Buka menu Filter & Tampilan di kiri atas untuk X-Ray kedalaman, mode warna, atau kamera POV.',
    ],
  },
  {
    id: 'STAGING',
    label: 'Bersihkan Transit',
    shortLabel: 'Transit',
    group: 'Gudang & Rak',
    hint: 'Hapus batch di area Transit yang sudah terkirim atau diambil.',
    guideSteps: [
      'Cari batch di area Transit (Staging) yang sudah dimuat ke mobil.',
      'Centang beberapa batch sekaligus atau tekan tombol Hapus di sisi kanan baris.',
      'Pilih alasan penghapusan lalu konfirmasi agar area Transit tetap rapi.',
    ],
  },
  {
    id: 'SIAP_KIRIM',
    label: 'Siap Kirim (SPV)',
    shortLabel: 'SPV',
    group: 'Alur Pengiriman',
    stepNo: 1,
    hint: 'Langkah 1: SPV mencatat batch yang siap dialokasikan ke cabang.',
    guideSteps: [
      'Pilih tanggal pengiriman di bagian atas.',
      'Ketik atau pilih Nomor Batch (jumlah IB terisi otomatis dari Master Kode Kolom L).',
      'Tekan + Tambah atau gunakan Paste Excel untuk memasukkan banyak batch sekaligus.',
    ],
  },
  {
    id: 'PPIC',
    label: 'Bagi Alokasi (PPIC)',
    shortLabel: 'PPIC',
    group: 'Alur Pengiriman',
    stepNo: 2,
    hint: 'Langkah 2: PPIC membagi stok siap kirim ke tiap DC (DC1, DC2, DC3, Export).',
    guideSteps: [
      'Produk dari SPV hari ini dan sisa carry-over kemarin tampil otomatis di tabel.',
      'Isi angka alokasi (dalam IB) ke kolom DC 1, DC 2, DC 3, atau DD/Export sesuai Stock SO.',
      'Tekan Simpan di baris produk atau Simpan Semua di kanan atas.',
    ],
  },
  {
    id: 'KEEP_MOBIL',
    label: 'Keep Mobil Hari Ini',
    shortLabel: 'Keep',
    group: 'Alur Pengiriman',
    stepNo: 3,
    hint: 'Langkah 3: Tandai sisa mobil hari ini dan centang produk yang di-keep sebelum pesan besok.',
    guideSteps: [
      'Pilih tujuan DC yang masih memiliki mobil belum muat hari ini.',
      'Tandai status mobil (Belum Muat / Sudah Muat) atau tambah unit sisa hari ini.',
      'Centang produk yang di-keep untuk mobil hari ini, lalu tekan Simpan Keep.',
    ],
  },
  {
    id: 'ORDER_MOBIL',
    label: 'Pesan Mobil Besok',
    shortLabel: 'Armada',
    group: 'Alur Pengiriman',
    stepNo: 4,
    hint: 'Langkah 4: Muat palet ke Bigmama 36 slot & pilih truk sewa (CDD/FUSO/BUP) secara visual.',
    guideSteps: [
      'Pilih tujuan DC di bagian atas (DC 1, DC 2, DC 3, atau DD/Stuffing).',
      'Ketuk kotak produk untuk memuatnya ke truk Bigmama (maks 36 palet) atau tekan Auto Isi 36 Plt.',
      'Cek meteran kubikasi truk sewa (CDD/FUSO/BUP), lalu tekan Salin WA atau Kunci Order.',
    ],
  },
  {
    id: 'MUAT',
    label: 'Muat ke Mobil',
    shortLabel: 'Muat',
    group: 'Alur Pengiriman',
    stepNo: 5,
    hint: 'Langkah 5: Checklist palet & eceran saat barang dinaikkan ke truk.',
    guideSteps: [
      'Pilih tujuan mobil (Jakarta, Surabaya, Cikarang, atau Export), lalu isi Plat & KIR mobil.',
      'Tekan tombol + di daftar Batch Rilis (kanan) untuk memasukkan barang ke tabel muat.',
      'Ketuk kotak angka palet 1, 2, dst saat masuk ke truk, lalu tekan Selesai Muat.',
    ],
  },
  {
    id: 'MONITOR_MUAT',
    label: 'Pantau Muat (SJ)',
    shortLabel: 'Pantau',
    group: 'Alur Pengiriman',
    stepNo: 6,
    hint: 'Langkah 6: Admin memantau barang yang masuk mobil secara live untuk buat Surat Jalan.',
    guideSteps: [
      'Pilih tujuan DC yang sedang proses muat di bagian atas.',
      'Semua ceklis palet dari tablet operator tampil otomatis secara real-time (mode baca saja).',
      'Tekan Salin Ringkasan SJ untuk menyalin rincian batch ke dokumen Surat Jalan.',
    ],
  },
  {
    id: 'CHAT',
    label: 'Chat Tim',
    shortLabel: 'Chat',
    group: 'Komunikasi & Layar',
    hint: 'Koordinasi cepat antar tim gudang, grup, dan kirim tag nomor batch.',
    guideSteps: [
      'Pilih Grup Tim Gudang atau nama rekan kerja di daftar sebelah kiri.',
      'Ketik # diikuti nomor batch untuk menautkan lokasi rak agar bisa diklik langsung.',
      'Gunakan tombol klip kertas atau Ctrl+V untuk mengirim foto kondisi palet.',
    ],
  },
  {
    id: 'LIVE',
    label: 'Layar TV Live',
    shortLabel: 'TV Live',
    group: 'Komunikasi & Layar',
    hint: 'Tampilan layar besar TV gudang: animasi forklift & progres muat mobil.',
    guideSteps: [
      'Tekan Layar Penuh untuk menampilkan di TV gudang.',
      'Sisi kiri menampilkan aktivitas forklift & shuttle secara live.',
      'Sisi kanan menampilkan progres barang yang sedang dimuat ke mobil.',
    ],
  },
  {
    id: 'DATA',
    label: 'Import & Sync',
    shortLabel: 'Sync',
    group: 'Pengaturan',
    hint: 'Upload Excel/CSV, atur model 3D palet, dan pantau Auto-Sync Google Sheets.',
    guideSteps: [
      'Pilih sub-menu: Import Excel, Model 3D (.glb), atau Auto-Sync Google Sheets.',
      'Untuk upload file, pilih jenis data lalu unggah file .xlsx / .csv dan cek pratinjau sebelum Simpan.',
      'Gunakan tab Auto-Sync untuk memantau log sinkronisasi otomatis dari Spreadsheet.',
    ],
  },
  {
    id: 'DATABASE',
    label: 'Export Laporan',
    shortLabel: 'Laporan',
    group: 'Pengaturan',
    hint: 'Unduh riwayat log gudang, muat, penurunan batch, dan chat ke Excel.',
    guideSteps: [
      'Pilih rentang tanggal cepat (Hari Ini, 7 Hari, 30 Hari) atau isi tanggal kustom.',
      'Unduh per kategori log atau tekan Export Semua (8 Sheet) sekaligus.',
    ],
  },
  {
    id: 'ADMIN',
    label: 'Kelola Akun',
    shortLabel: 'Akun',
    group: 'Pengaturan',
    hint: 'Buat akun baru, atur peran, hak akses menu, password, dan tema aplikasi.',
    guideSteps: [
      'Pilih nama akun di daftar kiri untuk mengubah peran, menu, atau izin fungsinya.',
      'Tekan + Akun Baru di kanan atas untuk membuat user baru tanpa masuk ke Supabase.',
      'Gunakan tombol Ubah Password untuk reset sandi akun lain atau ganti tema global di bagian atas.',
    ],
  },
];

export const MENU_BY_ID: Record<TabId, MenuOption> = ALL_MENU_OPTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<TabId, MenuOption>
);

export const ALL_PERMISSION_OPTIONS: PermissionOption[] = [
  {
    id: 'can_inbound',
    label: 'Input & Undo Barang Masuk (Inbound)',
    group: 'Gudang',
  },
  {
    id: 'can_shuffle',
    label: 'Pindah Rak & Turunkan ke Transit (Pindah Rak & 3D)',
    group: 'Gudang',
  },
  {
    id: 'can_clear_staging',
    label: 'Hapus Batch dari Area Transit (Staging & Muat)',
    group: 'Gudang',
  },
  {
    id: 'can_compact',
    label: 'Padatkan Lorong Kosong (Peta 2D & 3D)',
    group: 'Gudang',
  },
  {
    id: 'can_request_pull_spv',
    label: 'Ajukan Request Turun Bintang Emas (Admin) / Biru (SPV)',
    group: 'Permintaan',
  },
  {
    id: 'can_request_pull_muat',
    label: 'Ajukan Request Turun Bintang Ungu (Operator Muat)',
    group: 'Permintaan',
  },
  {
    id: 'can_muat_write',
    label: 'Ceklis & Simpan Data Muat ke Mobil',
    group: 'Pengiriman',
  },
  {
    id: 'can_spv_ready_ship',
    label: 'Catat Batch Siap Kirim (SPV)',
    group: 'Pengiriman',
  },
  {
    id: 'can_ppic_allocate',
    label: 'Bagi Alokasi Harian per DC (PPIC)',
    group: 'Pengiriman',
  },
  {
    id: 'can_fleet_plan',
    label: 'Hitung, Edit & Kunci Pesan Mobil Besok',
    group: 'Pengiriman',
  },
  {
    id: 'can_export_db',
    label: 'Export Laporan Excel (Database)',
    group: 'Pengaturan',
  },
];

export const ROLE_PRESETS: Record<AppRole, RolePreset> = {
  admin: {
    id: 'admin',
    label: 'Admin',
    shortLabel: 'Admin',
    summary: 'Kontrol penuh seluruh operasional gudang, pengiriman, akun, dan laporan.',
    defaultMenus: [
      'INBOUND',
      'SHUFFLE',
      'EYE',
      '3D',
      'STAGING',
      'SIAP_KIRIM',
      'PPIC',
      'KEEP_MOBIL',
      'ORDER_MOBIL',
      'MUAT',
      'MONITOR_MUAT',
      'CHAT',
      'LIVE',
      'DATA',
      'DATABASE',
      'ADMIN',
    ],
    defaultPermissions: [
      'can_inbound',
      'can_shuffle',
      'can_clear_staging',
      'can_compact',
      'can_request_pull_spv',
      'can_request_pull_muat',
      'can_muat_write',
      'can_spv_ready_ship',
      'can_ppic_allocate',
      'can_fleet_plan',
      'can_export_db',
    ],
  },
  operator: {
    id: 'operator',
    label: 'Operator Gudang',
    shortLabel: 'Operator',
    summary: 'Operasional harian di HP (Barang Masuk, Pindah Rak, Peta 2D, Transit) & Muat di Tablet.',
    defaultMenus: ['INBOUND', 'SHUFFLE', 'EYE', 'STAGING', 'MUAT', 'CHAT'],
    defaultPermissions: [
      'can_inbound',
      'can_shuffle',
      'can_clear_staging',
      'can_compact',
      'can_request_pull_muat',
      'can_muat_write',
    ],
  },
  spv_qa_prod: {
    id: 'spv_qa_prod',
    label: 'SPV / QA / PROD',
    shortLabel: 'SPV/QA',
    summary: 'Catat Siap Kirim, Keep & Pesan Mobil, pantau Peta 2D & 3D, serta Request Turun biru.',
    defaultMenus: ['SIAP_KIRIM', 'KEEP_MOBIL', 'ORDER_MOBIL', 'EYE', '3D'],
    defaultPermissions: ['can_request_pull_spv', 'can_spv_ready_ship', 'can_fleet_plan'],
  },
  ppic: {
    id: 'ppic',
    label: 'PPIC',
    shortLabel: 'PPIC',
    summary: 'Bagi alokasi harian per DC (carry-over otomatis) dan pantau stok di Peta 2D & 3D.',
    defaultMenus: ['PPIC', 'EYE', '3D'],
    defaultPermissions: ['can_ppic_allocate'],
  },
};

export const ROLE_LIST: RolePreset[] = [
  ROLE_PRESETS.admin,
  ROLE_PRESETS.operator,
  ROLE_PRESETS.spv_qa_prod,
  ROLE_PRESETS.ppic,
];

const VALID_TAB_SET = new Set<string>(ALL_MENU_OPTIONS.map((m) => m.id));
const VALID_PERM_SET = new Set<string>(ALL_PERMISSION_OPTIONS.map((p) => p.id));

export function normalizeAppRole(raw?: string | null): AppRole {
  const r = String(raw || 'operator').trim().toLowerCase();
  if (r === 'admin') return 'admin';
  if (r === 'ppic') return 'ppic';
  if (r === 'spv_qa_prod' || r === 'spv' || r === 'qa' || r === 'prod' || r === 'viewer') {
    return 'spv_qa_prod';
  }
  return 'operator';
}

export function getRoleDisplayLabel(role: AppRole): string {
  return ROLE_PRESETS[role]?.shortLabel || 'Operator';
}

export function getMenuLabel(id: ActiveViewId): string {
  if (id === 'HOME') return 'Beranda';
  return MENU_BY_ID[id]?.label || id;
}

export function getMenuShortLabel(id: ActiveViewId): string {
  if (id === 'HOME') return 'Beranda';
  return MENU_BY_ID[id]?.shortLabel || id;
}

export function resolveUserMenus(
  role: AppRole,
  customMenus?: string[] | null
): TabId[] {
  const source =
    Array.isArray(customMenus) && customMenus.length > 0
      ? customMenus
      : ROLE_PRESETS[role].defaultMenus;

  const picked = new Set<TabId>();
  source.forEach((raw) => {
    const up = String(raw || '').trim().toUpperCase();
    if (VALID_TAB_SET.has(up)) {
      picked.add(up as TabId);
    }
  });

  if (role === 'admin') {
    picked.add('ADMIN');
    picked.add('KEEP_MOBIL');
  }

  // Backward compatibility: akun yang sudah punya ORDER_MOBIL otomatis dapat KEEP_MOBIL setelah pemisahan menu
  if (picked.has('ORDER_MOBIL')) {
    picked.add('KEEP_MOBIL');
  }

  if (picked.size === 0) {
    picked.add('EYE');
  }

  return ALL_MENU_OPTIONS.map((m) => m.id).filter((id) => picked.has(id));
}

export function resolveUserPermissions(
  role: AppRole,
  customPerms?: string[] | null,
  forceRoleDefaults = false
): Set<PermissionId> {
  if (!forceRoleDefaults && Array.isArray(customPerms)) {
    const out = new Set<PermissionId>();
    customPerms.forEach((raw) => {
      const k = String(raw || '').trim().toLowerCase();
      if (VALID_PERM_SET.has(k)) {
        out.add(k as PermissionId);
      }
    });
    if (role === 'admin') {
      ROLE_PRESETS.admin.defaultPermissions.forEach((p) => out.add(p));
    }
    return out;
  }

  return new Set<PermissionId>(ROLE_PRESETS[role].defaultPermissions);
}
