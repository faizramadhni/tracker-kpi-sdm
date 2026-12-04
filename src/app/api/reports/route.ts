import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb, logAudit } from "@/lib/db";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const db = getDb();

  const gatesRows = db
    .prepare("SELECT code, title, status FROM decision_gates ORDER BY code ASC")
    .all() as Array<{ code: string; title: string; status: string }>;
  const gateMap: Record<string, boolean> = {};
  for (const g of gatesRows) gateMap[g.code] = g.status === "TERPENUHI";

  const findingsUnlocked = Boolean(gateMap["A"] && gateMap["B"] && gateMap["D"]);

  const settingsRows = db
    .prepare("SELECT key, value FROM system_settings")
    .all() as Array<{ key: string; value: string }>;
  const settings: Record<string, string> = {};
  for (const s of settingsRows) settings[s.key] = s.value;

  const threshold = Number(settings.min_respondent_threshold || 5);

  const tasks = db
    .prepare(
      "SELECT code, title, status, start_date, end_date FROM workplan_tasks WHERE parent_id IS NULL ORDER BY code ASC"
    )
    .all() as Array<{
    code: string;
    title: string;
    status: string;
    start_date: string;
    end_date: string;
  }>;
  const doneCount = tasks.filter((t) => t.status === "SELESAI").length;

  const risks = db
    .prepare(
      "SELECT description, risk_level, mitigation, status FROM risks_issues ORDER BY id ASC"
    )
    .all() as Array<{
    description: string;
    risk_level: string;
    mitigation: string;
    status: string;
  }>;

  const issues = db
    .prepare(
      "SELECT problem_statement, priority_level, intervention_plan, pic, schedule, status FROM priority_issues ORDER BY id ASC"
    )
    .all() as Array<{
    problem_statement: string;
    priority_level: string;
    intervention_plan: string | null;
    pic: string | null;
    schedule: string | null;
    status: string;
  }>;

  const rawResults = db
    .prepare(
      `
      SELECT r.round, r.dimension, r.respondent_count, r.avg_csi, r.satisfied_pct, u.name as unit_name, r.job_level
      FROM survey_aggregate_results r
      LEFT JOIN units u ON r.unit_id = u.id
      ORDER BY r.round ASC, r.dimension ASC
    `
    )
    .all() as Array<{
    round: string;
    dimension: string;
    respondent_count: number;
    avg_csi: number | null;
    satisfied_pct: number | null;
    unit_name: string | null;
    job_level: string | null;
  }>;

  const filteredResults = rawResults.map((r) => {
    const isScoped = Boolean(r.unit_name || r.job_level);
    if (isScoped && r.respondent_count < threshold) {
      return {
        ...r,
        avg_csi: null,
        satisfied_pct: null,
        note: "Data tidak ditampilkan (n kecil)",
      };
    }
    return { ...r, note: null };
  });

  const themes = db
    .prepare(
      `
      SELECT t.theme_category, t.frequency, t.anonymized_quote, g.name as group_name
      FROM fgd_qualitative_themes t
      JOIN fgd_sessions s ON t.session_id = s.id
      JOIN fgd_job_groups g ON s.group_id = g.id
    `
    )
    .all() as Array<{
    theme_category: string;
    frequency: number;
    anonymized_quote: string;
    group_name: string;
  }>;

  const defStatus = settings.kpi_satisfied_definition
    ? settings.kpi_satisfied_definition === "PROPORTION"
      ? `Proporsi pegawai dengan CSI >= ${settings.kpi_csi_threshold || "-"}`
      : "Rata-rata CSI keseluruhan"
    : "Definisi belum dikunci (menunggu persetujuan Kepala Bidang SDM dan Ketua Yayasan)";

  const sections = [
    {
      title: "1. Executive Summary",
      content: `Laporan ini merangkum pengelolaan siklus KPI SDM-CUS-002 (Tingkat Kepuasan Kerja Pegawai) Bidang SDM Yayasan Dar el-Iman untuk periode Jul 2026–Jun 2027 (bobot 15%, target ${settings.kpi_target_pct || "80"}%). Saat ini ${doneCount} dari ${tasks.length} tahap utama telah selesai. Status definisi "puas": ${defStatus}.`,
    },
    {
      title: "2. Objective dan Scope",
      content:
        "Tujuan program adalah mengukur, memantau, dan menindaklanjuti tingkat kepuasan kerja pegawai Yayasan Dar el-Iman secara terstruktur melalui survei SIMAK (6 dimensi), FGD per level jabatan, serta program quick wins/intervensi. Ruang lingkup mencakup 518 pegawai aktif pada seluruh unit kerja Yayasan.",
    },
    {
      title: "3. Methodology",
      content:
        "Pengukuran kuantitatif dilakukan menggunakan instrumen survei pada SIMAK yang mencakup 6 dimensi: Organisasi, Pekerjaan, Pengembangan Diri & Karir, Lingkungan Kerja, Benefit & Kompensasi, serta Komitmen & Nilai Perusahaan. Pendalaman kualitatif dilakukan melalui FGD terstruktur per 5 kelompok level jabatan (hasil ditandai sebagai temuan kualitatif tanpa kesimpulan kausal otomatis). Kerahasiaan dijaga dengan ambang pelaporan minimum n >= " +
        threshold +
        ".",
    },
    {
      title: "4. Data dan Evidence",
      content:
        `Baseline sementara (SEMENTARA - BELUM VALID): 125 responden dari 518 pegawai aktif (response rate 24,1%), rata-rata CSI 79,0%, proporsi CSI >= 80 sebesar 66,4%. Total dokumen/data terinventarisasi dan jejak audit tersimpan dalam register sistem.`,
    },
    {
      title: "5. Findings",
      locked: !findingsUnlocked,
      content: !findingsUnlocked
        ? !gateMap["A"]
          ? "Definisi belum dikunci. Bagian Findings hanya terisi setelah Gerbang A, B, dan D terpenuhi."
          : "Terkunci: Bagian Findings hanya terisi setelah Gerbang A, B, dan D selesai."
        : filteredResults.length === 0
          ? "Gerbang A, B, dan D telah terpenuhi. Belum ada data hasil agregat yang diimpor."
          : filteredResults
              .map(
                (r) =>
                  `- [${r.round}] ${r.dimension} (${r.unit_name || "Yayasan"}${r.job_level ? ` - ${r.job_level}` : ""}, n=${r.respondent_count}): ${
                    r.note
                      ? r.note
                      : `CSI ${r.avg_csi ?? "-"}%, Puas ${r.satisfied_pct ?? "-"}%`
                  }`
              )
              .join("\n") +
            (themes.length > 0
              ? "\n\nTemuan Kualitatif FGD:\n" +
                themes
                  .map(
                    (t) =>
                      `- [${t.group_name}] Tema ${t.theme_category} (frekuensi: ${t.frequency}): "${t.anonymized_quote}"`
                  )
                  .join("\n")
              : ""),
    },
    {
      title: "6. Analysis",
      locked: !findingsUnlocked,
      content: !findingsUnlocked
        ? !gateMap["A"]
          ? "Definisi belum dikunci. Bagian Analysis hanya terisi setelah Gerbang A, B, dan D terpenuhi."
          : "Terkunci: Bagian Analysis hanya terisi setelah Gerbang A, B, dan D selesai."
        : issues.length === 0
          ? "Belum ada analisis Masalah Prioritas yang dicatat."
          : issues
              .map(
                (i) =>
                  `- [${i.priority_level}] ${i.problem_statement} -> Intervensi: ${i.intervention_plan || "-"}`
              )
              .join("\n"),
    },
    {
      title: "7. Risks and Limitations",
      content:
        risks.length === 0
          ? "Tidak ada risiko tercatat."
          : risks
              .map(
                (r) =>
                  `- [${r.risk_level} | ${r.status}] ${r.description}. Mitigasi: ${r.mitigation}`
              )
              .join("\n"),
    },
    {
      title: "8. Recommendations",
      content:
        "1) Segera mengunci definisi resmi 'puas' (opsi proporsi CSI vs rata-rata CSI) oleh Kepala Bidang SDM dan Ketua Yayasan.\n2) Meningkatkan cakupan respons pada unit prioritas sebelum penutupan survei.\n3) Memastikan seluruh protokol kerahasiaan disetujui sebelum pelaksanaan FGD.",
    },
    {
      title: "9. Action Plan",
      content:
        issues.length === 0
          ? "Rencana aksi merujuk pada Tahap 19 (Eksekusi tindak lanjut quick wins & FGD Des 2026–Mar 2027)."
          : issues
              .map(
                (i) =>
                  `- ${i.intervention_plan || i.problem_statement} | PIC: ${i.pic || "-"} | Jadwal: ${i.schedule || "-"} | Status: ${i.status}`
              )
              .join("\n"),
    },
    {
      title: "10. Conclusion",
      content:
        "Tracker KPI SDM-CUS-002 memastikan seluruh siklus pengelolaan kepuasan kerja pegawai Yayasan Dar el-Iman berjalan akuntabel, menjaga kerahasiaan responden, dan terdokumentasi secara penuh hingga Survei Putaran 2 dan Laporan Akhir.",
    },
  ];

  return NextResponse.json({
    findingsUnlocked,
    gates: gatesRows,
    sections,
  });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const body = await req.json();
  const format = String(body.format || "PDF");

  logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "EXPORT",
    entityType: "REPORT",
    entityId: format,
    summary: `Mengekspor Laporan KPI SDM-CUS-002 ke format ${format}`,
  });

  return NextResponse.json({ ok: true });
}
