import { useCallback, useEffect, useId, useState, type SubmitEvent } from 'react';
import { Plus, RefreshCw, Shield, Trash2, UserCheck, UserX } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiClient, ApiClientError } from '../services/api/apiClient';
import type { AuthUser, UserRole } from '../types/spreadsheet';

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const { showToast } = useToast();

  const nameId = useId();
  const usernameId = useId();
  const passwordId = useId();
  const roleId = useId();

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('cso');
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

  const handleCreateSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiClient.createUser({ name, username, password, role });
      setUsers((prev) => [...prev, res.user]);
      setName('');
      setUsername('');
      setPassword('');
      setRole('cso');
      showToast({
        title: 'Pengguna berhasil dibuat',
        description: `${res.user.name} (${res.user.role.toUpperCase()})`,
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal membuat pengguna.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setCreating(false);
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

  return (
    <div className="space-y-6">
      {/* Create New User */}
      <section
        aria-label="Tambah akun baru"
        className="rounded-xl border border-border bg-white p-5 shadow-xs"
      >
        <h2 className="text-base font-semibold text-text-primary">Tambah Akun CSO / Admin</h2>
        <p className="mt-0.5 text-xs text-text-secondary">
          Buat akun untuk petugas CSO agar langsung masuk ke tampilan pencarian tiket yang ringkas.
        </p>

        <form onSubmit={handleCreateSubmit} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor={nameId} className="mb-1 block text-xs font-medium text-slate-600">
              Nama Lengkap *
            </label>
            <input
              id={nameId}
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Rijal CSO"
              className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden"
            />
          </div>

          <div>
            <label htmlFor={usernameId} className="mb-1 block text-xs font-medium text-slate-600">
              Username *
            </label>
            <input
              id={usernameId}
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="cso_jakarta"
              className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden"
            />
          </div>

          <div>
            <label htmlFor={passwordId} className="mb-1 block text-xs font-medium text-slate-600">
              Password (min. 4) *
            </label>
            <input
              id={passwordId}
              type="password"
              required
              minLength={4}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden"
            />
          </div>

          <div>
            <label htmlFor={roleId} className="mb-1 block text-xs font-medium text-slate-600">
              Role
            </label>
            <select
              id={roleId}
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden"
            >
              <option value="cso">CSO (Pencarian Tiket)</option>
              <option value="admin">Admin (Penuh)</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{creating ? 'Menyimpan…' : 'Tambah Akun'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Users List */}
      <section
        aria-label="Daftar pengguna terdaftar"
        className="rounded-xl border border-border bg-white shadow-xs"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-text-primary">
              Daftar Akun ({users.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        <div className="divide-y divide-border">
          {users.map((u) => {
            const isSelf = u.id === currentUser?.id;
            return (
              <div
                key={u.id}
                className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-text-primary">{u.name}</p>
                    <span className="font-mono text-xs text-text-secondary">@{u.username}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                        u.role === 'admin'
                          ? 'bg-primary/10 text-blue-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {u.role}
                    </span>
                    {!u.isActive ? (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-danger">
                        Nonaktif
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isSelf ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(u)}
                        className="inline-flex min-h-8.5 items-center gap-1 rounded-lg border border-border bg-white px-3 py-1 text-xs font-medium text-text-primary hover:bg-slate-50"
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
                        className="inline-flex min-h-8.5 items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-medium text-danger hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Hapus</span>
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-text-secondary">Akun aktif Anda</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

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
