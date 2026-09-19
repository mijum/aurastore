import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  UserCheck, UserPlus, Search, Shield, ShieldOff, ShieldAlert,
  Mail, Edit3, Trash2, X, AlertTriangle, CheckCircle, RefreshCw,
  Crown, KeyRound, Loader2, Lock
} from 'lucide-react';
import { PageTitle } from '../admin/AdminLayout';
import { adminApi, ApiError } from '../services/api';
import { useStore } from '../context/StoreContext';

interface AdminStaffUser {
  id: string;
  name: string;
  email: string;
  role: 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER';
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

const card = 'bg-white rounded-2xl shadow-sm border border-slate-100';
const input = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 focus:bg-white focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all';
const btn = 'inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all';

function RoleBadge({ role }: { role: AdminStaffUser['role'] }) {
  const map: Record<string, { bg: string; icon: React.ReactNode; label: string }> = {
    SUPER_ADMIN: { bg: 'bg-purple-100 text-purple-800 border-purple-200', icon: <Crown className="w-3.5 h-3.5 text-purple-600" />, label: 'Super Admin' },
    ADMIN: { bg: 'bg-indigo-100 text-indigo-800 border-indigo-200', icon: <Shield className="w-3.5 h-3.5 text-indigo-600" />, label: 'Administrator' },
    MANAGER: { bg: 'bg-slate-100 text-slate-700 border-slate-200', icon: <UserCheck className="w-3.5 h-3.5 text-slate-500" />, label: 'Manager' },
  };

  const item = map[role] || map.MANAGER;
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${item.bg}`}>
      {item.icon}
      {item.label}
    </span>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
      {active ? <CheckCircle className="w-3.5 h-3.5" /> : <ShieldOff className="w-3.5 h-3.5" />}
      {active ? 'Active' : 'Deactivated'}
    </span>
  );
}

export function UsersPage() {
  const { addToast } = useStore();
  const [users, setUsers] = useState<AdminStaffUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER'>('ALL');

  // Modal states
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminStaffUser | null>(null);
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<AdminStaffUser | null>(null);

  // Form states
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<'SUPER_ADMIN' | 'ADMIN' | 'MANAGER'>('ADMIN');
  const [formActive, setFormActive] = useState(true);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminApi.users();
      setUsers(data?.items || []);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not load administrator accounts', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchSearch =
        u.name.toLowerCase().includes(search.toLowerCase()) ||
        u.email.toLowerCase().includes(search.toLowerCase());
      const matchRole = roleFilter === 'ALL' || u.role === roleFilter;
      return matchSearch && matchRole;
    });
  }, [users, search, roleFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormBusy(true);
    setFormError('');

    try {
      await adminApi.createUser({
        name: formName.trim(),
        email: formEmail.trim().toLowerCase(),
        password: formPassword,
        role: formRole,
      });
      addToast(`Administrator ${formName} added successfully`, 'success');
      setShowAddModal(false);
      setFormName('');
      setFormEmail('');
      setFormPassword('');
      setFormRole('ADMIN');
      void loadUsers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setFormBusy(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setFormBusy(true);
    setFormError('');

    try {
      await adminApi.updateUser(editingUser.id, {
        name: formName.trim(),
        email: formEmail.trim().toLowerCase(),
        role: formRole,
        active: formActive,
      });
      addToast(`User ${formName} updated successfully`, 'success');
      setEditingUser(null);
      void loadUsers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to update user');
    } finally {
      setFormBusy(false);
    }
  };

  const handleToggleStatus = async (user: AdminStaffUser) => {
    try {
      await adminApi.toggleUserStatus(user.id);
      addToast(`Status for ${user.name} toggled successfully`, 'success');
      void loadUsers();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not change user status', 'error');
    }
  };

  const handleDelete = async (user: AdminStaffUser) => {
    try {
      await adminApi.deleteUser(user.id);
      addToast(`Administrator ${user.name} removed successfully`, 'success');
      setDeleteConfirmUser(null);
      void loadUsers();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not delete administrator', 'error');
    }
  };

  const openEditModal = (user: AdminStaffUser) => {
    setEditingUser(user);
    setFormName(user.name);
    setFormEmail(user.email);
    setFormRole(user.role);
    setFormActive(user.active);
    setFormError('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PageTitle
          title="Staff & Role Management"
          description="Configure system administrators, operations staff, and server-side RBAC permissions"
        />
        <button
          onClick={() => {
            setFormName('');
            setFormEmail('');
            setFormPassword('');
            setFormRole('ADMIN');
            setFormError('');
            setShowAddModal(true);
          }}
          className={`${btn} bg-indigo-600 text-white hover:bg-indigo-700 shadow-md shadow-indigo-600/20`}
        >
          <UserPlus className="w-4 h-4" />
          Add Staff Member
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={`${card} p-5 flex items-center gap-4`}>
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 grid place-items-center">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Staff</p>
            <p className="text-2xl font-black text-slate-900">{users.length}</p>
          </div>
        </div>

        <div className={`${card} p-5 flex items-center gap-4`}>
          <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 grid place-items-center">
            <Crown className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Super Admins</p>
            <p className="text-2xl font-black text-slate-900">
              {users.filter((u) => u.role === 'SUPER_ADMIN').length}
            </p>
          </div>
        </div>

        <div className={`${card} p-5 flex items-center gap-4`}>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 grid place-items-center">
            <UserCheck className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Active Accounts</p>
            <p className="text-2xl font-black text-slate-900">
              {users.filter((u) => u.active).length}
            </p>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className={`${card} p-4 flex flex-col sm:flex-row gap-3`}>
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            className={`${input} pl-10`}
            placeholder="Search staff by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className={`${input} sm:w-48`}
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as any)}
        >
          <option value="ALL">All Roles</option>
          <option value="SUPER_ADMIN">Super Admins</option>
          <option value="ADMIN">Administrators</option>
          <option value="MANAGER">Managers</option>
        </select>
        <button
          onClick={() => loadUsers()}
          className={`${btn} bg-slate-100 text-slate-700 hover:bg-slate-200`}
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Table */}
      <div className={`${card} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/75 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-4 px-6">Administrator</th>
                <th className="py-4 px-6">Role</th>
                <th className="py-4 px-6">Status</th>
                <th className="py-4 px-6">Created</th>
                <th className="py-4 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading && users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-500" />
                    Loading administrator directory...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    No administrator accounts match your criteria.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => (
                  <tr key={user.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-4 px-6">
                      <div className="font-bold text-slate-900">{user.name}</div>
                      <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                        <Mail className="w-3 h-3 text-slate-400" />
                        {user.email}
                      </div>
                    </td>
                    <td className="py-4 px-6">
                      <RoleBadge role={user.role} />
                    </td>
                    <td className="py-4 px-6">
                      <StatusBadge active={user.active} />
                    </td>
                    <td className="py-4 px-6 text-xs text-slate-500">
                      {new Date(user.createdAt).toLocaleDateString('en-BD', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-4 px-6 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => handleToggleStatus(user)}
                          title={user.active ? 'Deactivate user' : 'Activate user'}
                          className="p-2 rounded-xl text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-all"
                        >
                          <ShieldAlert className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => openEditModal(user)}
                          title="Edit user details"
                          className="p-2 rounded-xl text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-all"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setDeleteConfirmUser(user)}
                          title="Delete user"
                          className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Staff Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm grid place-items-center p-4">
          <div className={`${card} w-full max-w-md p-6 animate-in zoom-in-95 duration-150`}>
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
              <h3 className="text-lg font-black text-slate-900">Add Staff Member</h3>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {formError}
              </div>
            )}

            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Full Name *</label>
                <input
                  required
                  className={input}
                  placeholder="e.g. Tariq Ahmed"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Email Address *</label>
                <input
                  required
                  type="email"
                  className={input}
                  placeholder="staff@aurastore.com"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Initial Password *</label>
                <input
                  required
                  type="password"
                  className={input}
                  placeholder="Min 8 characters"
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Assigned Role</label>
                <select
                  className={input}
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value as any)}
                >
                  <option value="SUPER_ADMIN">Super Administrator (Full System Access)</option>
                  <option value="ADMIN">Administrator (Operational Mutations)</option>
                  <option value="MANAGER">Manager (Read-only Operational Access)</option>
                </select>
              </div>

              <div className="flex gap-2.5 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className={`${btn} bg-slate-100 text-slate-700 flex-1 justify-center`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formBusy}
                  className={`${btn} bg-indigo-600 text-white flex-1 justify-center`}
                >
                  {formBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Staff Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm grid place-items-center p-4">
          <div className={`${card} w-full max-w-md p-6 animate-in zoom-in-95 duration-150`}>
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
              <h3 className="text-lg font-black text-slate-900">Edit Staff Account</h3>
              <button onClick={() => setEditingUser(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {formError}
              </div>
            )}

            <form onSubmit={handleUpdate} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Full Name</label>
                <input
                  required
                  className={input}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Email Address</label>
                <input
                  required
                  type="email"
                  className={input}
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Assigned Role</label>
                <select
                  className={input}
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value as any)}
                >
                  <option value="SUPER_ADMIN">Super Administrator (Full System Access)</option>
                  <option value="ADMIN">Administrator (Operational Mutations)</option>
                  <option value="MANAGER">Manager (Read-only Operational Access)</option>
                </select>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <input
                  type="checkbox"
                  id="activeCheck"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <label htmlFor="activeCheck" className="text-xs font-bold text-slate-700">
                  Account Active
                </label>
              </div>

              <div className="flex gap-2.5 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className={`${btn} bg-slate-100 text-slate-700 flex-1 justify-center`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formBusy}
                  className={`${btn} bg-indigo-600 text-white flex-1 justify-center`}
                >
                  {formBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Destructive Action Confirmation Modal */}
      {deleteConfirmUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm grid place-items-center p-4">
          <div className={`${card} w-full max-w-md p-6 border-rose-100 shadow-2xl`}>
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 grid place-items-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-black text-slate-900 mb-2">
              Confirm Account Deletion
            </h3>
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              Are you sure you want to permanently delete the administrator account for{' '}
              <strong className="text-slate-900">{deleteConfirmUser.name}</strong> ({deleteConfirmUser.email})?
            </p>
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-medium mb-6">
              ⚠️ <strong>Warning:</strong> This action is <strong>irreversible</strong>. All active sessions and access credentials for this staff account will be revoked immediately.
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDeleteConfirmUser(null)}
                className={`${btn} bg-slate-100 text-slate-700 flex-1 justify-center`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDelete(deleteConfirmUser)}
                className={`${btn} bg-rose-600 text-white hover:bg-rose-700 flex-1 justify-center`}
              >
                Delete Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
