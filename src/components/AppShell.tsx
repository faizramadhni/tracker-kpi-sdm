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
  SUPER_ADMIN: { label: "Super Admin", cls: "bg-[#292929] text-white" },
  ADMIN: { label: "Admin (SDM)", cls: "bg-[#EBEBE9] text-[#191919]" },
  KOORDINATOR: { label: "Koordinator", cls: "bg-[#EBEBE9] text-[#191919]" },
  STAF_SDM: { label: "Staf SDM", cls: "bg-[#EBEBE9] text-[#191919]" },
  PIMPINAN: { label: "Pimpinan (Hanya Lihat)", cls: "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]" },
  VISITOR: { label: "Visitor (Hanya Lihat)", cls: "bg-[#F0F0EE] text-[#737373] border border-[#E7E7E5]" },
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
    <div className="flex flex-col h-full bg-[#FFFFFF] border-r border-[#E7E7E5]">
      {/* Brand header */}
      <div
        className={`h-14 border-b border-[#EEEEEC] flex items-center shrink-0 ${
          collapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        <Link
          href="/"
          className="flex items-center gap-2.5 min-w-0"
          title="KPI SDM-CUS-002"
        >
          <div className="w-8 h-8 rounded-[7px] bg-[#FFFFFF] border border-[#E7E7E5] p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
            <img
              src="/logo-sdm.png"
              alt="Logo Bidang SDM Yayasan Dar el-Iman"
              className="w-full h-full object-contain"
            />
          </div>
          {!collapsed && (
            <div className="leading-tight min-w-0">
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#737373] truncate">
                Yayasan Dar el-Iman
              </p>
              <p className="text-[13px] font-semibold text-[#191919] truncate">
                KPI SDM-CUS-002
              </p>
            </div>
          )}
        </Link>

        {!collapsed && (
          <button
            onClick={() => setSidebarCollapsed(true)}
            className="hidden lg:flex p-1.5 rounded-[6px] text-[#737373] hover:bg-[#F0F0EE] hover:text-[#191919] transition-colors cursor-pointer"
            aria-label="Ciutkan bilah samping"
            title="Ciutkan bilah samping"
          >
            <PanelLeftClose className="w-4 h-4" strokeWidth={1.75} />
          </button>
        )}

        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-[6px] text-[#737373] hover:bg-[#F0F0EE] hover:text-[#191919]"
          aria-label="Tutup menu"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {collapsed && (
        <div className="hidden lg:flex justify-center py-2 border-b border-[#EEEEEC]">
          <button
            onClick={() => setSidebarCollapsed(false)}
            className="p-1.5 rounded-[6px] text-[#737373] hover:bg-[#F0F0EE] hover:text-[#191919] transition-colors cursor-pointer"
            aria-label="Bentangkan bilah samping"
            title="Bentangkan bilah samping"
          >
            <PanelLeftOpen className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-0.5">
        {visibleNavItems.map((item, idx) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          const prevGroup = idx > 0 ? visibleNavItems[idx - 1].group : null;
          const showGroupHeader = !collapsed && item.group !== prevGroup;

          return (
            <div key={item.href}>
              {showGroupHeader && (
                <p
                  className={`px-2.5 text-[10px] font-medium uppercase tracking-wider text-[#A3A3A3] ${
                    idx === 0 ? "mb-0.5" : "mt-2.5 mb-0.5"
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
                } rounded-[7px] text-[12.5px] transition-colors duration-150 ${
                  active
                    ? "bg-[#EBEBE9] text-[#191919] font-medium"
                    : "text-[#737373] hover:bg-[#F0F0EE] hover:text-[#191919] font-normal"
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? "text-[#191919]" : "text-[#737373]"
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
      <div className="p-2.5 border-t border-[#EEEEEC] bg-[#FFFFFF]">
        {!collapsed ? (
          <>
            <div className="mb-2 px-1 flex items-center justify-between gap-2">
              <p className="text-[12.5px] font-medium text-[#191919] truncate">
                {user.name}
              </p>
              <span
                className={`inline-block px-1.5 py-0.5 rounded-[5px] text-[10px] font-medium shrink-0 ${badge.cls}`}
              >
                {badge.label}
              </span>
            </div>

            {(user.actualRole === "SUPER_ADMIN" || user.role === "SUPER_ADMIN") && (
              <div className="mb-2">
                <label className="block text-[10px] font-medium uppercase tracking-wider text-[#737373] mb-1 px-1">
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
                  className="w-full px-2 py-1 text-[12px] font-medium border border-[#E7E7E5] rounded-[7px] bg-[#F7F7F5] text-[#191919] focus:outline-none focus:border-[#292929] cursor-pointer"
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
                className="flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11.5px] font-medium text-[#191919] bg-[#FFFFFF] hover:bg-[#F0F0EE] border border-[#E7E7E5] rounded-[7px] transition-colors duration-150 cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#737373] shrink-0" strokeWidth={1.75} />
                Sandi
              </button>
              <button
                onClick={handleLogout}
                className="flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11.5px] font-medium text-[#C45353] bg-[#FFFFFF] hover:bg-[#FBF0F0] border border-[#E7E7E5] hover:border-[#EED3D3] rounded-[7px] transition-colors duration-150 cursor-pointer whitespace-nowrap"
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
              className="p-2 rounded-[7px] text-[#737373] hover:bg-[#F0F0EE] hover:text-[#191919] transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <button
              onClick={handleLogout}
              title="Keluar"
              className="p-2 rounded-[7px] text-[#C45353] hover:bg-[#FBF0F0] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F7F5] text-[#191919]">
      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? "w-16" : "w-64"
        }`}
      >
        <SidebarContent collapsed={sidebarCollapsed} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#191919]/30 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            <SidebarContent collapsed={false} />
          </div>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Lightweight Top Header with Breadcrumb */}
        <header className="sticky top-0 z-30 h-14 bg-[#FFFFFF]/90 backdrop-blur-sm border-b border-[#E7E7E5] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-[7px] text-[#191919] hover:bg-[#F0F0EE] transition-colors"
              aria-label="Buka menu"
            >
              <Menu className="w-5 h-5" strokeWidth={1.75} />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] min-w-0">
              <Link
                href="/"
                className="text-[#737373] hover:text-[#191919] transition-colors hidden sm:inline truncate"
              >
                KPI SDM-CUS-002
              </Link>
              <ChevronRight className="w-3.5 h-3.5 text-[#A3A3A3] hidden sm:inline shrink-0" />
              <span className="font-medium text-[#191919] truncate">
                {currentNav ? currentNav.shortLabel : "Aplikasi"}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-[6px] text-[12px] font-medium bg-[#F7F7F5] text-[#737373] border border-[#E7E7E5] tabular-nums">
              Siklus Jul 2026 – Jun 2027
            </span>
            <span className="hidden sm:inline text-[12px] font-medium text-[#737373] truncate max-w-[160px]">
              {user.name}
            </span>
            <span className={`px-2 py-0.5 rounded-[5px] text-[11px] font-medium ${badge.cls}`}>
              {badge.label}
            </span>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1400px] w-full mx-auto">
          {isVisitorRestrictedRoute ? (
            <div className="bg-[#FFFFFF] border border-[#E7E7E5] rounded-[10px] p-6 text-center space-y-3 max-w-lg mx-auto mt-8">
              <p className="text-[16px] font-semibold text-[#191919]">
                Akses Terbatas (Mode Visitor)
              </p>
              <p className="text-[13px] text-[#737373] leading-relaxed">
                Halaman ini khusus untuk operasional internal Bidang SDM. Akun
                Visitor hanya menampilkan ringkasan esensial (Dashboard, Rencana
                Kerja, Monitoring Survei, Hasil, dan Pelaporan).
              </p>
              <div className="pt-1">
                <Link
                  href="/"
                  className="inline-flex items-center justify-center px-4 py-2 text-[13px] font-medium bg-[#292929] text-white rounded-[7px] hover:bg-[#191919] transition-colors"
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
        <div className="fixed inset-0 z-50 bg-[#191919]/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-[#FFFFFF] rounded-[10px] max-w-sm w-full p-5 space-y-4 border border-[#E7E7E5] shadow-sm">
            <div className="flex items-center justify-between border-b border-[#EEEEEC] pb-3">
              <h3 className="text-[15px] font-semibold text-[#191919] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#292929]" strokeWidth={1.75} />
                Ubah Kata Sandi
              </h3>
              <button
                onClick={() => setShowPwdModal(false)}
                className="p-1 text-[#737373] hover:text-[#191919] hover:bg-[#F0F0EE] rounded-[6px] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwdMsg && (
              <div
                className={`p-2.5 rounded-[7px] text-[12px] border ${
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
                <label className="block text-[12px] font-medium text-[#191919] mb-1">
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
                <label className="block text-[12px] font-medium text-[#191919] mb-1">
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
                <label className="block text-[12px] font-medium text-[#191919] mb-1">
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
              <div className="flex justify-end gap-2 pt-2 border-t border-[#EEEEEC]">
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
