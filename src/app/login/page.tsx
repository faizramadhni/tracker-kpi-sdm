"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, User, AlertCircle } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal masuk ke sistem.");
        setLoading(false);
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Terjadi kesalahan jaringan.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md arc-glass-popover rounded-[20px] p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-[10px] bg-white/90 border border-white/80 shadow-[0_2px_6px_rgba(37,49,61,0.08)] p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
            <img
              src="/logo-sdm.png"
              alt="Logo Bidang SDM Yayasan Dar el-Iman"
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
              Bidang SDM Yayasan Dar el-Iman
            </p>
            <h1 className="text-[18px] font-semibold text-[#25313D] tracking-tight">
              Tracker KPI SDM-CUS-002
            </h1>
          </div>
        </div>

        <p className="text-[13px] text-[#64748B] leading-relaxed mb-6">
          Silakan masuk menggunakan akun internal Anda untuk mengelola atau
          memantau progres KPI Tingkat Kepuasan Kerja Pegawai (Jul 2026–Jun
          2027).
        </p>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-[10px] bg-[#FBF0F0]/90 border border-[#EED3D3] p-3 text-[13px] text-[#C45353]">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.75} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-username"
              className="block text-[12px] font-medium text-[#25313D] mb-1.5"
            >
              NIY / Nama Pengguna
            </label>
            <div className="relative">
              <User
                className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5"
                strokeWidth={1.75}
              />
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Masukkan NIY (contoh: 24041541)"
                className="ui-input pl-9 pr-3 py-2 text-[13px]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-[12px] font-medium text-[#25313D] mb-1.5"
            >
              Kata Sandi
            </label>
            <div className="relative">
              <Lock
                className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5"
                strokeWidth={1.75}
              />
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan kata sandi"
                className="ui-input pl-9 pr-3 py-2 text-[13px]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="ui-btn-primary w-full py-2.5 px-4 text-[13px]"
          >
            {loading ? "Memverifikasi..." : "Masuk ke Sistem"}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#25313D]/[0.08]">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#64748B] mb-2">
            Panduan Masuk Awal
          </p>
          <div className="text-[12px] text-[#64748B] bg-[#E5EFF6]/55 p-3.5 rounded-[12px] border border-white/70 space-y-1.5 leading-relaxed">
            <p>
              Untuk pegawai Bidang SDM, gunakan <strong className="font-medium text-[#25313D]">NIY</strong> sebagai{" "}
              <span className="italic">NIY / Nama Pengguna</span> dan <span className="italic">Kata Sandi</span> awal.
            </p>
            <p>
              Setelah masuk, segera ubah kata sandi Anda melalui menu{" "}
              <strong className="font-medium text-[#25313D]">Ubah Kata Sandi</strong> di bilah samping.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
