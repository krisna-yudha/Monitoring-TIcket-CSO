import { useCallback, useEffect, useId, useMemo, useState, type SubmitEvent } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  User,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiClient, ApiClientError } from '../services/api/apiClient';
import type { AuthUser, UserRole } from '../types/spreadsheet';

const DEFAULT_AGENT_SUB_ROLE = 'Agent Customer Experience';
const DEFAULT_TEAM_LEADER_SUB_ROLE = 'Team Leader Customer Experience';

const ROLE_ACCESS_HINTS: Record<UserRole, string> = {
  cso: 'Masuk ke tampilan pencarian tiket CSO.',
  agent: 'Masuk ke workspace & dashboard Agent Customer Experience.',
  team_leader: 'Memantau dashboard, aktivasi akun Off-Duty, upload, distribusi & hasil CX.',
  admin: 'Akses penuh dashboard, monitoring CX, dan pengaturan.',
};

function getRoleBadgeClass(role: UserRole): string {
  if (role === 'admin') return 'bg-primary/10 text-blue-700';
  if (role === 'team_leader') return 'bg-indigo-100 text-indigo-800';
  if (role === 'agent') return 'bg-emerald-100 text-emerald-800';
  return 'bg-amber-100 text-amber-800';
}

function formatRoleBadgeLabel(role: UserRole): string {
  return role === 'team_leader' ? 'Team Leader CX' : role;
}

