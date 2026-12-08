"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import { History, UserPlus, RefreshCw, Shield } from "lucide-react";

interface AuditLogRow {
  id: number;
  user_name: string;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  reason: string | null;
  created_at: string;
}

interface UserRow {
  id: number;
  username: string;
  name: string;
  role: string;
  job_title: string;
  is_active: number;
  created_at: string;
}

export default function AuditLogClient({
  currentUser,
}: {
  currentUser: ClientUser;
}) {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddUser, setShowAddUser] = useState(false);

  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("STAF_SDM");
  const [jobTitle, setJobTitle] = useState("");
  const [password, setPassword] = useState("");
  const [formMsg, setFormMsg] = useState("");

  async function fetchData() {
    setLoading(true);
    try {
      const logRes = await fetch("/api/audit-logs?limit=100");
      if (logRes.ok) {
        const d = await logRes.json();
        setLogs(d.logs || []);
      }
      if (currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN") {
        const uRes = await fetch("/api/users");
        if (uRes.ok) {
          const uData = await uRes.json();
          setUsers(uData.users || []);
        }
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    setFormMsg("");
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username,
        name,
        role,
        job_title: jobTitle,
        password,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFormMsg(data.error || "Gagal menambah pengguna.");
      return;
    }
    setUsername("");
    setName("");
    setJobTitle("");
    setPassword("");
    setShowAddUser(false);
    fetchData();
  }

  async function handleUpdateUser(
    id: number,
    updates: { role?: string; is_active?: number }
  ) {
    setFormMsg("");
    const res = await fetch("/api/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...updates }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFormMsg(data.error || "Gagal memperbarui pengguna.");
      return;
    }
    setFormMsg("Peran / status pengguna berhasil diperbarui.");
    fetchData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <History className="w-5 h-5 text-emerald-700" />
            Log Aktivitas & Manajemen Pengguna
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Catatan seluruh perubahan data, persetujuan, dan akses sistem.
          </p>
        </div>
        <button
          onClick={fetchData}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer self-start"
        >
          <RefreshCw className="w-4 h-4" />
          Muat Ulang
        </button>
      </div>

      {(currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN") && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-700" />
              Daftar Pengguna Sistem (Khusus Admin)
            </h2>
            <button
              onClick={() => setShowAddUser(!showAddUser)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Tambah Pengguna
            </button>
          </div>

          {showAddUser && (
            <form
              onSubmit={handleAddUser}
              className="p-4 bg-slate-50 rounded-lg border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
            >
              {formMsg && (
                <div className="sm:col-span-2 lg:col-span-3 text-xs text-red-700 bg-red-50 p-2 rounded border border-red-200">
                  {formMsg}
                </div>
              )}
              <input
                type="text"
                required
                placeholder="Nama pengguna (username)"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
              <input
                type="text"
                required
                placeholder="Nama lengkap"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {currentUser.role === "SUPER_ADMIN" && (
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                )}
                <option value="ADMIN">ADMIN (Pimpinan SDM)</option>
                <option value="KOORDINATOR">KOORDINATOR (Kabag SDM)</option>
                <option value="STAF_SDM">STAF_SDM</option>
                <option value="PIMPINAN">PIMPINAN (Hanya Lihat Agregat)</option>
                <option value="VISITOR">VISITOR (Hanya Lihat Agregat)</option>
              </select>
              <input
                type="text"
                required
                placeholder="Jabatan"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
              <input
                type="password"
                required
                placeholder="Kata sandi awal"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
              >
                Simpan Pengguna
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-y border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">NIY / Username</th>
                  <th className="py-2.5 px-3">Nama</th>
                  <th className="py-2.5 px-3">Peran</th>
                  <th className="py-2.5 px-3">Jabatan</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isSelf = u.id === currentUser.userId;
                  const canEditRow =
                    !isSelf &&
                    (u.role !== "SUPER_ADMIN" ||
                      currentUser.role === "SUPER_ADMIN");
                  return (
                    <tr key={u.id}>
                      <td className="py-2.5 px-3 font-mono text-xs">{u.username}</td>
                      <td className="py-2.5 px-3 font-medium">{u.name}</td>
                      <td className="py-2.5 px-3">
                        {canEditRow ? (
                          <select
                            value={u.role}
                            onChange={(e) =>
                              handleUpdateUser(u.id, { role: e.target.value })
                            }
                            className="px-2 py-1 text-xs font-medium border border-slate-300 rounded-md bg-white cursor-pointer"
                          >
                            {currentUser.role === "SUPER_ADMIN" && (
                              <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                            )}
                            <option value="ADMIN">ADMIN</option>
                            <option value="KOORDINATOR">KOORDINATOR</option>
                            <option value="STAF_SDM">STAF_SDM</option>
                            <option value="PIMPINAN">PIMPINAN</option>
                            <option value="VISITOR">VISITOR</option>
                          </select>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-800 font-medium">
                            {u.role}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{u.job_title}</td>
                      <td className="py-2.5 px-3">
                        {canEditRow ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateUser(u.id, {
                                is_active: u.is_active ? 0 : 1,
                              })
                            }
                            className={`px-2 py-0.5 rounded text-xs font-medium cursor-pointer ${
                              u.is_active
                                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                : "bg-red-50 text-red-600 hover:bg-red-100"
                            }`}
                          >
                            {u.is_active ? "Aktif" : "Nonaktif"}
                          </button>
                        ) : u.is_active ? (
                          <span className="text-xs font-medium text-emerald-700">
                            Aktif
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-red-600">
                            Nonaktif
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-3">
          Riwayat Audit Log Terbaru
        </h2>
        {loading ? (
          <p className="text-sm text-slate-500">Memuat catatan audit...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-y border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Waktu (UTC)</th>
                  <th className="py-2.5 px-3">Pengguna</th>
                  <th className="py-2.5 px-3">Aksi</th>
                  <th className="py-2.5 px-3">Entitas</th>
                  <th className="py-2.5 px-3">Ringkasan</th>
                  <th className="py-2.5 px-3">Alasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 text-xs text-slate-500 whitespace-nowrap">
                      {log.created_at}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900 text-xs">
                        {log.user_name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {log.user_role}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">
                      {log.entity_type}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800">{log.summary}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-500">
                      {log.reason || "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
