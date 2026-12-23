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
    avgCsiPct: number | null;
    csiGe80Pct: number | null;
    csiGe80Pct2Dec?: number | null;
    satisfiedCount?: number | null;
    lowerBoundPct?: number | null;
    lowerBoundPct2Dec?: number | null;
    responseQuality?: {
      uniformCount: number;
      uniformPct: number;
      nonUniformTotal: number;
      nonUniformSatisfiedCount: number;
      nonUniformSatisfiedPct: number;
    } | null;
  };
}

export default function DashboardClient() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeBaselineInfo, setActiveBaselineInfo] = useState<
    "participation" | "csi" | null
  >(null);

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
      <div className="ui-card p-6 text-[13px] text-[#64748B]">
        Memuat ringkasan Dashboard KPI SDM-CUS-002...
      </div>
    );
  }

  const { summary, gates, settings, upcomingDates, mainTasks, provisionalBaseline } = data;
  const gateAOk = gates.some((g) => g.code === "A" && g.status === "TERPENUHI");
  const gateDOk = gates.some((g) => g.code === "D" && g.status === "TERPENUHI");
  const isBaselineFinal = gateAOk && gateDOk;
  const csiThreshold = settings?.kpi_csi_threshold || "belum ditetapkan";
  const targetPct = settings?.satisfaction_target_pct || settings?.kpi_target_pct || "belum ditetapkan";
  const surveyCloseDate = settings?.survey_close_date || "belum ditetapkan";
  const satisfiedDefLabel = settings.kpi_satisfied_definition
    ? settings.kpi_satisfied_definition === "PROPORTION"
      ? `Proporsi CSI ≥ ${csiThreshold}`
      : settings.kpi_satisfied_definition === "AVERAGE"
      ? "Rata-rata CSI"
      : settings.kpi_satisfied_definition
    : "BELUM DIKUNCI";
  const nearestDate = upcomingDates[0];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 pb-5 border-b border-[#DCE6EE]">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#4089B8] text-white">
              SDM-CUS-002
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#E5EFF6] text-[#25313D] tabular-nums">
              Bobot 15%
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#E5EFF6] text-[#25313D] tabular-nums">
              Target {settings.kpi_target_pct || "80"}% Puas
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FFFFFF] border border-[#DCE6EE] text-[#64748B] tabular-nums">
              Jul 2026 – Jun 2027
            </span>
          </div>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-tight text-[#25313D]">
            Dashboard Tingkat Kepuasan Kerja Pegawai
          </h1>
          <p className="text-[13px] text-[#64748B] mt-1">
            Bidang SDM Yayasan Dar el-Iman — Pengelolaan siklus KPI, progres tahapan, gerbang keputusan, dan tindak lanjut.
          </p>
        </div>

        <div className="shrink-0">
          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[9px] border text-[12px] font-medium ${
              settings.kpi_satisfied_definition
                ? "bg-[#EEF6F1] border-[#D0E6D9] text-[#39835D]"
                : "bg-[#FAF4E8] border-[#EDE0C2] text-[#B98535]"
            }`}
          >
            <span>Definisi &quot;Puas&quot;:</span>
            <span className="font-semibold">{satisfiedDefLabel}</span>
          </div>
        </div>
      </div>

      {/* 6 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Link
          href="/rencana-kerja"
          className="ui-card p-5 block transition-colors duration-150 hover:border-[#4089B8] group"
        >
          <div className="flex items-center justify-between text-[#64748B] text-[12px] font-medium">
            <span className="group-hover:text-[#25313D] transition-colors">Progres 10 Tahap</span>
            <CheckCircle2 className="w-4 h-4 text-[#64748B] group-hover:text-[#25313D] transition-colors" strokeWidth={1.75} />
          </div>
          <p className="text-[28px] font-semibold text-[#25313D] mt-2 tracking-tight tabular-nums leading-none">
            {summary.progressPct}%
          </p>
          <p className="text-[12px] text-[#64748B] mt-2 tabular-nums">
            {summary.completedStages} dari {summary.totalStages} tahap selesai
          </p>
        </Link>

        <Link
          href="/rencana-kerja"
          className="ui-card p-5 block transition-colors duration-150 hover:border-[#4089B8] group"
        >
          <div className="flex items-center justify-between text-[#64748B] text-[12px] font-medium">
            <span className="group-hover:text-[#25313D] transition-colors">Tugas Terlambat</span>
            <Clock
              className={`w-4 h-4 transition-colors ${
                summary.overdueTasks > 0
                  ? "text-[#C45353]"
                  : "text-[#64748B] group-hover:text-[#25313D]"
              }`}
              strokeWidth={1.75}
            />
          </div>
          <p
            className={`text-[28px] font-semibold mt-2 tracking-tight tabular-nums leading-none ${
              summary.overdueTasks > 0 ? "text-[#C45353]" : "text-[#25313D]"
            }`}
          >
            {summary.overdueTasks}
          </p>
          <p className="text-[12px] text-[#64748B] mt-2">
            Tahap melewati tenggat / berstatus terlambat
          </p>
        </Link>

        <Link
          href="/kendala"
          className="ui-card p-5 block transition-colors duration-150 hover:border-[#4089B8] group"
        >
          <div className="flex items-center justify-between text-[#64748B] text-[12px] font-medium">
            <span className="group-hover:text-[#25313D] transition-colors">Kendala &amp; Risiko Terbuka</span>
            <AlertTriangle
              className={`w-4 h-4 transition-colors ${
                summary.openRisks > 0
                  ? "text-[#B98535]"
                  : "text-[#64748B] group-hover:text-[#25313D]"
              }`}
              strokeWidth={1.75}
            />
          </div>
          <p className="text-[28px] font-semibold text-[#25313D] mt-2 tracking-tight tabular-nums leading-none">
            {summary.openRisks}
          </p>
          <p className="text-[12px] text-[#64748B] mt-2">
            Memerlukan mitigasi aktif
          </p>
        </Link>

        <Link
          href="/monitoring"
          className="ui-card p-5 block transition-colors duration-150 hover:border-[#4089B8] group"
        >
          <div className="flex items-center justify-between text-[#64748B] text-[12px] font-medium">
            <span className="group-hover:text-[#25313D] transition-colors">Response Rate Survei</span>
            <Users className="w-4 h-4 text-[#64748B] group-hover:text-[#25313D] transition-colors" strokeWidth={1.75} />
          </div>
          <p className="text-[28px] font-semibold text-[#25313D] mt-2 tracking-tight tabular-nums leading-none">
            {summary.responseRate}%
          </p>
          <p className="text-[12px] text-[#64748B] mt-2 tabular-nums">
            {summary.currentResponded} dari {summary.currentInvited} pegawai{" "}
            {!summary.hasMonitoringData && "(baseline sementara)"}
          </p>
        </Link>

        <Link
          href="/gerbang"
          className="ui-card p-5 block transition-colors duration-150 hover:border-[#4089B8] group"
        >
          <div className="flex items-center justify-between text-[#64748B] text-[12px] font-medium">
            <span className="group-hover:text-[#25313D] transition-colors">Status Gerbang Keputusan</span>
            <ShieldAlert className="w-4 h-4 text-[#64748B] group-hover:text-[#25313D] transition-colors" strokeWidth={1.75} />
          </div>
          <p className="text-[28px] font-semibold text-[#25313D] mt-2 tracking-tight tabular-nums leading-none">
            {summary.gatesFulfilled} / {summary.gatesTotal}
          </p>
          <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#25313D] group-hover:text-[#64748B] transition-colors mt-2">
            Kelola Gerbang A–D <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>

        <Link
          href="/rencana-kerja"
          className="ui-card p-5 block transition-colors duration-150 hover:border-[#4089B8] group"
        >
          <div className="flex items-center justify-between text-[#64748B] text-[12px] font-medium">
            <span className="group-hover:text-[#25313D] transition-colors">Tanggal Penting Terdekat</span>
            <Calendar className="w-4 h-4 text-[#64748B] group-hover:text-[#25313D] transition-colors" strokeWidth={1.75} />
          </div>
          <p className="text-[22px] font-semibold text-[#25313D] mt-2 tracking-tight tabular-nums leading-tight">
            {nearestDate ? nearestDate.date : "-"}
          </p>
          <p className="text-[12px] text-[#64748B] mt-2 truncate">
            {nearestDate ? nearestDate.label : "Tidak ada tenggat aktif"}
          </p>
        </Link>
      </div>

      {/* Ringkasan Survei Putaran 1 (Hanya-Baca) */}
      <div className="ui-card p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-[#E6EEF5]">
          <div className="flex items-center gap-2">
            <Info
              className={`w-4 h-4 shrink-0 ${
                isBaselineFinal ? "text-[#39835D]" : "text-[#B98535]"
              }`}
              strokeWidth={1.75}
            />
            <h2 className="text-[16px] font-semibold text-[#25313D]">
              {isBaselineFinal
                ? "Ringkasan Resmi Survei Putaran 1 (Hanya-Baca)"
                : "Baseline Sementara Survei Putaran 1 (Hanya-Baca)"}
            </h2>
          </div>
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border self-start ${
              isBaselineFinal
                ? "bg-[#EEF6F1] text-[#39835D] border-[#D0E6D9]"
                : "bg-[#FAF4E8] text-[#B98535] border-[#EDE0C2]"
            }`}
          >
            {provisionalBaseline.label}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <button
            type="button"
            onClick={() =>
              setActiveBaselineInfo((prev) =>
                prev === "participation" ? null : "participation"
              )
            }
            className={`text-left rounded-[10px] border p-4 transition-colors duration-150 cursor-pointer ${
              activeBaselineInfo === "participation"
                ? "bg-[#F3F8FC] border-[#4089B8]"
                : "bg-[#FFFFFF] border-[#DCE6EE] hover:bg-[#F3F8FC]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-medium text-[#64748B]">
                {isBaselineFinal
                  ? "Partisipasi Survei Putaran 1"
                  : "Partisipasi Sementara"}
              </p>
              <span className="text-[11px] font-medium text-[#4089B8] underline underline-offset-2">
                {activeBaselineInfo === "participation"
                  ? "Tutup penjelasan"
                  : "Penjelasan"}
              </span>
            </div>
            <p className="text-[22px] font-semibold text-[#25313D] mt-1.5 tabular-nums">
              {provisionalBaseline.respondents} / {provisionalBaseline.activeEmployees}
            </p>
            <p className="text-[12px] text-[#64748B] mt-1 tabular-nums">
              Response rate <span className="font-medium text-[#25313D]">{provisionalBaseline.responseRatePct}%</span> pegawai aktif
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveBaselineInfo((prev) => (prev === "csi" ? null : "csi"))
            }
            className={`text-left rounded-[10px] border p-4 transition-colors duration-150 cursor-pointer ${
              activeBaselineInfo === "csi"
                ? "bg-[#F3F8FC] border-[#4089B8]"
                : "bg-[#FFFFFF] border-[#DCE6EE] hover:bg-[#F3F8FC]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-medium text-[#64748B]">
                Pegawai dengan CSI ≥ {csiThreshold}
              </p>
              <span className="text-[11px] font-medium text-[#4089B8] underline underline-offset-2">
                {activeBaselineInfo === "csi"
                  ? "Tutup penjelasan"
                  : "Penjelasan"}
              </span>
            </div>
            <p className="text-[22px] font-semibold text-[#25313D] mt-1.5 tabular-nums">
              {provisionalBaseline.csiGe80Pct !== null
                ? `${provisionalBaseline.csiGe80Pct.toFixed(1)}%`
                : "belum tersedia"}
            </p>
            <p className="text-[12px] text-[#64748B] mt-1">
              Standar puas ditetapkan CSI ≥ {csiThreshold}
              {provisionalBaseline.lowerBoundPct !== null &&
                provisionalBaseline.lowerBoundPct !== undefined && (
                  <>
                    {" "}
                    · Batas bawah{" "}
                    <span className="font-medium text-[#25313D] tabular-nums">
                      {provisionalBaseline.lowerBoundPct.toFixed(1)}%
                    </span>
                  </>
                )}
            </p>
            {provisionalBaseline.responseQuality && (
              <p className="text-[11px] text-[#64748B] mt-1.5 tabular-nums">
                Sensitivitas kualitas: {provisionalBaseline.responseQuality.uniformCount} dari{" "}
                {provisionalBaseline.respondents} ({provisionalBaseline.responseQuality.uniformPct}%)
                jawaban seragam; tanpa kelompok ini{" "}
                {provisionalBaseline.responseQuality.nonUniformSatisfiedCount}/
                {provisionalBaseline.responseQuality.nonUniformTotal} (
                {provisionalBaseline.responseQuality.nonUniformSatisfiedPct}%)
              </p>
            )}
          </button>
        </div>

        {activeBaselineInfo === "participation" && (
          <div className="mt-4 rounded-[10px] border border-[#DCE6EE] bg-[#F3F8FC] p-4 text-[12px] text-[#64748B] space-y-1.5 leading-relaxed">
            <p className="font-semibold text-[#25313D]">
              {isBaselineFinal
                ? "Penjelasan Partisipasi Survei"
                : "Penjelasan Partisipasi Sementara"}{" "}
              ({provisionalBaseline.respondents} /{" "}
              {provisionalBaseline.activeEmployees} ={" "}
              {provisionalBaseline.responseRatePct}%)
            </p>
            <p>
              <strong className="text-[#25313D] font-medium">Rumus:</strong>{" "}
              <span className="font-medium text-[#25313D]">
                Response Rate = (Jumlah Responden ÷ Total Pegawai Aktif) × 100%
              </span>
              . Angka ini mengukur tingkat keterwakilan seluruh pegawai aktif yang sudah mengisi survei.
            </p>
            <p>
              <strong className="text-[#25313D] font-medium">Makna &amp; Tindak Lanjut:</strong> Tingkat partisipasi{" "}
              <strong className="text-[#25313D]">{provisionalBaseline.responseRatePct}%</strong>{" "}
              {Number.isFinite(Number(targetPct))
                ? provisionalBaseline.responseRatePct >= Number(targetPct)
                  ? `sudah melampaui target minimal ${targetPct}%, sehingga hasil survei sangat representatif.`
                  : `masih di bawah target minimal ${targetPct}%, sehingga perlu pengingat ke unit yang partisipasinya rendah.`
                : "target response rate belum ditetapkan."}{" "}
              Sisa{" "}
              <strong className="text-[#25313D]">
                {provisionalBaseline.activeEmployees - provisionalBaseline.respondents}{" "}
                pegawai
              </strong>{" "}
              yang belum mengisi dapat dipantau per unit melalui menu{" "}
              <Link
                href="/monitoring"
                className="text-[#25313D] font-medium underline underline-offset-2"
              >
                Monitoring Survei
              </Link>
              .
            </p>
          </div>
        )}

        {activeBaselineInfo === "csi" && provisionalBaseline.csiGe80Pct !== null && (
          <div className="mt-4 rounded-[10px] border border-[#DCE6EE] bg-[#F3F8FC] p-4 text-[12px] text-[#64748B] space-y-1.5 leading-relaxed">
            <p className="font-semibold text-[#25313D]">
              Penjelasan Hasil CSI ≥ {csiThreshold} ({provisionalBaseline.csiGe80Pct.toFixed(1)}%)
            </p>
            <p>
              <strong className="text-[#25313D] font-medium">Rumus &amp; Arti Angka:</strong> Skor setiap responden (skala 1–5) dikonversi ke indeks 0–100% (
              <span className="font-medium text-[#25313D]">
                CSI = (Skor Rata-rata ÷ 5) × 100%
              </span>
              ). Angka{" "}
              <strong className="text-[#25313D]">{provisionalBaseline.csiGe80Pct.toFixed(1)}%</strong>{" "}
              menunjukkan proporsi pegawai yang skor pribadinya mencapai ambang batas minimal{" "}
              <strong className="text-[#25313D]">80</strong> (setara skala ≥ 4,00 dari 5).
            </p>
            <p>
              <strong className="text-[#25313D] font-medium">Makna &amp; Tindak Lanjut:</strong> Metode ini berbasis pemerataan (<em>headcount</em>), sehingga memastikan mayoritas individu benar-benar puas dan tidak tertutup skor tinggi dari sebagian kecil responden. Kelompok pegawai di bawah ambang 80 (
              <strong className="text-[#25313D]">
                {(100 - provisionalBaseline.csiGe80Pct).toFixed(1)}%
              </strong>
              ) menjadi fokus penggalian akar masalah pada FGD per level jabatan dan program perbaikan di menu{" "}
              <Link
                href="/hasil"
                className="text-[#25313D] font-medium underline underline-offset-2"
              >
                Hasil &amp; Tindak Lanjut
              </Link>
              .
            </p>
          </div>
        )}

        <p className="text-[11px] text-[#64748B] mt-4">
          {isBaselineFinal
            ? `Catatan: Angka di atas merupakan data resmi Survei Putaran 1 setelah penutupan survei (${surveyCloseDate}) dan penguncian definisi "puas" (${satisfiedDefLabel}).`
            : `Catatan: Angka di atas bersifat indikatif sebelum penutupan survei (${surveyCloseDate}) dan sebelum penguncian definisi "puas" oleh Kepala Bidang SDM dan Ketua Yayasan.`}
        </p>
      </div>

      {/* Ringkasan Gerbang & Tanggal Penting */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="ui-card p-5">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#E6EEF5]">
            <h2 className="text-[16px] font-semibold text-[#25313D]">
              Status Gerbang Keputusan (A–D)
            </h2>
            <Link
              href="/gerbang"
              className="text-[12px] font-medium text-[#64748B] hover:text-[#25313D] transition-colors"
            >
              Detail Gerbang →
            </Link>
          </div>
          <div className="divide-y divide-[#E6EEF5]">
            {gates.map((g) => {
              const ok = g.status === "TERPENUHI";
              return (
                <div
                  key={g.code}
                  className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {ok ? (
                      <Unlock className="w-4 h-4 text-[#39835D] mt-0.5 shrink-0" strokeWidth={1.75} />
                    ) : (
                      <Lock className="w-4 h-4 text-[#B98535] mt-0.5 shrink-0" strokeWidth={1.75} />
                    )}
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[#25313D]">
                        Gerbang {g.code}: {g.title}
                      </p>
                      <p className="text-[12px] text-[#64748B] mt-0.5 leading-relaxed">
                        {g.description}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                      ok
                        ? "bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9]"
                        : "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]"
                    }`}
                  >
                    {ok ? "TERPENUHI" : "BELUM"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="ui-card p-5">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#E6EEF5]">
            <h2 className="text-[16px] font-semibold text-[#25313D]">
              Tanggal Penting &amp; Tahap Terdekat
            </h2>
            <Link
              href="/rencana-kerja"
              className="text-[12px] font-medium text-[#64748B] hover:text-[#25313D] transition-colors"
            >
              Lihat Rencana Kerja →
            </Link>
          </div>
          <div className="divide-y divide-[#E6EEF5]">
            {upcomingDates.map((u, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[#25313D] truncate">
                    {u.label}
                  </p>
                  <p className="text-[12px] text-[#64748B]">{u.type}</p>
                </div>
                <span className="px-2.5 py-1 rounded-[6px] text-[12px] font-medium bg-[#F3F8FC] border border-[#DCE6EE] text-[#25313D] shrink-0 tabular-nums">
                  {u.date}
                </span>
              </div>
            ))}
          </div>

          {mainTasks.some((t) => t.schedule_warning) && (
            <div className="mt-4 p-3 rounded-[10px] bg-[#FAF4E8] border border-[#EDE0C2] text-[12px] text-[#B98535] space-y-1">
              {Array.from(
                new Set(
                  mainTasks
                    .map((t) => t.schedule_warning)
                    .filter((w): w is string => Boolean(w))
                )
              ).map((warning, idx) => (
                <p key={idx}>
                  <span className="font-semibold">Peringatan Jadwal:</span> {warning}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
