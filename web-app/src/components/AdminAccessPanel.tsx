'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import {
  ALL_MENU_OPTIONS,
  ALL_PERMISSION_OPTIONS,
  ROLE_LIST,
  ROLE_PRESETS,
  getRoleDisplayLabel,
  normalizeAppRole,
  resolveUserMenus,
  resolveUserPermissions,
  type AppRole,
  type PermissionId,
  type TabId,
} from '@/lib/rbac';
import { APP_THEMES, type AppThemeId } from '@/lib/themes';
import { ThemeIcon } from './SeasonalThemeOverlay';

interface ManagedUserRow {
  id: string;
  email: string;
  employee_id: string | null;
  full_name: string | null;
  role: string;
  is_active: boolean;
  allowed_menus: string[] | null;
  allowed_permissions: string[] | null;
  notes: string | null;
  created_at: string | null;
  updated_at: string | null;
  last_sign_in_at: string | null;
}

interface AdminAccessPanelProps {
  currentUserId: string;
  activeTheme?: AppThemeId;
  onChangeTheme?: (theme: AppThemeId) => void;
  onSelfProfileUpdated?: () => void;
  onShowToast?: (title: string, message: string, type?: 'ok' | 'error' | 'info') => void;
}

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = 'Hj';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

async function invokeAdminUsersEdge(payload: Record<string, unknown>) {
  const { data: sessData } = await supabase.auth.getSession();
  const accessToken = sessData?.session?.access_token;
  if (!accessToken) {
    throw new Error('Sesi login tidak aktif. Silakan login ulang.');
  }
  const { data, error } = await supabase.functions.invoke('admin-users', {
    body: payload,
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (error) {
    let msg = error.message || 'Gagal menghubungi server admin.';
    try {
      const ctx = (error as any)?.context;
      if (ctx && typeof ctx.json === 'function') {
        const body = await ctx.json();
        if (body?.error) msg = body.error;
      }
    } catch {
      // fallback ke error.message
    }
    throw new Error(msg);
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  return data;
}

function getRoleBadgeStyle(role: AppRole): string {
  if (role === 'admin') return 'bg-[#101828] text-white';
  if (role === 'spv_qa_prod') return 'bg-[#F3E8FF] text-[#6B21A8] border border-[#E9D5FF]';
  if (role === 'ppic') return 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]';
  return 'bg-[#ECFDF3] text-[#166534] border border-[#A6F4C5]';
}

export default function AdminAccessPanel({
  currentUserId,
  activeTheme = 'default',
  onChangeTheme,
  onSelfProfileUpdated,
  onShowToast,
}: AdminAccessPanelProps) {
  const [users, setUsers] = useState<ManagedUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  // Modal Buat Akun Baru (Khusus Admin)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(true);
  const [newFullName, setNewFullName] = useState('');
  const [newEmpId, setNewEmpId] = useState('');
  const [newRole, setNewRole] = useState<AppRole>('operator');
  const [newNotes, setNewNotes] = useState('');

  // Modal Ubah Password Akun Terpilih (Khusus Admin)
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(true);

  // Form state untuk akun yang sedang diedit
  const [draftFullName, setDraftFullName] = useState('');
  const [draftEmployeeId, setDraftEmployeeId] = useState('');
  const [draftRole, setDraftRole] = useState<AppRole>('operator');
  const [draftActive, setDraftActive] = useState(true);
  const [draftMenus, setDraftMenus] = useState<TabId[]>([]);
  const [draftPerms, setDraftPerms] = useState<PermissionId[]>([]);
  const [draftNotes, setDraftNotes] = useState('');

  const hydrateDraft = useCallback((u: ManagedUserRow) => {
    const normRole = normalizeAppRole(u.role);
    setDraftFullName(u.full_name || u.email?.split('@')[0] || '');
    setDraftEmployeeId(u.employee_id || u.email?.split('@')[0] || '');
    setDraftRole(normRole);
    setDraftActive(u.is_active !== false);
    setDraftMenus(resolveUserMenus(normRole, u.allowed_menus));
    setDraftPerms(Array.from(resolveUserPermissions(normRole, u.allowed_permissions)));
    setDraftNotes(u.notes || '');
  }, []);

  const fetchUsers = useCallback(
    async (preserveSelection = true, forceSelectId?: string | null) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const { data, error } = await supabase.rpc('rpc_admin_list_users');
        if (error) throw error;
        const rows = (Array.isArray(data) ? data : []) as ManagedUserRow[];
        setUsers(rows);

        if (rows.length > 0) {
          const desiredId = forceSelectId || (preserveSelection ? selectedUserId : null);
          const target = (desiredId ? rows.find((r) => r.id === desiredId) : null) || rows[0];
          setSelectedUserId(target.id);
          hydrateDraft(target);
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Gagal memuat daftar akun pengguna.');
      } finally {
        setLoading(false);
      }
    },
    [selectedUserId, hydrateDraft]
  );

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanEmail) return;
    if (newPassword.length < 6) {
      onShowToast?.('Password Terlalu Pendek', 'Password minimal 6 karakter.', 'error');
      return;
    }

    setCreatingUser(true);
    try {
      const preset = ROLE_PRESETS[newRole];
      const res = await invokeAdminUsersEdge({
        action: 'create_user',
        email: cleanEmail,
        password: newPassword,
        full_name: newFullName.trim() || cleanEmail.split('@')[0],
        employee_id: newEmpId.trim() || cleanEmail.split('@')[0],
        role: newRole,
        allowed_menus: [...preset.defaultMenus],
        allowed_permissions: [...preset.defaultPermissions],
        notes: newNotes.trim() || null,
      });

      onShowToast?.(
        'Akun Baru Dibuat',
        `${cleanEmail} (${getRoleDisplayLabel(newRole)}) siap digunakan login.`,
        'ok'
      );
      setShowCreateModal(false);
      setNewEmail('');
      setNewPassword('');
      setNewFullName('');
      setNewEmpId('');
      setNewRole('operator');
      setNewNotes('');
      await fetchUsers(false, res?.user_id || null);
    } catch (err: any) {
      onShowToast?.('Gagal Buat Akun', err?.message || 'Cek koneksi.', 'error');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    if (resetPasswordVal.length < 6) {
      onShowToast?.('Password Terlalu Pendek', 'Password baru minimal 6 karakter.', 'error');
      return;
    }
    if (resetPasswordVal !== resetPasswordConfirm) {
      onShowToast?.('Password Tidak Cocok', 'Konfirmasi password harus sama.', 'error');
      return;
    }

    setChangingPassword(true);
    try {
      await invokeAdminUsersEdge({
        action: 'change_password',
        target_user_id: selectedUser.id,
        new_password: resetPasswordVal,
      });
      onShowToast?.(
        'Password Diperbarui',
        `Password untuk ${selectedUser.email} berhasil diubah.`,
        'ok'
      );
      setShowPasswordModal(false);
      setResetPasswordVal('');
      setResetPasswordConfirm('');
    } catch (err: any) {
      onShowToast?.('Gagal Ubah Password', err?.message || 'Cek koneksi.', 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  useEffect(() => {
    fetchUsers(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        String(u.email || '').toLowerCase().includes(q) ||
        String(u.full_name || '').toLowerCase().includes(q) ||
        String(u.employee_id || '').toLowerCase().includes(q) ||
        String(u.role || '').toLowerCase().includes(q)
    );
  }, [users, searchQuery]);

  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) || null,
    [users, selectedUserId]
  );

  const isEditingSelf = selectedUser?.id === currentUserId;

  const handleSelectUser = (u: ManagedUserRow) => {
    setSelectedUserId(u.id);
    hydrateDraft(u);
  };

  const handlePickRole = (newRole: AppRole) => {
    if (isEditingSelf && newRole !== 'admin') {
      onShowToast?.(
        'Proteksi Admin',
        'Akun Admin yang sedang login tidak dapat menurunkan rolenya sendiri.',
        'info'
      );
      return;
    }
    setDraftRole(newRole);
    setDraftMenus([...ROLE_PRESETS[newRole].defaultMenus]);
    setDraftPerms([...ROLE_PRESETS[newRole].defaultPermissions]);
  };

  const handleToggleMenu = (menuId: TabId) => {
    if (isEditingSelf && menuId === 'ADMIN') {
      onShowToast?.(
        'Proteksi Admin',
        'Menu ADMIN tidak dapat dimatikan pada akun Anda sendiri.',
        'info'
      );
      return;
    }
    setDraftMenus((prev) => {
      const exists = prev.includes(menuId);
      const next = exists ? prev.filter((m) => m !== menuId) : [...prev, menuId];
      return ALL_MENU_OPTIONS.map((m) => m.id).filter((id) => next.includes(id));
    });
  };

  const handleTogglePermission = (permId: PermissionId) => {
    setDraftPerms((prev) =>
      prev.includes(permId) ? prev.filter((p) => p !== permId) : [...prev, permId]
    );
  };

  const handleResetToRolePreset = () => {
    setDraftMenus([...ROLE_PRESETS[draftRole].defaultMenus]);
    setDraftPerms([...ROLE_PRESETS[draftRole].defaultPermissions]);
  };

  const handleSelectAllMenus = () => {
    setDraftMenus(ALL_MENU_OPTIONS.map((m) => m.id));
  };

  const handleSaveAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    if (draftMenus.length === 0) {
      onShowToast?.(
        'Menu Kosong',
        'Minimal pilih 1 menu agar akun tetap bisa membuka aplikasi.',
        'error'
      );
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.rpc('rpc_admin_save_user_access', {
        p_target_user_id: selectedUser.id,
        p_full_name: draftFullName.trim() || selectedUser.email.split('@')[0],
        p_employee_id: draftEmployeeId.trim() || selectedUser.email.split('@')[0],
        p_role: draftRole,
        p_is_active: isEditingSelf ? true : draftActive,
        p_allowed_menus: draftMenus,
        p_allowed_permissions: draftPerms,
        p_notes: draftNotes.trim() || null,
      });

      if (error) throw error;

      onShowToast?.(
        'Hak Akses Disimpan',
        `Pengaturan role & fungsi untuk ${selectedUser.email} berhasil diperbarui.`,
        'ok'
      );

      await fetchUsers(true);
      if (isEditingSelf) {
        onSelfProfileUpdated?.();
      }
    } catch (err: any) {
      onShowToast?.(
        'Gagal Menyimpan',
        err?.message || 'Terjadi kesalahan saat menyimpan hak akses akun.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const summaryCounts = useMemo(() => {
    const active = users.filter((u) => u.is_active !== false).length;
    const admins = users.filter((u) => normalizeAppRole(u.role) === 'admin').length;
    return { total: users.length, active, admins };
  }, [users]);

  return (
    <main className="h-full w-full overflow-y-auto bg-[#F7F8FA] p-3 sm:p-5">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E7EC] bg-white px-4 py-3.5 shadow-xs">
          <div>
            <h1 className="m-0 text-base font-bold text-[#101828] sm:text-lg">
              Kelola Akun &amp; Akses
            </h1>
            <p className="mt-0.5 text-xs text-[#667085]">
              Atur akun pengguna, role, menu yang tampil, dan tema aplikasi untuk semua perangkat.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] px-2.5 py-1.5 text-xs font-semibold text-[#344054]">
              Akun: <b className="text-[#101828]">{summaryCounts.total}</b> ({summaryCounts.active} aktif)
            </span>
            <button
              type="button"
              onClick={() => {
                setNewEmail('');
                setNewPassword('');
                setNewFullName('');
                setNewEmpId('');
                setNewRole('operator');
                setNewNotes('');
                setShowNewPassword(true);
                setShowCreateModal(true);
              }}
              className="min-h-[38px] cursor-pointer rounded-xl bg-[#15803D] px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#166534]"
            >
              + Akun Baru
            </button>
            <button
              type="button"
              onClick={() => fetchUsers(true)}
              disabled={loading}
              className="min-h-[38px] cursor-pointer rounded-xl border border-[#D0D5DD] bg-white px-3.5 text-xs font-semibold text-[#344054] transition hover:bg-[#F9FAFB] disabled:opacity-50"
            >
              {loading ? '...' : 'Muat Ulang'}
            </button>
          </div>
        </div>

        {/* Pemilih 10 Tema Global (Khusus Admin - Realtime Semua Perangkat) */}
        {onChangeTheme && (
          <section className="rounded-2xl border border-[#E4E7EC] bg-white px-4 py-3.5 shadow-xs">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 className="m-0 text-xs font-bold text-[#101828]">
                Tema Aplikasi Global ({APP_THEMES.length})
              </h2>
              <span className="rounded-full bg-[#ECFDF3] px-2.5 py-0.5 text-[11px] font-semibold text-[#166534]">
                Aktif: {APP_THEMES.find((t) => t.id === activeTheme)?.label || 'Standar'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
              {APP_THEMES.map((t) => {
                const isSelected = activeTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onChangeTheme(t.id)}
                    className={`flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs font-semibold transition ${
                      isSelected
                        ? 'border-[#15803D] bg-[#ECFDF3] text-[#166534] ring-1 ring-[#A6F4C5]'
                        : 'border-[#E4E7EC] bg-[#F9FAFB] text-[#344054] hover:border-[#D0D5DD] hover:bg-white'
                    }`}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
                      style={{ backgroundColor: t.swatchPrimary, color: '#FFFFFF' }}
                    >
                      <ThemeIcon theme={t.id} className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{t.label}</span>
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/15"
                      style={{ backgroundColor: t.swatchAccent }}
                    />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-bold text-red-700"
          >
            {errorMsg}
          </div>
        )}

        {/* Main 2-Column Layout: Account List + Access Configurator */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Kolom Kiri: Daftar Akun */}
          <section className="flex flex-col rounded-2xl border border-[#E4E7EC] bg-white p-4 shadow-xs lg:col-span-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="m-0 text-sm font-bold text-[#101828]">
                Daftar Akun ({filteredUsers.length})
              </h2>
            </div>

            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari email, nama, atau role..."
              aria-label="Cari akun pengguna"
              className="mb-3 min-h-[40px] w-full rounded-xl border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#101828] focus:border-[#15803D] focus:outline-none"
            />

            <div className="flex flex-col gap-2">
              {loading && users.length === 0 ? (
                <div className="py-8 text-center text-xs font-medium text-[#667085]">
                  Mengambil daftar akun dari database...
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-8 text-center text-xs font-medium text-[#667085]">
                  Tidak ada akun yang cocok.
                </div>
              ) : (
                filteredUsers.map((u) => {
                  const normRole = normalizeAppRole(u.role);
                  const active = u.id === selectedUserId;
                  const resolvedMenus = resolveUserMenus(normRole, u.allowed_menus);
                  const resolvedPerms = resolveUserPermissions(
                    normRole,
                    u.allowed_permissions
                  );
                  const isSelf = u.id === currentUserId;

                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => handleSelectUser(u)}
                      className={`w-full cursor-pointer rounded-xl border p-3 text-left transition ${
                        active
                          ? 'border-[#15803D] bg-[#ECFDF3] ring-1 ring-[#A6F4C5]'
                          : 'border-[#E4E7EC] bg-white hover:border-[#D0D5DD] hover:bg-[#F9FAFB]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-[#101828]">
                              {u.full_name || u.employee_id || u.email.split('@')[0]}
                            </span>
                            {isSelf && (
                              <span className="rounded bg-[#15803D] px-1.5 py-0.5 text-[9.5px] font-semibold text-white">
                                Anda
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-[#667085]">
                            {u.email}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${getRoleBadgeStyle(
                            normRole
                          )}`}
                        >
                          {getRoleDisplayLabel(normRole)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px] font-medium text-[#667085]">
                        <span>
                          {resolvedMenus.length} menu · {resolvedPerms.size} fungsi
                        </span>
                        <span
                          className={
                            u.is_active !== false ? 'font-semibold text-[#15803D]' : 'font-semibold text-[#B42318]'
                          }
                        >
                          {u.is_active !== false ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Kolom Kanan: Panel Pengaturan Role, Menu & Fungsi */}
          <section className="rounded-2xl border border-[#E4E7EC] bg-white p-4 shadow-xs sm:p-5 lg:col-span-8">
            {!selectedUser ? (
              <div className="flex h-64 items-center justify-center text-xs font-bold text-[#6B7280]">
                Pilih salah satu akun di sebelah kiri untuk mengatur role dan fungsinya.
              </div>
            ) : (
              <form onSubmit={handleSaveAccess} className="space-y-5">
                {/* Identitas & Status Akun */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] pb-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="m-0 text-base font-black text-[#333333] sm:text-lg">
                        {selectedUser.email}
                      </h2>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-black uppercase ${getRoleBadgeStyle(
                          draftRole
                        )}`}
                      >
                        {getRoleDisplayLabel(draftRole)}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[10.5px] text-[#6B7280]">
                      UID: {selectedUser.id}
                      {selectedUser.last_sign_in_at
                        ? ` · Login terakhir: ${new Date(
                            selectedUser.last_sign_in_at
                          ).toLocaleString('id-ID')}`
                        : ' · Belum pernah login'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setResetPasswordVal('');
                        setResetPasswordConfirm('');
                        setShowResetPassword(true);
                        setShowPasswordModal(true);
                      }}
                      className="min-h-[38px] cursor-pointer rounded-xl border border-[#333333] bg-white px-3 text-xs font-black text-[#333333] uppercase transition hover:bg-[#F3F4F6]"
                    >
                      Ubah Password
                    </button>
                    <button
                      type="button"
                      disabled={isEditingSelf}
                      aria-pressed={draftActive}
                      onClick={() => setDraftActive((v) => !v)}
                      className={`min-h-[38px] cursor-pointer rounded-xl border px-3.5 text-xs font-black uppercase transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        draftActive
                          ? 'border-[#87BD40] bg-[#EDF5E3] text-[#223F0B]'
                          : 'border-red-300 bg-red-50 text-red-700'
                      }`}
                    >
                      Status: {draftActive ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>
                </div>

                {/* Biodata Ringkas */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="admin-fullname"
                      className="mb-1 block text-[11px] font-black text-[#333333] uppercase"
                    >
                      Nama Tampilan
                    </label>
                    <input
                      id="admin-fullname"
                      type="text"
                      value={draftFullName}
                      onChange={(e) => setDraftFullName(e.target.value)}
                      className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="admin-empid"
                      className="mb-1 block text-[11px] font-black text-[#333333] uppercase"
                    >
                      ID Karyawan / Username
                    </label>
                    <input
                      id="admin-empid"
                      type="text"
                      value={draftEmployeeId}
                      onChange={(e) => setDraftEmployeeId(e.target.value)}
                      className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="admin-notes"
                      className="mb-1 block text-[11px] font-black text-[#333333] uppercase"
                    >
                      Catatan / Shift
                    </label>
                    <input
                      id="admin-notes"
                      type="text"
                      value={draftNotes}
                      onChange={(e) => setDraftNotes(e.target.value)}
                      placeholder="Contoh: Operator Shift 1"
                      className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                    />
                  </div>
                </div>

                {/* 1. Pilih Role */}
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="m-0 text-xs font-black tracking-wide text-[#333333] uppercase">
                      1. Role
                    </h3>
                    <button
                      type="button"
                      onClick={handleResetToRolePreset}
                      className="cursor-pointer rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1 text-[11px] font-bold text-[#333333] hover:bg-[#F3F4F6]"
                    >
                      Reset ke Preset Role
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {ROLE_LIST.map((roleOpt) => {
                      const active = draftRole === roleOpt.id;
                      const locked = isEditingSelf && roleOpt.id !== 'admin';
                      return (
                        <button
                          key={roleOpt.id}
                          type="button"
                          disabled={locked}
                          aria-pressed={active}
                          onClick={() => handlePickRole(roleOpt.id)}
                          className={`cursor-pointer rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                            active
                              ? 'border-[#333333] bg-[#333333] text-white'
                              : 'border-[#D1D5DB] bg-white text-[#333333] hover:border-[#333333]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black uppercase">
                              {roleOpt.label}
                            </span>
                            {active && (
                              <span className="rounded bg-[#87BD40] px-1.5 py-0.5 text-[9.5px] font-black text-[#111827] uppercase">
                                Dipilih
                              </span>
                            )}
                          </div>
                          <p
                            className={`mt-1 text-[11px] leading-snug ${
                              active ? 'text-gray-200' : 'text-[#525252]'
                            }`}
                          >
                            {roleOpt.summary}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Pilih Menu yang Boleh Dibuka */}
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="m-0 text-xs font-black tracking-wide text-[#333333] uppercase">
                      2. Akses Menu ({draftMenus.length}/{ALL_MENU_OPTIONS.length})
                    </h3>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleSelectAllMenus}
                        className="cursor-pointer rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1 text-[11px] font-bold text-[#333333] hover:bg-[#F3F4F6]"
                      >
                        Pilih Semua
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                    {ALL_MENU_OPTIONS.map((menuOpt) => {
                      const checked = draftMenus.includes(menuOpt.id);
                      const lockedSelfAdmin = isEditingSelf && menuOpt.id === 'ADMIN';
                      return (
                        <button
                          key={menuOpt.id}
                          type="button"
                          disabled={lockedSelfAdmin}
                          aria-pressed={checked}
                          onClick={() => handleToggleMenu(menuOpt.id)}
                          className={`flex min-h-[54px] cursor-pointer flex-col justify-between rounded-xl border p-2.5 text-left transition disabled:cursor-not-allowed ${
                            checked
                              ? 'border-[#15803D] bg-[#ECFDF3] text-[#166534]'
                              : 'border-[#E4E7EC] bg-[#F9FAFB] text-[#475467] hover:border-[#D0D5DD]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold">
                              {menuOpt.label}
                            </span>
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-bold ${
                                checked
                                  ? 'bg-[#15803D] text-white'
                                  : 'border border-[#D0D5DD] bg-white text-transparent'
                              }`}
                            >
                              v
                            </span>
                          </div>
                          <span className="mt-1 line-clamp-1 text-[10.5px] font-normal opacity-80">
                            {menuOpt.hint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Pilih Fungsi / Aksi Khusus */}
                <div>
                  <h3 className="mb-2 text-xs font-black tracking-wide text-[#333333] uppercase">
                    3. Izin Aksi ({draftPerms.length}/{ALL_PERMISSION_OPTIONS.length})
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {ALL_PERMISSION_OPTIONS.map((perm) => {
                      const checked = draftPerms.includes(perm.id);
                      return (
                        <button
                          key={perm.id}
                          type="button"
                          aria-pressed={checked}
                          onClick={() => handleTogglePermission(perm.id)}
                          className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                            checked
                              ? 'border-[#333333] bg-[#F8FAFC] text-[#333333]'
                              : 'border-[#E5E7EB] bg-white text-[#6B7280] hover:border-[#9CA3AF]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold">{perm.label}</div>
                            <div className="text-[10px] font-semibold uppercase opacity-70">
                              {perm.group}
                            </div>
                          </div>
                          <span
                            className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition ${
                              checked ? 'bg-[#87BD40] justify-end' : 'bg-[#D1D5DB] justify-start'
                            }`}
                          >
                            <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Footer Save Bar */}
                <div className="flex items-center justify-end border-t border-[#EAECF0] pt-4">
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[42px] cursor-pointer rounded-xl bg-[#15803D] px-6 text-xs font-semibold text-white shadow-xs transition hover:bg-[#166534] disabled:opacity-50"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan Akses'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>

      {/* MODAL BUAT AKUN BARU (ADMIN) */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreateUserSubmit}
            className="w-full max-w-md rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-2.5">
              <h2 className="m-0 text-sm font-black text-[#333333] uppercase">
                Buat Akun Baru
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-xs font-black text-[#525252] hover:bg-gray-100"
              >
                X
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="admin-new-email"
                  className="mb-1 block text-[11px] font-black text-[#333333] uppercase"
                >
                  Email Login
                </label>
                <input
                  id="admin-new-email"
                  type="email"
                  required
                  autoFocus
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="nama@hj.com"
                  className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label
                    htmlFor="admin-new-password"
                    className="text-[11px] font-black text-[#333333] uppercase"
                  >
                    Password (Min. 6 Karakter)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setNewPassword(generateTempPassword())}
                      className="cursor-pointer text-[10.5px] font-bold text-[#223F0B] hover:underline"
                    >
                      Acak
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      className="cursor-pointer text-[10.5px] font-bold text-[#525252] hover:underline"
                    >
                      {showNewPassword ? 'Sembunyi' : 'Lihat'}
                    </button>
                  </div>
                </div>
                <input
                  id="admin-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 font-mono text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="admin-new-name"
                    className="mb-1 block text-[11px] font-black text-[#333333] uppercase"
                  >
                    Nama Tampilan
                  </label>
                  <input
                    id="admin-new-name"
                    type="text"
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Budi"
                    className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-new-empid"
                    className="mb-1 block text-[11px] font-black text-[#333333] uppercase"
                  >
                    ID Karyawan
                  </label>
                  <input
                    id="admin-new-empid"
                    type="text"
                    value={newEmpId}
                    onChange={(e) => setNewEmpId(e.target.value)}
                    placeholder="OP-01"
                    className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="admin-new-role"
                    className="mb-1 block text-[11px] font-black text-[#333333] uppercase"
                  >
                    Role
                  </label>
                  <select
                    id="admin-new-role"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as AppRole)}
                    className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs font-bold text-[#333333]"
                  >
                    {ROLE_LIST.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="admin-new-notes"
                    className="mb-1 block text-[11px] font-black text-[#333333] uppercase"
                  >
                    Shift / Catatan
                  </label>
                  <input
                    id="admin-new-notes"
                    type="text"
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    placeholder="Shift 1"
                    className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-[40px] cursor-pointer rounded-xl border border-[#D1D5DB] bg-white text-xs font-bold text-[#333333] hover:bg-gray-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creatingUser}
                className="min-h-[40px] cursor-pointer rounded-xl bg-[#15803D] text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50"
              >
                {creatingUser ? 'Membuat...' : 'Buat Akun'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL UBAH PASSWORD AKUN LAIN (ADMIN) */}
      {showPasswordModal && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleChangePasswordSubmit}
            className="w-full max-w-sm rounded-2xl border border-[#D1D5DB] bg-[#FDFDFD] p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-2.5">
              <div className="min-w-0">
                <h2 className="m-0 text-sm font-black text-[#333333] uppercase">
                  Ubah Password
                </h2>
                <div className="truncate text-xs font-bold text-[#525252]">
                  {selectedUser.email}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswordModal(false)}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-xs font-black text-[#525252] hover:bg-gray-100"
              >
                X
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label
                    htmlFor="admin-reset-pw"
                    className="text-[11px] font-black text-[#333333] uppercase"
                  >
                    Password Baru
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const pw = generateTempPassword();
                        setResetPasswordVal(pw);
                        setResetPasswordConfirm(pw);
                      }}
                      className="cursor-pointer text-[10.5px] font-bold text-[#223F0B] hover:underline"
                    >
                      Acak
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((v) => !v)}
                      className="cursor-pointer text-[10.5px] font-bold text-[#525252] hover:underline"
                    >
                      {showResetPassword ? 'Sembunyi' : 'Lihat'}
                    </button>
                  </div>
                </div>
                <input
                  id="admin-reset-pw"
                  type={showResetPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoFocus
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 font-mono text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-reset-pw-confirm"
                  className="mb-1 block text-[11px] font-black text-[#333333] uppercase"
                >
                  Konfirmasi Password Baru
                </label>
                <input
                  id="admin-reset-pw-confirm"
                  type={showResetPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={resetPasswordConfirm}
                  onChange={(e) => setResetPasswordConfirm(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="min-h-[40px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 font-mono text-xs font-bold text-[#333333] focus:border-[#333333] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowPasswordModal(false)}
                className="min-h-[40px] cursor-pointer rounded-xl border border-[#D1D5DB] bg-white text-xs font-bold text-[#333333] hover:bg-gray-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={changingPassword}
                className="min-h-[40px] cursor-pointer rounded-xl bg-[#333333] text-xs font-black text-white uppercase hover:bg-black disabled:opacity-50"
              >
                {changingPassword ? 'Menyimpan...' : 'Simpan Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
