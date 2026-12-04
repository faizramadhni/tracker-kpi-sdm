"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  Users,
  ShieldAlert,
  Calendar,
  Info,
  ArrowRight,
  Lock,
  Unlock,
} from "lucide-react";

interface DashboardData {
  summary: {
    totalStages: number;
    completedStages: number;
    progressPct: number;
    overdueTasks: number;
    openRisks: number;
    responseRate: number;
    currentResponded: number;
    currentInvited: number;
    hasMonitoringData: boolean;
    gatesFulfilled: number;
    gatesTotal: number;
  };
  gates: Array<{
    id: number;
    code: string;
    title: string;
    description: string;
    status: string;
    approved_by: string | null;
  }>;
  settings: Record<string, string>;
  upcomingDates: Array<{ label: string; date: string; type: string }>;
  mainTasks: Array<{
    id: number;
    code: string;
    title: string;
    status: string;
    end_date: string;
    schedule_warning: string | null;
  }>;
  provisionalBaseline: {
    label: string;
    respondents: number;
    activeEmployees: number;
    responseRatePct: number;
    avgCsiPct: number;
    csiGe80Pct: number;
  };
}

export default function DashboardClient() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/dashboard")
      .then((r) => r.json())
      .then((d) => {
        setData(d);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-500">
        Memuat ringkasan Dashboard KPI SDM-CUS-002...
      </div>
    );
  }

  const { summary, gates, settings, upcomingDates, mainTasks, provisionalBaseline } = data;
  const nearestDate = upcomingDates[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
              SDM-CUS-002
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
              Bobot 15%
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
              Target {settings.kpi_target_pct || "80"}% Puas
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
              Jul 2026 – Jun 2027
            </span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 mt-2">
            Dashboard Tingkat Kepuasan Kerja Pegawai
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Bidang SDM Yayasan Dar el-Iman • Pengelolaan siklus KPI, progres
            tahapan, gerbang keputusan, dan tindak lanjut.
          </p>
        </div>

        <div className="shrink-0">
          <div
            className={`px-3.5 py-2 rounded-lg border text-xs font-medium ${
              settings.kpi_satisfied_definition
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-amber-50 border-amber-200 text-amber-800"
            }`}
          >
            Status Definisi &quot;Puas&quot;:{" "}
            <span className="font-bold">
              {settings.kpi_satisfied_definition
                ? settings.kpi_satisfied_definition === "PROPORTION"
                  ? `Proporsi CSI ≥ ${settings.kpi_csi_threshold || "-"}`
                  : "Rata-rata CSI"
                : "BELUM DIKUNCI"}
            </span>
          </div>
        </div>
      </div>

      {/* 6 Kartu Ringkas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Progres 10 Tahap</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {summary.progressPct}%
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {summary.completedStages} dari {summary.totalStages} tahap selesai
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Tugas Terlambat</span>
            <Clock className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {summary.overdueTasks}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Tahap melewati tenggat / berstatus terlambat
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Kendala & Risiko Terbuka</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {summary.openRisks}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Memerlukan mitigasi aktif
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Response Rate Survei</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {summary.responseRate}%
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {summary.currentResponded} dari {summary.currentInvited} pegawai{" "}
            {!summary.hasMonitoringData && "(baseline sementara)"}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Status Gerbang Keputusan</span>
            <ShieldAlert className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {summary.gatesFulfilled} / {summary.gatesTotal}
          </p>
          <Link
            href="/gerbang"
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline mt-1"
          >
            Kelola Gerbang A–D <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Tanggal Penting Terdekat</span>
            <Calendar className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="text-lg font-bold text-slate-900 mt-2">
            {nearestDate ? nearestDate.date : "-"}
          </p>
          <p className="text-xs text-slate-500 mt-1 truncate">
            {nearestDate ? nearestDate.label : "Tidak ada tenggat aktif"}
          </p>
        </div>
      </div>

      {/* Baseline Sementara (Hanya-Baca) */}
      <div className="bg-amber-50/70 rounded-xl border-2 border-amber-300 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Info className="w-5 h-5 text-amber-700 shrink-0" />
            <h2 className="text-base font-bold text-slate-900">
              Baseline Sementara Survei Putaran 1 (Hanya-Baca)
            </h2>
          </div>
          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-300 self-start">
            {provisionalBaseline.label}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-lg border border-amber-200 p-3.5">
            <p className="text-xs text-slate-500">Partisipasi Sementara</p>
            <p className="text-xl font-bold text-slate-900 mt-1">
              {provisionalBaseline.respondents} /{" "}
              {provisionalBaseline.activeEmployees}
            </p>
            <p className="text-xs text-amber-800 font-medium mt-0.5">
              Response rate {provisionalBaseline.responseRatePct}% pegawai aktif
            </p>
          </div>
          <div className="bg-white rounded-lg border border-amber-200 p-3.5">
            <p className="text-xs text-slate-500">Rata-rata CSI Sementara</p>
            <p className="text-xl font-bold text-slate-900 mt-1">
              {provisionalBaseline.avgCsiPct.toFixed(1)}%
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Opsi (b) jika menggunakan rata-rata CSI
            </p>
          </div>
          <div className="bg-white rounded-lg border border-amber-200 p-3.5">
            <p className="text-xs text-slate-500">Pegawai dengan CSI ≥ 80</p>
            <p className="text-xl font-bold text-slate-900 mt-1">
              {provisionalBaseline.csiGe80Pct.toFixed(1)}%
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Opsi (a) jika ambang puas ditetapkan CSI ≥ 80
            </p>
          </div>
        </div>
        <p className="text-xs text-slate-600 mt-3">
          Catatan: Angka di atas bersifat indikatif sebelum penutupan survei (9
          Des 2026) dan sebelum penguncian definisi &quot;puas&quot; oleh Kepala
          Bidang SDM dan Ketua Yayasan.
        </p>
      </div>

      {/* Ringkasan Gerbang & Tanggal Penting */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-slate-900">
              Status Gerbang Keputusan (A–D)
            </h2>
            <Link
              href="/gerbang"
              className="text-xs font-medium text-emerald-700 hover:underline"
            >
              Detail Gerbang →
            </Link>
          </div>
          <div className="space-y-2.5">
            {gates.map((g) => {
              const ok = g.status === "TERPENUHI";
              return (
                <div
                  key={g.code}
                  className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50"
                >
                  <div className="flex items-start gap-2.5">
                    {ok ? (
                      <Unlock className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                    ) : (
                      <Lock className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Gerbang {g.code}: {g.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {g.description}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                      ok
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {ok ? "TERPENUHI" : "BELUM"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-slate-900">
              Tanggal Penting & Tahap Terdekat
            </h2>
            <Link
              href="/rencana-kerja"
              className="text-xs font-medium text-emerald-700 hover:underline"
            >
              Lihat Rencana Kerja →
            </Link>
          </div>
          <div className="space-y-2.5">
            {upcomingDates.map((u, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">
                    {u.label}
                  </p>
                  <p className="text-xs text-slate-500">{u.type}</p>
                </div>
                <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-800 shrink-0">
                  {u.date}
                </span>
              </div>
            ))}
          </div>

          {mainTasks.some((t) => t.schedule_warning) && (
            <div className="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
              <span className="font-semibold">Peringatan Jadwal:</span>{" "}
              {mainTasks.find((t) => t.schedule_warning)?.schedule_warning}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
