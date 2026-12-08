"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ClientUser } from "./AppShell";
import {
  ClipboardList,
  Lock,
  Plus,
  AlertTriangle,
  ArrowRight,
  Upload,
} from "lucide-react";

const DIMENSIONS = [
  "Organisasi",
  "Pekerjaan",
  "Pengembangan Diri & Karir",
  "Lingkungan Kerja",
  "Benefit & Kompensasi",
  "Komitmen & Nilai Perusahaan",
];

interface AggregateRow {
  id: number;
  round: string;
  unit_id?: number | null;
  unit_name: string | null;
  job_level: string | null;
  dimension: string;
  respondent_count: number;
  avg_csi: number | null;
  satisfied_pct: number | null;
  enps_promoter_pct?: number | null;
  enps_passive_pct?: number | null;
  enps_detractor_pct?: number | null;
  suppressed: boolean;
  suppression_label: string | null;
}

function getAspectRecommendation(dimension: string, avgCsi: number | null): string {
  const score = avgCsi ?? 0;
  const d = dimension.toLowerCase();
  if (d.includes("benefit") || d.includes("kompensasi")) {
    return score < 80
      ? "Prioritaskan audit skema pengupahan & transparansi komponen gaji/tunjangan (Q20–Q22), serta kaji benefit non-tunai yang realistis."
      : "Pertahankan ketepatan pembayaran dan komunikasi skema benefit secara berkala.";
  }
  if (d.includes("lingkungan")) {
    return score < 80
      ? "Inventarisasi kebutuhan sarana fisik unit (AC, meja kerja, perangkat IT/Wi-Fi) dan samakan sosialisasi aturan antarunit (Q16–Q19)."
      : "Jaga kenyamanan fisik ruang kerja dan keharmonisan kerja sama tim.";
  }
  if (d.includes("pengembangan") || d.includes("karir")) {
    return score < 80
      ? "Susun pelatihan terstruktur sesuai bidang tugas, jadwalkan umpan balik berkala, dan perjelas kriteria promosi/pegawai tetap (Q11–Q15)."
      : "Lanjutkan program pelatihan berjenjang dan coaching berkala.";
  }
  if (d.includes("komitmen") || d.includes("nilai")) {
    return score < 80
      ? "Perkuat keteladanan nilai P.I.N.T.A.R dan tindak lanjut nyata atas aspirasi pegawai agar optimisme terjaga (Q23–Q25)."
      : "Pertahankan budaya Islami, ukhuwah, dan keteladanan nilai Yayasan.";
  }
  if (d.includes("pekerjaan")) {
    return score < 80
      ? "Tinjau ulang pemerataan beban tugas & administrasi guru, serta pastikan kecukupan bahan/alat kerja (Q5–Q10)."
      : "Pertahankan kejelasan ekspektasi kerja dan ruang kreativitas pegawai.";
  }
  return score < 80
    ? "Perkuat komunikasi dua arah pimpinan-pegawai dan pengakuan atas kontribusi unit (Q1–Q4)."
    : "Pertahankan kekuatan budaya organisasi & kebanggaan pegawai terhadap Yayasan.";
}

interface IssueRow {
  id: number;
  problem_statement: string;
  evidence: string | null;
  root_cause: string | null;
  is_hypothesis: number;
  impact_score: number;
  urgency_score: number;
  cost_score: number;
  risk_score: number;
  feasibility_score: number;
  priority_level: string;
  intervention_plan: string | null;
  pic: string | null;
  schedule: string | null;
  estimated_cost: number | null;
  output_target: string | null;
  outcome_indicator: string | null;
  eval_method: string | null;
  status: string;
  fgd_session_ids: number[];
}

