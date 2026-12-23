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
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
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
  SUPER_ADMIN: { label: "Super Admin", cls: "bg-[#4089B8] text-white shadow-[0_1px_2px_rgba(64,137,184,0.25)]" },
  ADMIN: { label: "Admin (SDM)", cls: "bg-white/80 text-[#25313D] border border-[#25313D]/10" },
  KOORDINATOR: { label: "Koordinator", cls: "bg-white/80 text-[#25313D] border border-[#25313D]/10" },
  STAF_SDM: { label: "Staf SDM", cls: "bg-white/80 text-[#25313D] border border-[#25313D]/10" },
  PIMPINAN: { label: "Pimpinan (Hanya Lihat)", cls: "bg-[#FAF4E8]/90 text-[#B98535] border border-[#EDE0C2]" },
  VISITOR: { label: "Visitor (Hanya Lihat)", cls: "bg-white/60 text-[#64748B] border border-[#25313D]/10" },
};

const NAV_ITEMS = [
  { href: "/", label: "1. Dashboard", shortLabel: "Dashboard", icon: LayoutDashboard, visitor: true, group: "Ringkasan" },
  { href: "/gerbang", label: "2. Gerbang Keputusan", shortLabel: "Gerbang Keputusan", icon: ShieldAlert, visitor: false, group: "Perencanaan" },
  { href: "/rencana-kerja", label: "3. Rencana Kerja & Gantt", shortLabel: "Rencana Kerja & Gantt", icon: CalendarRange, visitor: true, group: "Perencanaan" },
  { href: "/dokumen", label: "4. Pengumpulan Data", shortLabel: "Pengumpulan Data", icon: FolderCheck, visitor: false, group: "Operasional" },
  { href: "/monitoring", label: "5. Monitoring Survei", shortLabel: "Monitoring Survei", icon: BarChart3, visitor: true, group: "Operasional" },
  { href: "/hasil", label: "6. Hasil & Tindak Lanjut", shortLabel: "Hasil & Tindak Lanjut", icon: ClipboardList, visitor: true, group: "Evaluasi" },
  { href: "/fgd", label: "7. Modul FGD", shortLabel: "Modul FGD", icon: MessageSquare, visitor: false, group: "Evaluasi" },
  { href: "/kendala", label: "8. Kendala & Risiko", shortLabel: "Kendala & Risiko", icon: AlertTriangle, visitor: false, group: "Tata Kelola" },
  { href: "/anggaran", label: "9. Anggaran", shortLabel: "Anggaran", icon: Wallet, visitor: false, group: "Tata Kelola" },
  { href: "/pelaporan", label: "10. Pelaporan", shortLabel: "Pelaporan", icon: FileText, visitor: true, group: "Tata Kelola" },
  { href: "/audit-log", label: "11. Register & Audit Log", shortLabel: "Register & Audit Log", icon: History, visitor: false, group: "Tata Kelola" },
  { href: "/audit-data", label: "12. Audit Data (Admin)", shortLabel: "Audit Data", icon: ShieldAlert, visitor: false, adminOnly: true, group: "Tata Kelola" },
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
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
  const isAdminRole = user.role === "SUPER_ADMIN" || user.role === "ADMIN";
  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (user.role === "VISITOR" && !item.visitor) return false;
    if ((item as { adminOnly?: boolean }).adminOnly && !isAdminRole) return false;
    return true;
  });
  const isVisitorRestrictedRoute =
    user.role === "VISITOR" &&
    NAV_ITEMS.some((item) => !item.visitor && item.href === pathname);

  const currentNav = NAV_ITEMS.find((item) => item.href === pathname);

  const SidebarContent = ({ collapsed = false }: { collapsed?: boolean }) => (
    <div className="flex flex-col h-full arc-glass-sidebar">
      {/* Brand header */}
      <div
        className={`h-14 border-b border-[#25313D]/[0.06] flex items-center shrink-0 ${
          collapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        <Link
          href="/"
          className="flex items-center gap-2.5 min-w-0"
          title="KPI SDM-CUS-002"
        >
          <div className="w-8 h-8 rounded-[9px] bg-white/90 border border-white/80 shadow-[0_1px_3px_rgba(37,49,61,0.08)] p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
            <img
              src="/logo-sdm.png"
              alt="Logo Bidang SDM Yayasan Dar el-Iman"
              className="w-full h-full object-contain"
            />
          </div>
          {!collapsed && (
            <div className="leading-tight min-w-0">
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#64748B] truncate">
                Yayasan Dar el-Iman
              </p>
              <p className="text-[13px] font-semibold text-[#25313D] truncate">
                KPI SDM-CUS-002
              </p>
            </div>
          )}
        </Link>

        {!collapsed && (
          <button
            onClick={() => setSidebarCollapsed(true)}
            className="hidden lg:flex p-1.5 rounded-[8px] text-[#64748B] hover:bg-white/60 hover:text-[#25313D] transition-colors duration-150 cursor-pointer"
            aria-label="Ciutkan bilah samping"
            title="Ciutkan bilah samping"
          >
            <PanelLeftClose className="w-4 h-4" strokeWidth={1.75} />
          </button>
        )}

        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-[8px] text-[#64748B] hover:bg-white/60 hover:text-[#25313D]"
          aria-label="Tutup menu"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {collapsed && (
        <div className="hidden lg:flex justify-center py-2 border-b border-[#25313D]/[0.06]">
          <button
            onClick={() => setSidebarCollapsed(false)}
            className="p-1.5 rounded-[8px] text-[#64748B] hover:bg-white/60 hover:text-[#25313D] transition-colors duration-150 cursor-pointer"
            aria-label="Bentangkan bilah samping"
            title="Bentangkan bilah samping"
          >
            <PanelLeftOpen className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-0.5">
        {visibleNavItems.map((item, idx) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          const prevGroup = idx > 0 ? visibleNavItems[idx - 1].group : null;
          const showGroupHeader = !collapsed && item.group !== prevGroup;

          return (
            <div key={item.href}>
              {showGroupHeader && (
                <p
                  className={`px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]/80 ${
                    idx === 0 ? "mb-1" : "mt-3 mb-1"
                  }`}
                >
                  {item.group}
                </p>
              )}
              <Link
                href={item.href}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? item.label : undefined}
                className={`flex items-center ${
                  collapsed ? "justify-center px-2 py-2" : "gap-2.5 px-2.5 py-1.5"
                } rounded-[10px] text-[12.5px] transition-all duration-150 ${
                  active
                    ? "bg-white/95 text-[#25313D] font-medium shadow-[0_2px_8px_rgba(37,49,61,0.07)] border border-white/90"
                    : "text-[#475569] hover:bg-white/55 hover:text-[#25313D] font-normal border border-transparent"
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? "text-[#4089B8]" : "text-[#64748B]"
                  }`}
                  strokeWidth={1.75}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            </div>
          );
        })}
      </nav>

      {/* Account footer */}
      <div className="p-2.5 border-t border-[#25313D]/[0.06] bg-white/30">
        {!collapsed ? (
          <>
            <div className="mb-2 px-1 flex items-center justify-between gap-2">
              <p className="text-[12.5px] font-medium text-[#25313D] truncate">
                {user.name}
              </p>
              <span
                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${badge.cls}`}
              >
                {badge.label}
              </span>
            </div>

            {(user.actualRole === "SUPER_ADMIN" || user.role === "SUPER_ADMIN") && (
              <div className="mb-2">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] mb-1 px-1">
                  Mode Tampilan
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
                  className="w-full px-2.5 py-1 text-[12px] font-medium border border-[#25313D]/10 rounded-[9px] bg-white/80 text-[#25313D] focus:outline-none focus:border-[#4089B8] cursor-pointer"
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

            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => {
                  setPwdMsg(null);
                  setShowPwdModal(true);
                  setMobileOpen(false);
                }}
                className="flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11.5px] font-medium text-[#25313D] bg-white/80 hover:bg-white border border-[#25313D]/10 rounded-[9px] shadow-[0_1px_2px_rgba(37,49,61,0.04)] transition-all duration-150 cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#64748B] shrink-0" strokeWidth={1.75} />
                Sandi
              </button>
              <button
                onClick={handleLogout}
                className="flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11.5px] font-medium text-[#C45353] bg-white/80 hover:bg-[#FBF0F0] border border-[#25313D]/10 hover:border-[#EED3D3] rounded-[9px] shadow-[0_1px_2px_rgba(37,49,61,0.04)] transition-all duration-150 cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                Keluar
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-1.5">
            <button
              onClick={() => {
                setPwdMsg(null);
                setShowPwdModal(true);
              }}
              title="Ubah Kata Sandi"
              className="p-2 rounded-[9px] text-[#64748B] hover:bg-white/70 hover:text-[#25313D] transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <button
              onClick={handleLogout}
              title="Keluar"
              className="p-2 rounded-[9px] text-[#C45353] hover:bg-[#FBF0F0] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex text-[#25313D] lg:p-3 lg:gap-3">
      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-3 h-[calc(100vh-1.5rem)] rounded-[18px] border border-white/60 shadow-[0_8px_24px_rgba(37,49,61,0.06)] overflow-hidden transition-all duration-200 ${
          sidebarCollapsed ? "w-16" : "w-64"
        }`}
      >
        <SidebarContent collapsed={sidebarCollapsed} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#25313D]/30 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            <SidebarContent collapsed={false} />
          </div>
        </div>
      )}

      {/* Main area (Arc Floating Workspace) */}
      <div className="flex-1 flex flex-col min-w-0 arc-workspace lg:rounded-[18px] min-h-screen lg:min-h-[calc(100vh-1.5rem)] overflow-hidden">
        {/* Lightweight Top Header with Breadcrumb */}
        <header className="sticky top-0 z-30 h-14 bg-[#FCFDFE]/85 backdrop-blur-md border-b border-[#25313D]/[0.06] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-[8px] text-[#25313D] hover:bg-[#E5EFF6]/60 transition-colors"
              aria-label="Buka menu"
            >
              <Menu className="w-5 h-5" strokeWidth={1.75} />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] min-w-0">
              <Link
                href="/"
                className="text-[#64748B] hover:text-[#25313D] transition-colors hidden sm:inline truncate"
              >
                KPI SDM-CUS-002
              </Link>
              <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] hidden sm:inline shrink-0" />
              <span className="font-semibold text-[#25313D] truncate">
                {currentNav ? currentNav.shortLabel : "Aplikasi"}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden md:inline-flex items-center px-3 py-1 rounded-full text-[11.5px] font-medium bg-[#E5EFF6]/75 text-[#4089B8] border border-[#4089B8]/15 tabular-nums">
              Siklus Jul 2026 – Jun 2027
            </span>
            <span className="hidden sm:inline text-[12px] font-medium text-[#64748B] truncate max-w-[160px]">
              {user.name}
            </span>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${badge.cls}`}>
              {badge.label}
            </span>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1400px] w-full mx-auto">
          {isVisitorRestrictedRoute ? (
            <div className="ui-card p-6 text-center space-y-3 max-w-lg mx-auto mt-8">
              <p className="text-[16px] font-semibold text-[#25313D]">
                Akses Terbatas (Mode Visitor)
              </p>
              <p className="text-[13px] text-[#64748B] leading-relaxed">
                Halaman ini khusus untuk operasional internal Bidang SDM. Akun
                Visitor hanya menampilkan ringkasan esensial (Dashboard, Rencana
                Kerja, Monitoring Survei, Hasil, dan Pelaporan).
              </p>
              <div className="pt-1">
                <Link
                  href="/"
                  className="ui-btn-primary px-4 py-2 text-[13px]"
                >
                  Kembali ke Dashboard
                </Link>
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Change Password Modal */}
      {showPwdModal && (
        <div className="fixed inset-0 z-50 bg-[#25313D]/30 backdrop-blur-[3px] flex items-center justify-center p-4">
          <div className="arc-glass-popover rounded-[16px] max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#25313D]/[0.06] pb-3">
              <h3 className="text-[15px] font-semibold text-[#25313D] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#4089B8]" strokeWidth={1.75} />
                Ubah Kata Sandi
              </h3>
              <button
                onClick={() => setShowPwdModal(false)}
                className="p-1 text-[#64748B] hover:text-[#25313D] hover:bg-[#E5EFF6]/60 rounded-[8px] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwdMsg && (
              <div
                className={`p-2.5 rounded-[10px] text-[12px] border ${
                  pwdMsg.type === "ok"
                    ? "bg-[#EEF6F1] border-[#D0E6D9] text-[#39835D]"
                    : "bg-[#FBF0F0] border-[#EED3D3] text-[#C45353]"
                }`}
              >
                {pwdMsg.text}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-[12px] font-medium text-[#25313D] mb-1">
                  Kata Sandi Saat Ini
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="ui-input px-3 py-2 text-[13px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#25313D] mb-1">
                  Kata Sandi Baru (min. 6 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="ui-input px-3 py-2 text-[13px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#25313D] mb-1">
                  Konfirmasi Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="ui-input px-3 py-2 text-[13px]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#25313D]/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="ui-btn-secondary px-3 py-1.5 text-[12px]"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={pwdSaving}
                  className="ui-btn-primary px-4 py-1.5 text-[12px]"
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