type ModalMode = { kind: 'create' } | { kind: 'edit'; user: AuthUser } | null;

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const { showToast } = useToast();

  const nameId = useId();
  const usernameId = useId();
  const passwordId = useId();
  const roleId = useId();
  const subRoleId = useId();
  const subRoleSuggestionsId = useId();

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  // Unified Create / Edit Modal State
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [formName, setFormName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formRole, setFormRole] = useState<UserRole>('cso');
  const [formSubRole, setFormSubRole] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AuthUser | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.listUsers();
      setUsers(res.users);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal memuat daftar pengguna.';
      showToast({ title: 'Error', description: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    if (!modalMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalMode(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalMode]);

  const openCreateModal = () => {
    setFormName('');
    setFormUsername('');
    setFormPassword('');
    setShowPassword(false);
    setFormRole('cso');
    setFormSubRole('');
    setModalMode({ kind: 'create' });
  };

  const openEditModal = (target: AuthUser) => {
    setFormName(target.name);
    setFormUsername(target.username);
    setFormPassword('');
    setShowPassword(false);
    setFormRole(target.role);
    setFormSubRole(
      target.subRole ??
        (target.role === 'agent'
          ? DEFAULT_AGENT_SUB_ROLE
          : target.role === 'team_leader'
            ? DEFAULT_TEAM_LEADER_SUB_ROLE
            : ''),
    );
    setModalMode({ kind: 'edit', user: target });
  };

  const handleModalRoleChange = (nextRole: UserRole) => {
    setFormRole(nextRole);
    if (nextRole === 'agent') {
      setFormSubRole((prev) =>
        !prev.trim() || prev.trim() === DEFAULT_TEAM_LEADER_SUB_ROLE
          ? DEFAULT_AGENT_SUB_ROLE
          : prev,
      );
    } else if (nextRole === 'team_leader') {
      setFormSubRole((prev) =>
        !prev.trim() || prev.trim() === DEFAULT_AGENT_SUB_ROLE
          ? DEFAULT_TEAM_LEADER_SUB_ROLE
          : prev,
      );
    } else {
      setFormSubRole('');
    }
  };

  const handleModalSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!modalMode) return;

    setSubmitting(true);
    try {
      const normalizedSubRole =
        formRole === 'agent'
          ? formSubRole.trim() || DEFAULT_AGENT_SUB_ROLE
          : formRole === 'team_leader'
            ? formSubRole.trim() || DEFAULT_TEAM_LEADER_SUB_ROLE
            : formSubRole.trim() || null;

      if (modalMode.kind === 'create') {
        const res = await apiClient.createUser({
          name: formName,
          username: formUsername,
          password: formPassword,
          role: formRole,
          subRole: normalizedSubRole,
        });
        setUsers((prev) => [...prev, res.user]);
        showToast({
          title: 'Akun berhasil ditambahkan',
          description: res.user.subRole
            ? `${res.user.name} (${res.user.role.toUpperCase()} • ${res.user.subRole})`
            : `${res.user.name} (${res.user.role.toUpperCase()})`,
          tone: 'success',
        });
      } else {
        const res = await apiClient.updateUser(modalMode.user.id, {
          name: formName,
          role: formRole,
          subRole: normalizedSubRole,
          ...(formPassword.trim() ? { password: formPassword } : {}),
        });
        setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
        showToast({
          title: 'Akun diperbarui',
          description: `${res.user.name} (@${res.user.username})`,
          tone: 'success',
        });
      }
      setModalMode(null);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal menyimpan data akun.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (target: AuthUser) => {
    try {
      const res = await apiClient.updateUser(target.id, { isActive: !target.isActive });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
      showToast({
        title: res.user.isActive ? 'Akun diaktifkan' : 'Akun dinonaktifkan',
        description: res.user.username,
        tone: 'info',
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal memperbarui status akun.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    }
  };

  const handleToggleAgentDuty = async (target: AuthUser) => {
    try {
      const res = await apiClient.cxSetAgentDuty(target.id, !target.isOnDuty);
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
      showToast({
        title: res.user.isOnDuty ? 'Agent di-set Ready Akun' : 'Agent di-set Belum Ready',
        description: res.user.name,
        tone: 'info',
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal memperbarui status Duty.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await apiClient.deleteUser(deleteTarget.id);
      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      showToast({ title: 'Akun dihapus', description: deleteTarget.username, tone: 'info' });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal menghapus akun.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setDeleteTarget(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.subRole ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, roleFilter, searchQuery]);

  const roleCounts = useMemo(
    () => ({
      all: users.length,
      admin: users.filter((u) => u.role === 'admin').length,
      cso: users.filter((u) => u.role === 'cso').length,
      team_leader: users.filter((u) => u.role === 'team_leader').length,
      agent: users.filter((u) => u.role === 'agent').length,
    }),
    [users],
  );

  const renderActionButtons = (u: AuthUser) => {
    const isSelf = u.id === currentUser?.id;
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={() => openEditModal(u)}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary hover:bg-slate-50"
        >
          <Pencil className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>Edit</span>
        </button>

        {u.role === 'agent' && u.isActive ? (
          <button
            type="button"
            onClick={() => void handleToggleAgentDuty(u)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary hover:bg-slate-50"
          >
            <Power
              className={`h-3.5 w-3.5 ${u.isOnDuty ? 'text-success' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span>{u.isOnDuty ? 'Set Belum Ready' : 'Set Ready Akun'}</span>
          </button>
        ) : null}

        {!isSelf ? (
          <>
            <button
              type="button"
              onClick={() => void handleToggleActive(u)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary hover:bg-slate-50"
            >
              {u.isActive ? (
                <>
                  <UserX className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                  <span>Nonaktifkan</span>
                </>
              ) : (
                <>
                  <UserCheck className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  <span>Aktifkan</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDeleteTarget(u)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-medium text-danger hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hapus</span>
            </button>
          </>
        ) : (
          <span className="px-1.5 text-[11px] font-medium text-text-secondary">Akun aktif Anda</span>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Primary Users Directory Card */}
      <section
        aria-label="Daftar pengguna terdaftar"
        className="overflow-hidden rounded-xl border border-border bg-white shadow-xs"
      >
        {/* Header Bar */}
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4.5 w-4.5 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-bold text-text-primary sm:text-base">
                Daftar Akun ({filteredUsers.length}
                {filteredUsers.length !== users.length ? ` / ${users.length}` : ''})
              </h2>
            </div>

            <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-slate-50 p-0.5">
              {(
                [
                  { id: 'all', label: `Semua (${roleCounts.all})` },
                  { id: 'admin', label: `Admin (${roleCounts.admin})` },
                  { id: 'cso', label: `CSO (${roleCounts.cso})` },
                  { id: 'team_leader', label: `Team Leader CX (${roleCounts.team_leader})` },
                  { id: 'agent', label: `Agent (${roleCounts.agent})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoleFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    roleFilter === tab.id
                      ? 'bg-white text-text-primary shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Cari akun pengguna"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama / username..."
                className="h-9 w-full rounded-lg border border-border bg-white pr-3 pl-8 text-xs focus:border-primary focus:outline-hidden"
              />
            </div>

            <button
              type="button"
              onClick={() => void loadUsers()}
              disabled={loading}
              aria-label="Refresh daftar akun"
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-white px-3 text-xs font-medium text-text-primary hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah Akun</span>
            </button>
          </div>
        </div>

        {/* Users List Body */}
        {filteredUsers.length === 0 ? (
          <p className="px-5 py-10 text-center text-xs text-text-secondary">
            Tidak ada akun yang cocok dengan filter saat ini.
          </p>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-border md:hidden">
              {filteredUsers.map((u) => (
                <div key={u.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-text-primary">{u.name}</p>
                      <p className="font-mono text-xs text-text-secondary">@{u.username}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${getRoleBadgeClass(
                          u.role,
                        )}`}
                      >
                        {formatRoleBadgeLabel(u.role)}
                      </span>
                      {u.role === 'agent' ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            u.isOnDuty
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {u.isOnDuty ? 'Ready Akun' : 'Belum Ready'}
                        </span>
                      ) : null}
                      {!u.isActive ? (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-danger">
                          Nonaktif
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {u.subRole ? (
                    <p className="text-xs text-text-secondary">{u.subRole}</p>
                  ) : null}
                  {renderActionButtons(u)}
                </div>
              ))}
            </div>

            {/* Desktop Clean Aligned Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="px-5 py-2.5">Pengguna</th>
                    <th className="px-3 py-2.5">Role &amp; Keterangan</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-5 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="text-sm font-semibold text-text-primary">{u.name}</p>
                        <p className="font-mono text-[11px] text-text-secondary">@{u.username}</p>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${getRoleBadgeClass(
                              u.role,
                            )}`}
                          >
                            {formatRoleBadgeLabel(u.role)}
                          </span>
                          {u.subRole ? (
                            <span className="rounded-full border border-border bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-text-secondary">
                              {u.subRole}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              u.isActive
                                ? 'bg-emerald-50 text-success'
                                : 'bg-red-100 text-danger'
                            }`}
                          >
                            {u.isActive ? 'Aktif' : 'Nonaktif'}
                          </span>
                          {u.role === 'agent' ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                u.isOnDuty
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {u.isOnDuty ? 'Ready Akun' : 'Belum Ready'}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right">{renderActionButtons(u)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Unified Create / Edit User Modal */}
      {modalMode ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          role="presentation"
          onClick={() => setModalMode(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-modal-title"
            className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div>
                <h3 id="user-modal-title" className="text-sm font-bold text-text-primary">
                  {modalMode.kind === 'create' ? 'Tambah Akun Pengguna' : 'Edit Akun Pengguna'}
                </h3>
                {modalMode.kind === 'edit' ? (
                  <p className="font-mono text-xs text-text-secondary">
                    @{modalMode.user.username}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                aria-label="Tutup dialog"
                className="rounded-lg p-1 text-text-secondary hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleModalSubmit} className="space-y-3.5 p-5">
              <div>
                <label htmlFor={roleId} className="mb-1 block text-xs font-medium text-slate-600">
                  Role
                </label>
                <select
                  id={roleId}
                  disabled={modalMode.kind === 'edit' && modalMode.user.id === currentUser?.id}
                  value={formRole}
                  onChange={(e) => handleModalRoleChange(e.target.value as UserRole)}
                  className="min-h-10 w-full rounded-lg border border-border bg-white px-3 text-sm font-medium text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20 disabled:bg-slate-100"
                >
                  <option value="cso">CSO (Pencarian Tiket)</option>
                  <option value="agent">Agent (Dashboard Khusus)</option>
                  <option value="team_leader">Team Leader CX (Monitoring &amp; Distribusi)</option>
                  <option value="admin">Admin (Penuh)</option>
                </select>
                <p className="mt-1 text-[11px] text-text-secondary">
                  {ROLE_ACCESS_HINTS[formRole]}
                </p>
              </div>

              {formRole === 'agent' || formRole === 'team_leader' ? (
                <div>
                  <label htmlFor={subRoleId} className="mb-1 block text-xs font-medium text-slate-600">
                    Sub Role / Keterangan *
                  </label>
                  <input
                    id={subRoleId}
                    type="text"
                    required
                    maxLength={120}
                    list={subRoleSuggestionsId}
                    value={formSubRole}
                    onChange={(e) => setFormSubRole(e.target.value)}
                    placeholder={
                      formRole === 'team_leader'
                        ? DEFAULT_TEAM_LEADER_SUB_ROLE
                        : DEFAULT_AGENT_SUB_ROLE
                    }
                    className="min-h-10 w-full rounded-lg border border-border bg-white px-3 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                  />
                  <datalist id={subRoleSuggestionsId}>
                    <option value={DEFAULT_AGENT_SUB_ROLE} />
                    <option value={DEFAULT_TEAM_LEADER_SUB_ROLE} />
                  </datalist>
                </div>
              ) : null}

              <div>
                <label htmlFor={nameId} className="mb-1 block text-xs font-medium text-slate-600">
                  Nama Lengkap *
                </label>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-secondary"
                    aria-hidden="true"
                  />
                  <input
                    id={nameId}
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={
                      formRole === 'team_leader'
                        ? 'Contoh: Andi TL CX'
                        : formRole === 'agent'
                          ? 'Contoh: Sari CX'
                          : 'Contoh: Rijal CSO'
                    }
                    className="min-h-10 w-full rounded-lg border border-border bg-white py-2 pr-3 pl-9 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              {modalMode.kind === 'create' ? (
                <div>
                  <label
                    htmlFor={usernameId}
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Username *
                  </label>
                  <input
                    id={usernameId}
                    type="text"
                    required
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    placeholder={
                      formRole === 'team_leader'
                        ? 'contoh: tl_cx'
                        : formRole === 'agent'
                          ? 'contoh: agent_cx'
                          : 'contoh: cso_jakarta'
                    }
                    className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              ) : null}

              <div>
                <label
                  htmlFor={passwordId}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  {modalMode.kind === 'create'
                    ? 'Password (min. 4) *'
                    : 'Password Baru (Opsional, min. 4)'}
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-secondary"
                    aria-hidden="true"
                  />
                  <input
                    id={passwordId}
                    type={showPassword ? 'text' : 'password'}
                    required={modalMode.kind === 'create'}
                    minLength={4}
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    placeholder={
                      modalMode.kind === 'create'
                        ? 'Minimal 4 karakter'
                        : 'Kosongkan jika tidak diubah'
                    }
                    className="min-h-10 w-full rounded-lg border border-border bg-white py-2 pr-9 pl-9 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-text-secondary hover:bg-slate-100 hover:text-text-primary"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-3.5">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="inline-flex min-h-9.5 items-center rounded-lg border border-border bg-white px-4 text-xs font-medium text-text-primary hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {submitting
                    ? 'Menyimpan…'
                    : modalMode.kind === 'create'
                      ? 'Simpan Akun'
                      : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus akun pengguna?"
        description={
          deleteTarget
            ? `Akun "${deleteTarget.name}" (@${deleteTarget.username}) akan dihapus permanen dan tidak bisa login lagi.`
            : ''
        }
        confirmLabel="Ya, Hapus Akun"
        tone="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteConfirm()}
      />
    </div>
  );
}
