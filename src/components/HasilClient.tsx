"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ClientUser } from "./AppShell";
import {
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
  golongan?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  dependencies?: string | null;
  renstra_ref?: string | null;
  action_track?: string | null;
  priority_label?: string | null;
  status: string;
  fgd_session_ids: number[];
}

export default function HasilClient({ user }: { user: ClientUser }) {
  const [locked, setLocked] = useState(true);
  const [lockMessage, setLockMessage] = useState("");
  const [threshold, setThreshold] = useState(5);
  const [suppressionNotice, setSuppressionNotice] = useState<string | null>(null);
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

  // Form tambah / edit masalah prioritas
  const [showAddIssue, setShowAddIssue] = useState(false);
  const [editingIssueId, setEditingIssueId] = useState<number | null>(null);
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
  const [pic, setPic] = useState("");
  const [schedule, setSchedule] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [dependencies, setDependencies] = useState("");
  const [renstraRef, setRenstraRef] = useState("");
  const [golongan, setGolongan] = useState("B");
  const [actionTrack, setActionTrack] = useState("PRA_P2");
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
      setSuppressionNotice(data.suppressionNotice || null);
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

  function startEditIssue(iss: IssueRow) {
    setEditingIssueId(iss.id);
    setShowAddIssue(true);
    setProb(iss.problem_statement || "");
    setEvidence(iss.evidence || "");
    setRootCause(iss.root_cause || "");
    setIsHypothesis(Boolean(iss.is_hypothesis));
    setPriorityLevel(iss.priority_level || "TINGGI");
    setImpact(Number(iss.impact_score || 3));
    setUrgency(Number(iss.urgency_score || 3));
    setCostScore(Number(iss.cost_score || 3));
    setRiskScore(Number(iss.risk_score || 3));
    setFeasibility(Number(iss.feasibility_score || 3));
    setIntervention(iss.intervention_plan || "");
    setPic(iss.pic || "");
    setSchedule(iss.schedule || "");
    setStartDate(iss.start_date || "");
    setEndDate(iss.end_date || "");
    setDependencies(iss.dependencies || "");
    setRenstraRef(iss.renstra_ref || "");
    setGolongan(iss.golongan || "B");
    setActionTrack(iss.action_track || "PRA_P2");
    setEstCost(iss.estimated_cost !== null && iss.estimated_cost !== undefined ? String(iss.estimated_cost) : "");
    setOutputTarget(iss.output_target || "");
    setOutcomeInd(iss.outcome_indicator || "");
    setEvalMethod(iss.eval_method || "");
  }

  async function handleAddIssue(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const isEdit = editingIssueId !== null;
    const res = await fetch("/api/results", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(isEdit ? { id: editingIssueId } : {}),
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
        pic: pic || null,
        schedule: schedule || null,
        start_date: startDate || null,
        end_date: endDate || null,
        dependencies: dependencies || null,
        renstra_ref: renstraRef || null,
        golongan,
        action_track: actionTrack,
        estimated_cost: estCost ? Number(estCost) : null,
        output_target: outputTarget,
        outcome_indicator: outcomeInd,
        eval_method: evalMethod,
      }),
    });
    if (res.ok) {
      setShowAddIssue(false);
      setEditingIssueId(null);
      setProb("");
      setEvidence("");
      setRootCause("");
      setIntervention("");
      setPic("");
      setSchedule("");
      setStartDate("");
      setEndDate("");
      setDependencies("");
      setRenstraRef("");
      setEstCost("");
      setOutputTarget("");
      setOutcomeInd("");
      setEvalMethod("");
      setMsg(
        isEdit
          ? "Masalah Prioritas berhasil diperbarui."
          : "Masalah Prioritas berhasil ditambahkan."
      );
      loadData();
    }
  }

  if (loading) {
    return (
      <div className="ui-card p-6 text-[13px] text-[#737373]">
        Memeriksa status gerbang dan hasil evaluasi...
      </div>
    );
  }

  if (locked) {
    return (
      <div className="space-y-6">
        <div className="pb-5 border-b border-[#E7E7E5]">
          <h1 className="text-[24px] font-semibold tracking-tight text-[#191919]">
            Hasil &amp; Tindak Lanjut Evaluasi
          </h1>
        </div>
        <div className="ui-card p-8 text-center space-y-3 max-w-xl mx-auto">
          <Lock className="w-8 h-8 text-[#B98535] mx-auto" strokeWidth={1.75} />
          <h2 className="text-[16px] font-semibold text-[#191919]">{lockMessage}</h2>
          <p className="text-[13px] text-[#737373] leading-relaxed">
            Sesuai aturan tata kelola KPI SDM-CUS-002, halaman hasil dan tindak lanjut evaluasi hanya dapat dibuka setelah Gerbang A (Definisi KPI), Gerbang B (Instrumen Terverifikasi), dan Gerbang D (Survei Putaran 1 Ditutup) terpenuhi.
          </p>
          <div className="pt-2">
            <Link
              href="/gerbang"
              className="ui-btn-primary px-4 py-2 text-[13px]"
            >
              Buka Gerbang Keputusan <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#E7E7E5]">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#191919]">
            Hasil &amp; Tindak Lanjut Evaluasi
          </h1>
          <p className="text-[13px] text-[#737373] mt-1 tabular-nums">
            Skor agregat 6 dimensi (ambang minimum n ≥ {threshold}) dan daftar Masalah Prioritas beserta intervensi.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <label className="ui-btn-secondary px-3 py-1.5 text-[12px]">
              <Upload className="w-3.5 h-3.5" strokeWidth={1.75} /> Impor Excel / CSV SIMAK
              <input
                type="file"
                accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                onChange={handleSimakImport}
                className="hidden"
              />
            </label>
            <button
              onClick={() => setShowImport(!showImport)}
              className="ui-btn-secondary px-3 py-1.5 text-[12px]"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} /> Input Hasil Agregat
            </button>
            <button
              onClick={() => setShowAddIssue(!showAddIssue)}
              className="ui-btn-primary px-3 py-1.5 text-[12px]"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} /> Tambah Masalah Prioritas
            </button>
          </div>
        )}
      </div>

      {msg && (
        <div className="p-3 rounded-[8px] bg-[#EEF6F1] border border-[#D0E6D9] text-[12px] text-[#39835D] font-medium">
          {msg}
        </div>
      )}

      <div className="p-3.5 rounded-[8px] bg-[#FAF4E8] border border-[#EDE0C2] text-[12px] text-[#B98535] flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
        <span>
          Perhatian Metodologis: Apabila <em>response rate</em> masih rendah, hasil harus diberi label{" "}
          <strong className="font-semibold">&quot;swapilih/tidak mewakili seluruh pegawai&quot;</strong>. Data per unit/level dengan n &lt; {threshold} disembunyikan otomatis.
        </span>
      </div>

      {showImport && canEdit && (
        <form
          onSubmit={handleAddResult}
          className="ui-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-3.5"
        >
          <select
            value={impRound}
            onChange={(e) => setImpRound(e.target.value)}
            className="ui-input px-3 py-2 text-[13px]"
          >
            <option value="P1">Putaran 1 (P1)</option>
            <option value="P2">Putaran 2 (P2)</option>
          </select>
          <select
            value={impDim}
            onChange={(e) => setImpDim(e.target.value)}
            className="ui-input px-3 py-2 text-[13px]"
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
            className="ui-input px-3 py-2 text-[13px]"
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
            className="ui-input px-3 py-2 text-[13px]"
          />
          <input
            type="number"
            required
            placeholder="Jumlah Responden (n)"
            value={impCount}
            onChange={(e) => setImpCount(e.target.value)}
            className="ui-input px-3 py-2 text-[13px] tabular-nums"
          />
          <input
            type="number"
            step="0.1"
            placeholder="Rata-rata CSI (%)"
            value={impCsi}
            onChange={(e) => setImpCsi(e.target.value)}
            className="ui-input px-3 py-2 text-[13px] tabular-nums"
          />
          <input
            type="number"
            step="0.1"
            placeholder="% Pegawai Puas"
            value={impSat}
            onChange={(e) => setImpSat(e.target.value)}
            className="ui-input px-3 py-2 text-[13px] tabular-nums"
          />
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="ui-btn-secondary px-3 py-1.5 text-[12px]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="ui-btn-primary px-4 py-1.5 text-[12px]"
            >
              Simpan Hasil
            </button>
          </div>
        </form>
      )}

      {/* Data Global Yayasan per Aspek */}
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
          <div className="ui-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEEEEC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-[#191919]">
                  Ringkasan Global Yayasan per Aspek (Terendah ke Tertinggi)
                </h2>
                <p className="text-[12px] text-[#737373] mt-0.5">
                  Peringkat otomatis dari aspek dengan skor terendah hingga tertinggi beserta saran tindak lanjut awal.
                </p>
              </div>
              {sampleWithEnps && (
                <div className="flex flex-wrap gap-2 text-[12px] tabular-nums">
                  <span className="px-2.5 py-1 rounded-[6px] bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9] font-semibold">
                    eNPS: {enpsScore !== null && enpsScore > 0 ? `+${enpsScore}` : enpsScore}
                  </span>
                  <span className="px-2.5 py-1 rounded-[6px] bg-[#F7F7F5] text-[#737373] border border-[#E7E7E5]">
                    Promoter {sampleWithEnps.enps_promoter_pct}% • Pasif{" "}
                    {sampleWithEnps.enps_passive_pct}% • Detractor{" "}
                    {sampleWithEnps.enps_detractor_pct}%
                  </span>
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] text-left">
                <thead className="bg-[#F7F7F5] text-[#737373] text-[11px] font-medium uppercase tracking-wider border-b border-[#E7E7E5]">
                  <tr>
                    <th className="py-2.5 px-3.5">No</th>
                    <th className="py-2.5 px-3.5">Aspek / Dimensi</th>
                    <th className="py-2.5 px-3.5">n</th>
                    <th className="py-2.5 px-3.5">Rata-Rata CSI</th>
                    <th className="py-2.5 px-3.5">Skala 1–5</th>
                    <th className="py-2.5 px-3.5">% Puas</th>
                    <th className="py-2.5 px-3.5">Saran Tindak Lanjut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEEEEC]">
                  {globalAspects.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-4 px-3.5 text-center text-[12px] text-[#737373]"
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
                        <tr key={r.id} className="hover:bg-[#F7F7F5] transition-colors">
                          <td className="py-3 px-3.5 text-[12px] font-medium text-[#737373] tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-3.5 font-medium text-[#191919]">
                            {r.dimension}
                            {isPriority && (
                              <span className="ml-2 px-1.5 py-0.5 rounded-[4px] text-[10px] font-medium bg-[#FBF0F0] text-[#C45353] border border-[#EED3D3]">
                                PRIORITAS
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3.5 text-[12px] text-[#737373] tabular-nums">
                            {r.respondent_count}
                          </td>
                          <td className="py-3 px-3.5 font-semibold text-[#191919] tabular-nums">
                            {r.avg_csi !== null ? `${r.avg_csi}%` : "-"}
                          </td>
                          <td className="py-3 px-3.5 text-[12px] text-[#737373] tabular-nums">
                            {scale15}
                          </td>
                          <td className="py-3 px-3.5 font-medium text-[#191919] tabular-nums">
                            {r.satisfied_pct !== null
                              ? `${r.satisfied_pct}%`
                              : "-"}
                          </td>
                          <td className="py-3 px-3.5 text-[12px] text-[#737373] min-w-[260px] leading-relaxed">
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
      <div className="ui-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEEEEC]">
          <h2 className="text-[16px] font-semibold text-[#191919]">
            Skor Agregat per Unit / Level (Ambang Kerahasiaan n ≥ {threshold})
          </h2>
          {suppressionNotice && (
            <p className="text-[12px] text-[#B98535] mt-1">{suppressionNotice}</p>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] text-left">
            <thead className="bg-[#F7F7F5] text-[#737373] text-[11px] font-medium uppercase tracking-wider border-b border-[#E7E7E5]">
              <tr>
                <th className="py-2.5 px-3.5">Putaran</th>
                <th className="py-2.5 px-3.5">Dimensi</th>
                <th className="py-2.5 px-3.5">Unit / Level</th>
                <th className="py-2.5 px-3.5">n</th>
                <th className="py-2.5 px-3.5">Rata-rata CSI</th>
                <th className="py-2.5 px-3.5">% Puas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEC]">
              {results.filter((r) => r.unit_name || r.job_level).length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-4 px-3.5 text-center text-[12px] text-[#737373]"
                  >
                    Belum ada data per unit/level yang diimpor.
                  </td>
                </tr>
              ) : (
                results
                  .filter((r) => r.unit_name || r.job_level)
                  .sort((a, b) => (a.avg_csi ?? 999) - (b.avg_csi ?? 999))
                  .map((r) => (
                  <tr key={r.id} className="hover:bg-[#F7F7F5] transition-colors">
                    <td className="py-2.5 px-3.5 font-medium text-[12px] text-[#191919]">
                      {r.round}
                    </td>
                    <td className="py-2.5 px-3.5 font-medium text-[#191919]">{r.dimension}</td>
                    <td className="py-2.5 px-3.5 text-[12px] text-[#737373]">
                      {r.unit_name || "Seluruh Yayasan"}
                      {r.job_level ? ` • ${r.job_level}` : ""}
                    </td>
                    <td className="py-2.5 px-3.5 text-[12px] text-[#737373] tabular-nums">{r.respondent_count}</td>
                    {r.suppressed ? (
                      <td
                        colSpan={2}
                        className="py-2.5 px-3.5 text-[12px] font-medium text-[#B98535] bg-[#FAF4E8]"
                      >
                        {r.suppression_label}
                      </td>
                    ) : (
                      <>
                        <td className="py-2.5 px-3.5 font-semibold text-[#191919] tabular-nums">
                          {r.avg_csi !== null ? `${r.avg_csi}%` : "-"}
                        </td>
                        <td className="py-2.5 px-3.5 font-medium text-[#191919] tabular-nums">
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
          className="ui-card p-5 space-y-4"
        >
          <h2 className="text-[14px] font-semibold text-[#191919]">
            {editingIssueId !== null
              ? `Edit Masalah Prioritas #${editingIssueId}`
              : "Tambah Masalah Prioritas & Rencana Intervensi"}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <input
              type="text"
              required
              placeholder="Pernyataan Masalah"
              value={prob}
              onChange={(e) => setProb(e.target.value)}
              className="ui-input px-3 py-2 text-[13px]"
            />
            <input
              type="text"
              placeholder="Bukti Pendukung (data survei / FGD)"
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              className="ui-input px-3 py-2 text-[13px]"
            />
            <input
              type="text"
              placeholder="Akar Masalah / Hipotesis"
              value={rootCause}
              onChange={(e) => setRootCause(e.target.value)}
              className="ui-input px-3 py-2 text-[13px]"
            />
            <div className="flex items-center gap-3 px-3 py-2 border border-[#E7E7E5] rounded-[7px] text-[12px] text-[#191919]">
              <label className="flex items-center gap-2 cursor-pointer">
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
              className="ui-input px-3 py-2 text-[13px]"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="PIC"
                value={pic}
                onChange={(e) => setPic(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              />
              <select
                value={priorityLevel}
                onChange={(e) => setPriorityLevel(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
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
              className="ui-input px-3 py-2 text-[13px]"
            />
            <input
              type="number"
              placeholder="Estimasi Biaya (Rp)"
              value={estCost}
              onChange={(e) => setEstCost(e.target.value)}
              className="ui-input px-3 py-2 text-[13px] tabular-nums"
            />
            <input
              type="text"
              placeholder="Output yang Diharapkan"
              value={outputTarget}
              onChange={(e) => setOutputTarget(e.target.value)}
              className="ui-input px-3 py-2 text-[13px]"
            />
            <input
              type="text"
              placeholder="Indikator Hasil"
              value={outcomeInd}
              onChange={(e) => setOutcomeInd(e.target.value)}
              className="ui-input px-3 py-2 text-[13px]"
            />
            <input
              type="text"
              placeholder="Metode Evaluasi (mis. Audit & Survei Putaran 2)"
              value={evalMethod}
              onChange={(e) => setEvalMethod(e.target.value)}
              className="ui-input px-3 py-2 text-[13px]"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={golongan}
                onChange={(e) => setGolongan(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              >
                <option value="A">Golongan A (Kebijakan Yayasan)</option>
                <option value="B">Golongan B (SOP &amp; Komunikasi)</option>
                <option value="C">Golongan C (Anggaran / RAPB)</option>
                <option value="D">Golongan D (Lintas Bidang)</option>
              </select>
              <select
                value={actionTrack}
                onChange={(e) => setActionTrack(e.target.value)}
                className="ui-input px-3 py-2 text-[13px]"
              >
                <option value="PRA_P2">Jalur 1: Sebelum Putaran 2</option>
                <option value="RAPB_RENSTRA">Jalur 2: RAPB / Renstra</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#737373] mb-1">Tanggal Mulai</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="ui-input px-3 py-1.5 text-[13px] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#737373] mb-1">Tanggal Selesai</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="ui-input px-3 py-1.5 text-[13px] tabular-nums"
                />
              </div>
            </div>
            <input
              type="text"
              placeholder="Dependensi / Prasyarat (mis. Persetujuan Pengurus)"
              value={dependencies}
              onChange={(e) => setDependencies(e.target.value)}
              className="ui-input px-3 py-2 text-[13px]"
            />
            <input
              type="text"
              placeholder="Rujukan Renstra (mis. Renstra SDM 2026–2030 Pilar 1)"
              value={renstraRef}
              onChange={(e) => setRenstraRef(e.target.value)}
              className="ui-input px-3 py-2 text-[13px]"
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-[12px] text-[#737373]">
            <label>
              Dampak (1-5)
              <input
                type="number"
                min={1}
                max={5}
                value={impact}
                onChange={(e) => setImpact(Number(e.target.value))}
                className="ui-input mt-1 px-2.5 py-1.5 text-[13px] tabular-nums"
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
                className="ui-input mt-1 px-2.5 py-1.5 text-[13px] tabular-nums"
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
                className="ui-input mt-1 px-2.5 py-1.5 text-[13px] tabular-nums"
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
                className="ui-input mt-1 px-2.5 py-1.5 text-[13px] tabular-nums"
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
                className="ui-input mt-1 px-2.5 py-1.5 text-[13px] tabular-nums"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#EEEEEC]">
            <button
              type="button"
              onClick={() => {
                setShowAddIssue(false);
                setEditingIssueId(null);
              }}
              className="ui-btn-secondary px-3 py-1.5 text-[12px]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="ui-btn-primary px-4 py-1.5 text-[12px]"
            >
              Simpan Masalah Prioritas
            </button>
          </div>
        </form>
      )}

      {/* Daftar Masalah Prioritas */}
      <div className="ui-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEEEEC] flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-[#191919]">
            Daftar Masalah Prioritas &amp; Rencana Intervensi ({issues.length})
          </h2>
          {fgdSessions.length > 0 && (
            <span className="text-[12px] text-[#737373] tabular-nums">
              Tersedia {fgdSessions.length} sesi FGD
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] text-left">
            <thead className="bg-[#F7F7F5] text-[#737373] text-[11px] font-medium uppercase tracking-wider border-b border-[#E7E7E5]">
              <tr>
                <th className="py-2.5 px-3.5">Masalah &amp; Bukti</th>
                <th className="py-2.5 px-3.5">Akar Masalah / Hipotesis</th>
                <th className="py-2.5 px-3.5">Prioritas (D/U/B/R/K)</th>
                <th className="py-2.5 px-3.5">Intervensi &amp; PIC</th>
                <th className="py-2.5 px-3.5">Output &amp; Indikator</th>
                <th className="py-2.5 px-3.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEC]">
              {issues.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-4 px-3.5 text-center text-[12px] text-[#737373]"
                  >
                    Belum ada Masalah Prioritas yang dicatat.
                  </td>
                </tr>
              ) : (
                issues.map((iss) => (
                  <tr key={iss.id} className="hover:bg-[#F7F7F5] transition-colors">
                    <td className="py-3 px-3.5 min-w-[200px]">
                      <p className="font-medium text-[#191919]">
                        {iss.problem_statement}
                      </p>
                      <p className="text-[12px] text-[#737373] mt-0.5">
                        Bukti: {iss.evidence || "-"}
                      </p>
                    </td>
                    <td className="py-3 px-3.5 text-[12px]">
                      <span
                        className={`inline-block mb-1 px-2 py-0.5 rounded-[5px] text-[10px] font-medium ${
                          iss.is_hypothesis
                            ? "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]"
                            : "bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9]"
                        }`}
                      >
                        {iss.is_hypothesis ? "HIPOTESIS" : "TERVERIFIKASI"}
                      </span>
                      <p className="text-[#191919]">{iss.root_cause || "-"}</p>
                    </td>
                    <td className="py-3 px-3.5 text-[12px] tabular-nums">
                      <span className="font-semibold text-[#191919]">{iss.priority_level}</span>
                      <div className="text-[#737373] mt-0.5">
                        {iss.impact_score}/{iss.urgency_score}/{iss.cost_score}/
                        {iss.risk_score}/{iss.feasibility_score}
                      </div>
                    </td>
                    <td className="py-3 px-3.5 text-[12px]">
                      <p className="font-medium text-[#191919]">
                        {iss.intervention_plan || "-"}
                      </p>
                      <p className="text-[#737373] mt-0.5">
                        {iss.pic || "-"} • {iss.golongan ? `Gol. ${iss.golongan}` : "Gol. -"} •{" "}
                        {iss.action_track === "RAPB_RENSTRA" ? "RAPB/Renstra" : "Pra-P2"}
                      </p>
                      {(iss.start_date || iss.end_date) && (
                        <p className="text-[11px] text-[#737373] mt-0.5 tabular-nums">
                          {iss.start_date || "?"} s.d. {iss.end_date || "?"}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3.5 text-[12px] text-[#737373]">
                      <div>Output: {iss.output_target || "-"}</div>
                      <div>Indikator: {iss.outcome_indicator || "-"}</div>
                    </td>
                    <td className="py-3 px-3.5 text-[12px] font-medium text-[#191919]">
                      <div>{iss.status}</div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => startEditIssue(iss)}
                          className="mt-1 text-[11px] text-[#1B365D] underline hover:opacity-80"
                        >
                          Edit
                        </button>
                      )}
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