export default function HasilClient({ user }: { user: ClientUser }) {
  const [locked, setLocked] = useState(true);
  const [lockMessage, setLockMessage] = useState("");
  const [threshold, setThreshold] = useState(5);
  const [results, setResults] = useState<AggregateRow[]>([]);
  const [issues, setIssues] = useState<IssueRow[]>([]);
  const [units, setUnits] = useState<Array<{ id: number; name: string }>>([]);
  const [fgdSessions, setFgdSessions] = useState<
    Array<{ id: number; session_date: string; group_name: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");

  // Form tambah hasil agregat
  const [showImport, setShowImport] = useState(false);
  const [impRound, setImpRound] = useState("P1");
  const [impDim, setImpDim] = useState(DIMENSIONS[0]);
  const [impUnitId, setImpUnitId] = useState("");
  const [impLevel, setImpLevel] = useState("");
  const [impCount, setImpCount] = useState("10");
  const [impCsi, setImpCsi] = useState("79.0");
  const [impSat, setImpSat] = useState("66.4");

  // Form tambah masalah prioritas
  const [showAddIssue, setShowAddIssue] = useState(false);
  const [prob, setProb] = useState("");
  const [evidence, setEvidence] = useState("");
  const [rootCause, setRootCause] = useState("");
  const [isHypothesis, setIsHypothesis] = useState(true);
  const [priorityLevel, setPriorityLevel] = useState("TINGGI");
  const [impact, setImpact] = useState(4);
  const [urgency, setUrgency] = useState(4);
  const [costScore, setCostScore] = useState(3);
  const [riskScore, setRiskScore] = useState(3);
  const [feasibility, setFeasibility] = useState(4);
  const [intervention, setIntervention] = useState("");
  const [pic, setPic] = useState("Kabag Legal & Personalia");
  const [schedule, setSchedule] = useState("Des 2026 – Feb 2027");
  const [estCost, setEstCost] = useState("");
  const [outputTarget, setOutputTarget] = useState("");
  const [outcomeInd, setOutcomeInd] = useState("");
  const [evalMethod, setEvalMethod] = useState("");

  const canEdit = user.role !== "PIMPINAN" && user.role !== "VISITOR";

  async function loadData() {
    setLoading(true);
    const res = await fetch("/api/results");
    if (res.ok) {
      const data = await res.json();
      setLocked(Boolean(data.locked));
      setLockMessage(data.lockMessage || "");
      setThreshold(data.threshold || 5);
      setResults(data.results || []);
      setIssues(data.issues || []);
      setUnits(data.units || []);
      setFgdSessions(data.fgdSessions || []);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleSimakImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg("");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("round", "P1");
    const res = await fetch("/api/simak-import", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    if (res.ok) {
      setMsg(
        `Berhasil mengimpor data SIMAK (${file.name}): ${data.totalRespondents} responden dari ${data.totalUnits} unit kerja (rata-rata CSI ${data.avgCsiOverall}%).`
      );
      loadData();
    } else {
      setMsg(data.error || "Gagal mengimpor berkas SIMAK.");
    }
    e.target.value = "";
  }

  async function handleAddResult(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const res = await fetch("/api/results", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "import_results",
        rows: [
          {
            round: impRound,
            dimension: impDim,
            unit_id: impUnitId ? Number(impUnitId) : null,
            job_level: impLevel || null,
            respondent_count: Number(impCount),
            avg_csi: impCsi,
            satisfied_pct: impSat,
          },
        ],
      }),
    });
    if (res.ok) {
      setMsg("Hasil agregat berhasil ditambahkan.");
      setShowImport(false);
      loadData();
    }
  }

  async function handleAddIssue(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const res = await fetch("/api/results", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        problem_statement: prob,
        evidence,
        root_cause: rootCause,
        is_hypothesis: isHypothesis,
        priority_level: priorityLevel,
        impact_score: impact,
        urgency_score: urgency,
        cost_score: costScore,
        risk_score: riskScore,
        feasibility_score: feasibility,
        intervention_plan: intervention,
        pic,
        schedule,
        estimated_cost: estCost ? Number(estCost) : null,
        output_target: outputTarget,
        outcome_indicator: outcomeInd,
        eval_method: evalMethod,
      }),
    });
    if (res.ok) {
      setShowAddIssue(false);
      setProb("");
      setEvidence("");
      setRootCause("");
      setIntervention("");
      setMsg("Masalah Prioritas berhasil ditambahkan.");
      loadData();
    }
  }

  if (loading) {
    return (
      <div className="p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-500">
        Memeriksa status gerbang dan hasil evaluasi...
      </div>
    );
  }

  if (locked) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <ClipboardList className="w-5 h-5 text-emerald-700" />
          Hasil & Tindak Lanjut Evaluasi
        </h1>
        <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-6 text-center space-y-3">
          <Lock className="w-10 h-10 text-amber-700 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">{lockMessage}</h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Sesuai aturan tata kelola KPI SDM-CUS-002, halaman hasil dan tindak
            lanjut evaluasi hanya dapat dibuka setelah Gerbang A (Definisi KPI),
            Gerbang B (Instrumen Terverifikasi), dan Gerbang D (Survei Putaran 1
            Ditutup) terpenuhi.
          </p>
          <Link
            href="/gerbang"
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg"
          >
            Buka Gerbang Keputusan <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-emerald-700" />
            Hasil & Tindak Lanjut Evaluasi
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Skor agregat 6 dimensi (ambang minimum n ≥ {threshold}) dan daftar
            Masalah Prioritas beserta intervensi.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-700 text-white rounded-lg hover:bg-blue-800 cursor-pointer">
              <Upload className="w-4 h-4" /> Impor Excel / CSV SIMAK
              <input
                type="file"
                accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                onChange={handleSimakImport}
                className="hidden"
              />
            </label>
            <button
              onClick={() => setShowImport(!showImport)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Input Hasil Agregat
            </button>
            <button
              onClick={() => setShowAddIssue(!showAddIssue)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tambah Masalah Prioritas
            </button>
          </div>
        )}
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {msg}
        </div>
      )}

      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>
          Perhatian Metodologis: Apabila <em>response rate</em> masih rendah,
          hasil harus diberi label{" "}
          <strong>&quot;swapilih/tidak mewakili seluruh pegawai&quot;</strong>.
          Data per unit/level dengan n &lt; {threshold} disembunyikan otomatis.
        </span>
      </div>

      {showImport && canEdit && (
        <form
          onSubmit={handleAddResult}
          className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
        >
          <select
            value={impRound}
            onChange={(e) => setImpRound(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="P1">Putaran 1 (P1)</option>
            <option value="P2">Putaran 2 (P2)</option>
          </select>
          <select
            value={impDim}
            onChange={(e) => setImpDim(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            {DIMENSIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            value={impUnitId}
            onChange={(e) => setImpUnitId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Agregat Seluruh Yayasan</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Level Jabatan (opsional)"
            value={impLevel}
            onChange={(e) => setImpLevel(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="number"
            required
            placeholder="Jumlah Responden (n)"
            value={impCount}
            onChange={(e) => setImpCount(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="number"
            step="0.1"
            placeholder="Rata-rata CSI (%)"
            value={impCsi}
            onChange={(e) => setImpCsi(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="number"
            step="0.1"
            placeholder="% Pegawai Puas"
            value={impSat}
            onChange={(e) => setImpSat(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
            >
              Simpan Hasil
            </button>
          </div>
        </form>
      )}

      {/* Data Global Yayasan per Aspek (Urut Terendah -> Tertinggi) + eNPS + Saran */}
      {(() => {
        const globalAspects = results
          .filter((r) => !r.unit_name && !r.job_level)
          .sort((a, b) => (a.avg_csi ?? 999) - (b.avg_csi ?? 999));
        const sampleWithEnps = globalAspects.find(
          (r) => r.enps_promoter_pct !== null && r.enps_promoter_pct !== undefined
        );
        const enpsScore = sampleWithEnps
          ? Number(
              (
                Number(sampleWithEnps.enps_promoter_pct || 0) -
                Number(sampleWithEnps.enps_detractor_pct || 0)
              ).toFixed(1)
            )
          : null;

        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Ringkasan Global Yayasan per Aspek (Terendah ke Tertinggi)
                </h2>
                <p className="text-xs text-slate-500">
                  Peringkat otomatis dari aspek dengan skor terendah hingga
                  tertinggi beserta saran tindak lanjut awal.
                </p>
              </div>
              {sampleWithEnps && (
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                    eNPS: {enpsScore !== null && enpsScore > 0 ? `+${enpsScore}` : enpsScore}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700">
                    Promoter {sampleWithEnps.enps_promoter_pct}% • Pasif{" "}
                    {sampleWithEnps.enps_passive_pct}% • Detractor{" "}
                    {sampleWithEnps.enps_detractor_pct}%
                  </span>
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">No</th>
                    <th className="py-2.5 px-3">Aspek / Dimensi</th>
                    <th className="py-2.5 px-3">n</th>
                    <th className="py-2.5 px-3">Rata-Rata CSI</th>
                    <th className="py-2.5 px-3">Skala 1–5</th>
                    <th className="py-2.5 px-3">% Puas</th>
                    <th className="py-2.5 px-3">Saran Tindak Lanjut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {globalAspects.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-4 px-3 text-center text-xs text-slate-500"
                      >
                        Belum ada data global per aspek yang diimpor.
                      </td>
                    </tr>
                  ) : (
                    globalAspects.map((r, idx) => {
                      const scale15 =
                        r.avg_csi !== null
                          ? ((r.avg_csi / 100) * 5).toFixed(2)
                          : "-";
                      const isPriority = idx < 2 || (r.avg_csi ?? 0) < 77;
                      return (
                        <tr key={r.id}>
                          <td className="py-2.5 px-3 text-xs font-bold text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">
                            {r.dimension}
                            {isPriority && (
                              <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                                PRIORITAS
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-xs">
                            {r.respondent_count}
                          </td>
                          <td className="py-2.5 px-3 font-bold">
                            {r.avg_csi !== null ? `${r.avg_csi}%` : "-"}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600">
                            {scale15}
                          </td>
                          <td className="py-2.5 px-3 font-semibold">
                            {r.satisfied_pct !== null
                              ? `${r.satisfied_pct}%`
                              : "-"}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-700 min-w-[260px]">
                            {getAspectRecommendation(r.dimension, r.avg_csi)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Tabel Hasil Agregat per Unit/Level */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Skor Agregat per Unit / Level (Ambang Kerahasiaan n ≥ {threshold})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Putaran</th>
                <th className="py-2.5 px-3">Dimensi</th>
                <th className="py-2.5 px-3">Unit / Level</th>
                <th className="py-2.5 px-3">n</th>
                <th className="py-2.5 px-3">Rata-rata CSI</th>
                <th className="py-2.5 px-3">% Puas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {results.filter((r) => r.unit_name || r.job_level).length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-4 px-3 text-center text-xs text-slate-500"
                  >
                    Belum ada data per unit/level yang diimpor.
                  </td>
                </tr>
              ) : (
                results
                  .filter((r) => r.unit_name || r.job_level)
                  .sort((a, b) => (a.avg_csi ?? 999) - (b.avg_csi ?? 999))
                  .map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-3 font-semibold text-xs">
                      {r.round}
                    </td>
                    <td className="py-2.5 px-3 font-medium">{r.dimension}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">
                      {r.unit_name || "Seluruh Yayasan"}
                      {r.job_level ? ` • ${r.job_level}` : ""}
                    </td>
                    <td className="py-2.5 px-3 text-xs">{r.respondent_count}</td>
                    {r.suppressed ? (
                      <td
                        colSpan={2}
                        className="py-2.5 px-3 text-xs font-semibold text-amber-800 bg-amber-50"
                      >
                        {r.suppression_label}
                      </td>
                    ) : (
                      <>
                        <td className="py-2.5 px-3 font-semibold">
                          {r.avg_csi !== null ? `${r.avg_csi}%` : "-"}
                        </td>
                        <td className="py-2.5 px-3 font-semibold">
                          {r.satisfied_pct !== null ? `${r.satisfied_pct}%` : "-"}
                        </td>
                      </>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Form Tambah Masalah Prioritas */}
      {showAddIssue && canEdit && (
        <form
          onSubmit={handleAddIssue}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
        >
          <h2 className="text-sm font-bold text-slate-900">
            Tambah Masalah Prioritas & Rencana Intervensi
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Pernyataan Masalah"
              value={prob}
              onChange={(e) => setProb(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              placeholder="Bukti Pendukung (data survei / FGD)"
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              placeholder="Akar Masalah / Hipotesis"
              value={rootCause}
              onChange={(e) => setRootCause(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex items-center gap-4 px-3 py-2 border border-slate-300 rounded-lg text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isHypothesis}
                  onChange={(e) => setIsHypothesis(e.target.checked)}
                />
                Masih berupa Hipotesis (belum terverifikasi)
              </label>
            </div>
            <input
              type="text"
              placeholder="Rencana Intervensi / Quick Win"
              value={intervention}
              onChange={(e) => setIntervention(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="PIC"
                value={pic}
                onChange={(e) => setPic(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <select
                value={priorityLevel}
                onChange={(e) => setPriorityLevel(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="TINGGI">Prioritas TINGGI</option>
                <option value="SEDANG">Prioritas SEDANG</option>
                <option value="RENDAH">Prioritas RENDAH</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Jadwal Pelaksanaan"
              value={schedule}
              onChange={(e) => setSchedule(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              placeholder="Estimasi Biaya (Rp)"
              value={estCost}
              onChange={(e) => setEstCost(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              placeholder="Output yang Diharapkan"
              value={outputTarget}
              onChange={(e) => setOutputTarget(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              placeholder="Indikator Hasil & Metode Evaluasi"
              value={`${outcomeInd}${evalMethod ? ` (${evalMethod})` : ""}`}
              onChange={(e) => {
                setOutcomeInd(e.target.value);
                setEvalMethod("Pulse survey & FGD");
              }}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-5 gap-2 text-xs">
            <label>
              Dampak (1-5)
              <input
                type="number"
                min={1}
                max={5}
                value={impact}
                onChange={(e) => setImpact(Number(e.target.value))}
                className="w-full mt-1 px-2 py-1 border border-slate-300 rounded"
              />
            </label>
            <label>
              Urgensi (1-5)
              <input
                type="number"
                min={1}
                max={5}
                value={urgency}
                onChange={(e) => setUrgency(Number(e.target.value))}
                className="w-full mt-1 px-2 py-1 border border-slate-300 rounded"
              />
            </label>
            <label>
              Biaya (1-5)
              <input
                type="number"
                min={1}
                max={5}
                value={costScore}
                onChange={(e) => setCostScore(Number(e.target.value))}
                className="w-full mt-1 px-2 py-1 border border-slate-300 rounded"
              />
            </label>
            <label>
              Risiko (1-5)
              <input
                type="number"
                min={1}
                max={5}
                value={riskScore}
                onChange={(e) => setRiskScore(Number(e.target.value))}
                className="w-full mt-1 px-2 py-1 border border-slate-300 rounded"
              />
            </label>
            <label>
              Kelayakan (1-5)
              <input
                type="number"
                min={1}
                max={5}
                value={feasibility}
                onChange={(e) => setFeasibility(Number(e.target.value))}
                className="w-full mt-1 px-2 py-1 border border-slate-300 rounded"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddIssue(false)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer"
            >
              Simpan Masalah Prioritas
            </button>
          </div>
        </form>
      )}

      {/* Daftar Masalah Prioritas */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Daftar Masalah Prioritas & Rencana Intervensi ({issues.length})
          </h2>
          {fgdSessions.length > 0 && (
            <span className="text-xs text-slate-500">
              Tersedia {fgdSessions.length} sesi FGD
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Masalah & Bukti</th>
                <th className="py-2.5 px-3">Akar Masalah / Hipotesis</th>
                <th className="py-2.5 px-3">Prioritas (D/U/B/R/K)</th>
                <th className="py-2.5 px-3">Intervensi & PIC</th>
                <th className="py-2.5 px-3">Output & Indikator</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {issues.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-4 px-3 text-center text-xs text-slate-500"
                  >
                    Belum ada Masalah Prioritas yang dicatat.
                  </td>
                </tr>
              ) : (
                issues.map((iss) => (
                  <tr key={iss.id}>
                    <td className="py-2.5 px-3 min-w-[200px]">
                      <p className="font-semibold text-slate-900">
                        {iss.problem_statement}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Bukti: {iss.evidence || "-"}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <span
                        className={`inline-block mb-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          iss.is_hypothesis
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {iss.is_hypothesis ? "HIPOTESIS" : "TERVERIFIKASI"}
                      </span>
                      <p className="text-slate-700">{iss.root_cause || "-"}</p>
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <span className="font-bold">{iss.priority_level}</span>
                      <div className="text-slate-500">
                        {iss.impact_score}/{iss.urgency_score}/{iss.cost_score}/
                        {iss.risk_score}/{iss.feasibility_score}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <p className="font-medium text-slate-800">
                        {iss.intervention_plan || "-"}
                      </p>
                      <p className="text-slate-500">
                        {iss.pic} • {iss.schedule}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">
                      <div>Output: {iss.output_target || "-"}</div>
                      <div>Indikator: {iss.outcome_indicator || "-"}</div>
                    </td>
                    <td className="py-2.5 px-3 text-xs font-semibold">
                      {iss.status}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
