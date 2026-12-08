"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ShieldAlert,
  CalendarRange,
  FolderCheck,
  BarChart3,
  ClipboardList,
  MessageSquare,
  AlertTriangle,
  Wallet,
  FileText,
  History,
  Menu,
  X,
  LogOut,
  ShieldCheck,
  KeyRound,
} from "lucide-react";

export interface ClientUser {
  userId: number;
  username: string;
  name: string;
  role:
    | "SUPER_ADMIN"
    | "ADMIN"
    | "KOORDINATOR"
    | "STAF_SDM"
    | "PIMPINAN"
    | "VISITOR";
  actualRole?:
    | "SUPER_ADMIN"
    | "ADMIN"
    | "KOORDINATOR"
    | "STAF_SDM"
    | "PIMPINAN"
    | "VISITOR";
}

const ROLE_BADGE: Record<ClientUser["role"], { label: string; cls: string }> = {
  SUPER_ADMIN: { label: "Super Admin", cls: "bg-purple-100 text-purple-800" },
  ADMIN: { label: "Admin (SDM)", cls: "bg-emerald-100 text-emerald-800" },
  KOORDINATOR: { label: "Koordinator", cls: "bg-blue-100 text-blue-800" },
  STAF_SDM: { label: "Staf SDM", cls: "bg-indigo-100 text-indigo-800" },
  PIMPINAN: { label: "Pimpinan (Hanya Lihat)", cls: "bg-amber-100 text-amber-800" },
  VISITOR: { label: "Visitor (Hanya Lihat)", cls: "bg-slate-200 text-slate-700" },
};

const NAV_ITEMS = [
  { href: "/", label: "1. Dashboard", icon: LayoutDashboard, visitor: true },
  { href: "/gerbang", label: "2. Gerbang Keputusan", icon: ShieldAlert, visitor: false },
  { href: "/rencana-kerja", label: "3. Rencana Kerja & Gantt", icon: CalendarRange, visitor: true },
  { href: "/dokumen", label: "4. Pengumpulan Data", icon: FolderCheck, visitor: false },
  { href: "/monitoring", label: "5. Monitoring Survei", icon: BarChart3, visitor: true },
  { href: "/hasil", label: "6. Hasil & Tindak Lanjut", icon: ClipboardList, visitor: true },
  { href: "/fgd", label: "7. Modul FGD", icon: MessageSquare, visitor: false },
  { href: "/kendala", label: "8. Kendala & Risiko", icon: AlertTriangle, visitor: false },
  { href: "/anggaran", label: "9. Anggaran", icon: Wallet, visitor: false },
  { href: "/pelaporan", label: "10. Pelaporan", icon: FileText, visitor: true },
  { href: "/audit-log", label: "11. Register & Audit Log", icon: History, visitor: false },
];

export default function AppShell({
  user,
  children,
}: {
  user: ClientUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdMsg, setPwdMsg] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [pwdSaving, setPwdSaving] = useState(false);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword !== confirmPassword) {
      setPwdMsg({ type: "err", text: "Konfirmasi kata sandi baru tidak cocok." });
      return;
    }
    setPwdSaving(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPwdMsg({ type: "err", text: data.error || "Gagal mengubah kata sandi." });
        return;
      }
      setPwdMsg({ type: "ok", text: "Kata sandi berhasil diperbarui." });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } finally {
      setPwdSaving(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const badge = ROLE_BADGE[user.role];
  const visibleNavItems =
    user.role === "VISITOR"
      ? NAV_ITEMS.filter((item) => item.visitor)
      : NAV_ITEMS;
  const isVisitorRestrictedRoute =
    user.role === "VISITOR" &&
    NAV_ITEMS.some((item) => !item.visitor && item.href === pathname);

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="p-4 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="leading-tight">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
              Yayasan Dar el-Iman
            </p>
            <p className="text-sm font-bold text-slate-900">KPI SDM-CUS-002</p>
          </div>
        </div>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="Tutup menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 bg-slate-50">
        <div className="mb-2.5">
          <p className="text-xs font-semibold text-slate-900 truncate">
            {user.name}
          </p>
          <span
            className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${badge.cls}`}
          >
            {badge.label}
          </span>
        </div>
        {(user.actualRole === "SUPER_ADMIN" || user.role === "SUPER_ADMIN") && (
          <div className="mb-2.5">
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Mode Tampilan (Super Admin)
            </label>
            <select
              value={user.role}
              onChange={async (e) => {
                const res = await fetch("/api/auth/view-as", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ role: e.target.value }),
                });
                if (res.ok) {
                  window.location.reload();
                }
              }}
              className="w-full px-2.5 py-1.5 text-xs font-medium border border-purple-200 rounded-lg bg-white text-slate-800 cursor-pointer"
            >
              <option value="SUPER_ADMIN">Super Admin (Penuh)</option>
              <option value="ADMIN">Admin (Kabid/Kabag SDM)</option>
              <option value="KOORDINATOR">Koordinator</option>
              <option value="STAF_SDM">Staf SDM</option>
              <option value="PIMPINAN">Pimpinan (Agregat)</option>
              <option value="VISITOR">Visitor (Hanya Lihat)</option>
            </select>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <button
            onClick={() => {
              setPwdMsg(null);
              setShowPwdModal(true);
              setMobileOpen(false);
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Ubah Kata Sandi
          </button>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="lg:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100"
            aria-label="Buka menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="text-sm font-bold text-slate-900">
            Tracker KPI SDM-CUS-002
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${badge.cls}`}>
            {user.role}
          </span>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {isVisitorRestrictedRoute ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center space-y-3 max-w-lg mx-auto mt-8">
              <p className="text-base font-bold text-slate-900">
                Akses Terbatas (Mode Visitor)
              </p>
              <p className="text-sm text-slate-600">
                Halaman ini khusus untuk operasional internal Bidang SDM. Akun
                Visitor hanya menampilkan ringkasan esensial (Dashboard, Rencana
                Kerja, Monitoring Survei, Hasil, dan Pelaporan).
              </p>
              <Link
                href="/"
                className="inline-block px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
              >
                Kembali ke Dashboard
              </Link>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {showPwdModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 space-y-4 border border-slate-200 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-700" />
                Ubah Kata Sandi
              </h3>
              <button
                onClick={() => setShowPwdModal(false)}
                className="p-1 text-slate-500 hover:bg-slate-100 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwdMsg && (
              <div
                className={`p-2.5 rounded-lg text-xs border ${
                  pwdMsg.type === "ok"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-red-50 border-red-200 text-red-700"
                }`}
              >
                {pwdMsg.text}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kata Sandi Saat Ini
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kata Sandi Baru (min. 6 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Konfirmasi Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={pwdSaving}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-lg cursor-pointer"
                >
                  {pwdSaving ? "Menyimpan..." : "Simpan Kata Sandi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
