"use client";

import { useEffect, useState } from "react";
import { ClientUser } from "./AppShell";
import { UserPlus, RefreshCw, Shield } from "lucide-react";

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
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#E7E7E5]">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#191919]">
            Log Aktivitas &amp; Manajemen Pengguna
          </h1>
          <p className="text-[13px] text-[#737373] mt-1">
            Catatan seluruh perubahan data, persetujuan, dan akses sistem.
          </p>
        </div>
        <button
          onClick={fetchData}
          className="ui-btn-secondary px-3.5 py-2 text-[12px] self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
          Muat Ulang
        </button>
      </div>

      {(currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN") && (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EEEEEC] flex items-center justify-between gap-3">
            <h2 className="text-[16px] font-semibold text-[#191919] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#737373]" strokeWidth={1.75} />
              Daftar Pengguna Sistem (Khusus Admin)
            </h2>
            <button
              onClick={() => setShowAddUser(!showAddUser)}
              className="ui-btn-primary px-3 py-1.5 text-[12px]"
            >
              <UserPlus className="w-3.5 h-3.5" strokeWidth={1.75} />
              Tambah Pengguna
            </button>
          </div>

          {showAddUser && (
            <form
              onSubmit={handleAddUser}
              className="p-5 bg-[#F7F7F5] border-b border-[#E7E7E5] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
            >
              {formMsg && (
                <div className="sm:col-span-2 lg:col-span-3 text-[12px] text-[#C45353] bg-[#FBF0F0] p-2.5 rounded-[7px] border border-[#EED3D3]">
                  {formMsg}
                </div>
              )}
              <input
                type="text"
                required
                placeholder="Nama pengguna (username)"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                required
                placeholder="Nama lengkap"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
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
                className="ui-input px-3 py-2 text-[13px]"
              />
              <input
                type="password"
                required
                placeholder="Kata sandi awal"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <button
                type="submit"
                className="ui-btn-primary px-4 py-2 text-[13px]"
              >
                Simpan Pengguna
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-[13px] text-left">
              <thead className="bg-[#F7F7F5] text-[#737373] text-[11px] font-medium uppercase tracking-wider border-b border-[#E7E7E5]">
                <tr>
                  <th className="py-2.5 px-3.5">NIY / Username</th>
                  <th className="py-2.5 px-3.5">Nama</th>
                  <th className="py-2.5 px-3.5">Peran</th>
                  <th className="py-2.5 px-3.5">Jabatan</th>
                  <th className="py-2.5 px-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEEEC]">
                {users.map((u) => {
                  const isSelf = u.id === currentUser.userId;
                  const canEditRow =
                    !isSelf &&
                    (u.role !== "SUPER_ADMIN" ||
                      currentUser.role === "SUPER_ADMIN");
                  return (
                    <tr key={u.id} className="hover:bg-[#F7F7F5] transition-colors">
                      <td className="py-2.5 px-3.5 font-mono text-[12px] text-[#737373]">{u.username}</td>
                      <td className="py-2.5 px-3.5 font-medium text-[#191919]">{u.name}</td>
                      <td className="py-2.5 px-3.5">
                        {canEditRow ? (
                          <select
                            value={u.role}
                            onChange={(e) =>
                              handleUpdateUser(u.id, { role: e.target.value })
                            }
                            className="ui-input px-2.5 py-1 text-[12px] font-medium w-auto min-w-[140px] cursor-pointer"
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
                          <span className="px-2 py-0.5 rounded-[5px] text-[11px] bg-[#EBEBE9] text-[#191919] font-medium">
                            {u.role}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 text-[12px] text-[#737373]">{u.job_title}</td>
                      <td className="py-2.5 px-3.5">
                        {canEditRow ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateUser(u.id, {
                                is_active: u.is_active ? 0 : 1,
                              })
                            }
                            className={`px-2.5 py-0.5 rounded-[5px] text-[11px] font-medium cursor-pointer border ${
                              u.is_active
                                ? "bg-[#EEF6F1] text-[#39835D] border-[#D0E6D9]"
                                : "bg-[#FBF0F0] text-[#C45353] border-[#EED3D3]"
                            }`}
                          >
                            {u.is_active ? "Aktif" : "Nonaktif"}
                          </button>
                        ) : u.is_active ? (
                          <span className="text-[12px] font-medium text-[#39835D]">
                            Aktif
                          </span>
                        ) : (
                          <span className="text-[12px] font-medium text-[#C45353]">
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

      <div className="ui-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEEEEC]">
          <h2 className="text-[16px] font-semibold text-[#191919]">
            Riwayat Audit Log Terbaru
          </h2>
        </div>
        {loading ? (
          <p className="p-5 text-[13px] text-[#737373]">Memuat catatan audit...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] text-left">
              <thead className="bg-[#F7F7F5] text-[#737373] text-[11px] font-medium uppercase tracking-wider border-b border-[#E7E7E5]">
                <tr>
                  <th className="py-2.5 px-3.5">Waktu (UTC)</th>
                  <th className="py-2.5 px-3.5">Pengguna</th>
                  <th className="py-2.5 px-3.5">Aksi</th>
                  <th className="py-2.5 px-3.5">Entitas</th>
                  <th className="py-2.5 px-3.5">Ringkasan</th>
                  <th className="py-2.5 px-3.5">Alasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEEEC]">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F7F7F5] transition-colors">
                    <td className="py-2.5 px-3.5 text-[12px] text-[#737373] whitespace-nowrap tabular-nums">
                      {log.created_at}
                    </td>
                    <td className="py-2.5 px-3.5">
                      <div className="font-medium text-[#191919] text-[12px]">
                        {log.user_name}
                      </div>
                      <div className="text-[11px] text-[#737373]">
                        {log.user_role}
                      </div>
                    </td>
                    <td className="py-2.5 px-3.5">
                      <span className="px-2 py-0.5 rounded-[5px] text-[11px] font-medium bg-[#EBEBE9] text-[#191919]">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-[12px] text-[#737373]">
                      {log.entity_type}
                    </td>
                    <td className="py-2.5 px-3.5 text-[#191919] text-[12px]">{log.summary}</td>
                    <td className="py-2.5 px-3.5 text-[12px] text-[#737373]">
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
