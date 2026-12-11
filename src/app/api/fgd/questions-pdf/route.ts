import { NextRequest, NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import { requireApiUser } from "@/lib/auth";
import { queryAll, queryOne, logAudit } from "@/lib/db";

interface QuestionRow {
  id: number;
  dimension: string;
  target_group_id: number | null;
  group_name: string | null;
  core_question: string;
  probing_notes: string | null;
  purpose: string | null;
  sort_order: number;
}

interface GroupRow {
  id: number;
  name: string;
  level_mapping_desc: string;
  target_participants: number;
}

const SURVEY_25_ITEMS: Array<{ no: string; aspect: string; text: string }> = [
  { no: "Q1", aspect: "Aspek Organisasi", text: "Menurut saya organisasi dimana saya bekerja merupakan tempat kerja yang terbaik." },
  { no: "Q2", aspect: "Aspek Organisasi", text: "Yayasan/Organisasi memperlakukan saya dengan baik." },
  { no: "Q3", aspect: "Aspek Organisasi", text: "Saya bangga mengatakan kepada orang lain bahwa saya bekerja untuk Yayasan/Organisasi ini." },
  { no: "Q4", aspect: "Aspek Organisasi", text: "Dengan mempertimbangkan segala hal, saya merasa puas bekerja untuk Yayasan/Organisasi ini saat ini." },
  { no: "Q5", aspect: "Aspek Pekerjaan", text: "Saya puas dengan pekerjaan saya dan jenis tugas yang saya kerjakan." },
  { no: "Q6", aspect: "Aspek Pekerjaan", text: "Pekerjaan saya menantang dan menarik." },
  { no: "Q7", aspect: "Aspek Pekerjaan", text: "Saya memahami apa yang diharapkan dari saya di lingkungan pekerjaan saya." },
  { no: "Q8", aspect: "Aspek Pekerjaan", text: "Saya memiliki peralatan, sarana dan bahan baku yang diperlukan untuk melaksanakan tugas saya dengan baik." },
  { no: "Q9", aspect: "Aspek Pekerjaan", text: "Saya mendapat kesempatan berkreasi dalam menyelesaikan pekerjaan." },
  { no: "Q10", aspect: "Aspek Pekerjaan", text: "Saya merasa bahwa kecakapan saya sesuai dengan kualifikasi pekerjaan saya saat ini." },
  { no: "Q11", aspect: "Pengembangan Diri & Karir", text: "Saya mendapat kesempatan untuk maju dan berkembang di dalam pekerjaan." },
  { no: "Q12", aspect: "Pengembangan Diri & Karir", text: "Saya puas dengan kesempatan karir yang ada di dalam organisasi." },
  { no: "Q13", aspect: "Pengembangan Diri & Karir", text: "Promosi terjadi pada para pegawai yang paling patut untuk menerimanya." },
  { no: "Q14", aspect: "Pengembangan Diri & Karir", text: "Secara periodik, saya menerima umpan balik dan bimbingan dari atasan mengenai kinerja yang saya lakukan." },
  { no: "Q15", aspect: "Pengembangan Diri & Karir", text: "Saya mendapat kesempatan memperoleh pelatihan untuk peningkatan kompetensi." },
  { no: "Q16", aspect: "Lingkungan Kerja", text: "Saya merasa puas dengan kerjasama antar pegawai dilingkungan kerja saya." },
  { no: "Q17", aspect: "Lingkungan Kerja", text: "Saya merasa puas dengan cara-cara anggota kelompok kerja saya memecahkan masalah." },
  { no: "Q18", aspect: "Lingkungan Kerja", text: "Saya merasa puas dengan kebijakan/peraturan organisasi yang diterapkan di dalam lingkungan pekerjaan." },
  { no: "Q19", aspect: "Lingkungan Kerja", text: "Saya merasa nyaman dengan kondisi fisik lingkungan kerja (penerangan, AC, meja kursi, dll)." },
  { no: "Q20", aspect: "Benefit & Kompensasi", text: "Saya merasa puas dengan besaran imbalan gaji yang diberikan oleh organisasi kepada saya." },
  { no: "Q21", aspect: "Benefit & Kompensasi", text: "Saya merasa puas dengan paket benefit (seperti asuransi kesehatan, bonus, THR) yang diberikan oleh organisasi kepada saya." },
  { no: "Q22", aspect: "Benefit & Kompensasi", text: "Saya merasa puas dengan kebijakan dan sistem pengupahan yang diberlakukan oleh organisasi saat ini." },
  { no: "Q23", aspect: "Komitmen & Nilai Perusahaan", text: "Saya optimis dengan masa depan organisasi ini." },
  { no: "Q24", aspect: "Komitmen & Nilai Perusahaan", text: "Segenap anggota organisasi sudah memiliki tingkat komitmen dan daya juang yang memadai untuk mendukung kemajuan organisasi." },
  { no: "Q25", aspect: "Komitmen & Nilai Perusahaan", text: "Segenap anggota organisasi sudah menerapkan tata nilai organisasi dengan optimal." },
];

function cleanPdfText(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2265/g, ">=")
    .replace(/\u2264/g, "<=")
    .replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF\n\r]/g, " ")
    .trim();
}

function getProbingSurveyItems(
  probingNotes: string | null,
  dimension: string
): Array<{ no: string; aspect: string; text: string }> {
  if (probingNotes) {
    const match = probingNotes.match(/butir\s*(\d+)\s*-\s*(\d+)/i);
    if (match) {
      const start = Math.max(1, Number(match[1]));
      const end = Math.min(25, Number(match[2]));
      if (start <= end) {
        return SURVEY_25_ITEMS.slice(start - 1, end);
      }
    }
  }
  const dimLower = dimension.toLowerCase();
  if (dimLower.includes("organisasi")) return SURVEY_25_ITEMS.slice(0, 4);
  if (dimLower.includes("pekerjaan")) return SURVEY_25_ITEMS.slice(4, 10);
  if (dimLower.includes("pengembangan")) return SURVEY_25_ITEMS.slice(10, 15);
  if (dimLower.includes("lingkungan")) return SURVEY_25_ITEMS.slice(15, 19);
  if (dimLower.includes("benefit") || dimLower.includes("kompensasi"))
    return SURVEY_25_ITEMS.slice(19, 22);
  if (dimLower.includes("komitmen") || dimLower.includes("nilai"))
    return SURVEY_25_ITEMS.slice(22, 25);
  return [];
}

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const { searchParams } = new URL(req.url);
  const sessionCodeParam = searchParams.get("sessionCode")?.trim() || "";
  const groupIdParam = searchParams.get("groupId") || "all";

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 44;
  const maxWidth = pageWidth - marginX * 2;
  let y = 48;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 48) {
      doc.addPage();
      y = 48;
    }
  };

  const addPageFooters = () => {
    const totalPages = doc.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(
        "Tracker KPI SDM-CUS-002 - Yayasan Dar el-Iman",
        marginX,
        pageHeight - 24
      );
      doc.text(
        `Halaman ${p} dari ${totalPages}`,
        pageWidth - marginX - 64,
        pageHeight - 24
      );
    }
  };

  // Mode khusus: Panduan Sesi Rencana (FGD-1 s.d. FGD-7) — tanpa skor survei & tanpa evidence_note_sdm_only
  if (sessionCodeParam) {
    const plan = await queryOne<{
      code: string;
      label: string;
      job_group_codes: string;
      focus_dimensions: string;
      modules: string;
      duration_minutes: number;
      target_main: number;
      target_reserve: number;
    }>("SELECT * FROM fgd_session_plans WHERE code = ?", [sessionCodeParam]);

    if (!plan) {
      return NextResponse.json(
        { error: "Rencana sesi FGD tidak ditemukan." },
        { status: 404 }
      );
    }

    const allQ = await queryAll<
      QuestionRow & {
        code?: string | null;
        module_code?: string | null;
        applies_to_sessions?: string | null;
        core_for_sessions?: string | null;
        linked_survey_items?: string | null;
      }
    >("SELECT * FROM fgd_questions ORDER BY sort_order ASC, id ASC");

    const parseArr = <T,>(raw: string | null | undefined): T[] => {
      if (!raw) return [];
      try {
        const v = JSON.parse(raw);
        return Array.isArray(v) ? v : [];
      } catch {
        return [];
      }
    };

    const coreList: Array<typeof allQ[number] & { coreOrder: number }> = [];
    const backupList: typeof allQ = [];

    for (const q of allQ) {
      const cores = parseArr<{ session: string; sort_order: number }>(
        q.core_for_sessions
      );
      const applies = parseArr<string>(q.applies_to_sessions);
      const coreMatch = cores.find((c) => c.session === plan.code);
      if (coreMatch) {
        coreList.push({ ...q, coreOrder: coreMatch.sort_order });
      } else if (applies.includes(plan.code)) {
        backupList.push(q);
      }
    }
    coreList.sort((a, b) => a.coreOrder - b.coreOrder);

    const scriptRow = await queryOne<{ config_json: string }>(
      "SELECT config_json FROM fgd_protocol_configs WHERE config_key = 'opening_script_template'"
    );
    const openingScript = scriptRow
      ? cleanPdfText(JSON.parse(scriptRow.config_json) as string)
      : "";

    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(25, 25, 25);
    const titleLines = doc.splitTextToSize(
      cleanPdfText(`PANDUAN FASILITATOR ${plan.code}: ${plan.label}`),
      maxWidth
    );
    doc.text(titleLines, marginX, y);
    y += titleLines.length * 17 + 2;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(115, 115, 115);
    const metaLines = doc.splitTextToSize(
      cleanPdfText(
        `Modul: ${plan.modules} | Durasi: ${plan.duration_minutes} menit | Target: ${plan.target_main} utama + ${plan.target_reserve} cadangan`
      ),
      maxWidth
    );
    doc.text(metaLines, marginX, y);
    y += metaLines.length * 13 + 2;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(185, 133, 53);
    const warnLines = doc.splitTextToSize(
      "ATURAN KETAT: Jangan menyebut skor/hasil survei atau nama individu kepada peserta.",
      maxWidth
    );
    doc.text(warnLines, marginX, y);
    y += warnLines.length * 13 + 4;
    doc.setDrawColor(231, 231, 229);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 16;

    if (plan.code === "FGD-2") {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(25, 25, 25);
      doc.text("Catatan Bahasa (FGD-2 Level H - Operator: OB, Pegawai Dapur, Satpam):", marginX, y);
      y += 12;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(80, 80, 80);
      const noteLines = doc.splitTextToSize(
        "Gunakan kalimat pendek dan contoh konkret (OB, pegawai dapur, satpam, jaga malam, lembur, jam istirahat). Ganti istilah 'sistem pengupahan' dengan 'cara gaji dan tunjangan dihitung'. Beri opsi jawab lisan.",
        maxWidth
      );
      doc.text(noteLines, marginX, y);
      y += noteLines.length * 12 + 10;
    }

    if (openingScript) {
      ensureSpace(70);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(25, 25, 25);
      doc.text("SKRIP PEMBUKAAN FASILITATOR", marginX, y);
      y += 13;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(60, 60, 60);
      const sLines = doc.splitTextToSize(openingScript, maxWidth);
      doc.text(sLines, marginX, y);
      y += sLines.length * 11 + 14;
    }

    const renderSection = (
      title: string,
      items: Array<typeof allQ[number]>,
      isCore: boolean
    ) => {
      if (items.length === 0) return;
      ensureSpace(36);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(25, 25, 25);
      doc.text(title, marginX, y);
      y += 16;

      items.forEach((q, idx) => {
        const header = `${idx + 1}. [${q.code || q.id}] ${isCore ? "[INTI] " : "[CADANGAN] "}${cleanPdfText(q.core_question)}`;
        // PENTING: Set font & size SEBELUM splitTextToSize agar lebar baris terukur akurat dan tidak terpotong
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        const qLines = doc.splitTextToSize(header, maxWidth);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        const pLines = q.probing_notes
          ? doc.splitTextToSize(
              `Probing: ${cleanPdfText(q.probing_notes)}`,
              maxWidth - 12
            )
          : [];
        ensureSpace(qLines.length * 13 + pLines.length * 11 + 14);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(25, 25, 25);
        doc.text(qLines, marginX, y);
        y += qLines.length * 13 + 2;

        if (pLines.length > 0) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8.5);
          doc.setTextColor(100, 100, 100);
          doc.text(pLines, marginX + 10, y);
          y += pLines.length * 11 + 4;
        }
        y += 6;
      });
    };

    renderSection(`PERTANYAAN INTI (${coreList.length})`, coreList, true);
    renderSection(`PERTANYAAN CADANGAN (${backupList.length})`, backupList, false);

    addPageFooters();
    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "EXPORT",
      entityType: "FGD_QUESTIONS_PDF",
      entityId: plan.code,
      summary: `Membuka/mengunduh PDF Panduan Fasilitator ${plan.code}`,
    });

    const pdfBuffer = Buffer.from(doc.output("arraybuffer"));
    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="panduan-fgd-${plan.code.toLowerCase()}.pdf"`,
      },
    });
  }

  // Mode khusus: 25 Butir Kuesioner Survei SIMAK
  if (groupIdParam === "survey25") {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(6, 78, 59);
    doc.text("DAFTAR 25 BUTIR KUESIONER SURVEI KEPUASAN KERJA", marginX, y);
    y += 18;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(51, 65, 85);
    doc.text(
      "Yayasan Dar el-Iman - Referensi Butir 1 s/d 25 (6 Aspek / Dimensi) untuk Probing FGD",
      marginX,
      y
    );
    y += 14;
    doc.setDrawColor(203, 213, 225);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 18;

    let currentAspect = "";
    for (const item of SURVEY_25_ITEMS) {
      if (item.aspect !== currentAspect) {
        currentAspect = item.aspect;
        ensureSpace(36);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.setTextColor(4, 120, 87);
        doc.text(cleanPdfText(currentAspect.toUpperCase()), marginX, y);
        y += 15;
      }

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      const lines = doc.splitTextToSize(
        `${item.no}. ${cleanPdfText(item.text)}`,
        maxWidth - 12
      );
      ensureSpace(lines.length * 12 + 6);
      doc.setTextColor(15, 23, 42);
      doc.text(lines, marginX + 8, y);
      y += lines.length * 12 + 5;
    }

    addPageFooters();

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "EXPORT",
      entityType: "FGD_QUESTIONS_PDF",
      entityId: "survey25",
      summary: "Membuka/mengunduh PDF Referensi 25 Butir Kuesioner Survei SIMAK",
    });

    const pdfBuffer = Buffer.from(doc.output("arraybuffer"));
    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="kuesioner-25-butir-simak.pdf"',
      },
    });
  }

  // Mode Pertanyaan FGD per Level / Semua Level
  const isAll = groupIdParam === "all";
  const groupId = isAll ? null : Number(groupIdParam);

  let selectedGroup: GroupRow | undefined;
  if (groupId) {
    selectedGroup = await queryOne<GroupRow>(
      "SELECT id, name, level_mapping_desc, target_participants FROM fgd_job_groups WHERE id = ?",
      [groupId]
    );
    if (!selectedGroup) {
      return NextResponse.json(
        { error: "Kelompok level jabatan tidak ditemukan." },
        { status: 404 }
      );
    }
  }

  const questions = isAll
    ? await queryAll<QuestionRow>(
        `
        SELECT q.*, g.name as group_name
        FROM fgd_questions q
        LEFT JOIN fgd_job_groups g ON q.target_group_id = g.id
        ORDER BY COALESCE(q.target_group_id, 0) ASC, q.sort_order ASC, q.id ASC
      `
      )
    : await queryAll<QuestionRow>(
        `
        SELECT q.*, g.name as group_name
        FROM fgd_questions q
        LEFT JOIN fgd_job_groups g ON q.target_group_id = g.id
        WHERE q.target_group_id = ? OR q.target_group_id IS NULL
        ORDER BY (q.target_group_id IS NULL) ASC, q.sort_order ASC, q.id ASC
      `,
        [groupId]
      );

  // Header
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(6, 78, 59);
  doc.text("PANDUAN PERTANYAAN FGD - YAYASAN DAR EL-IMAN", marginX, y);
  y += 18;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  const subtitle = selectedGroup
    ? `Target Kelompok: ${cleanPdfText(selectedGroup.name)} (${cleanPdfText(selectedGroup.level_mapping_desc)})`
    : "Target Kelompok: Semua Level Jabatan (Lengkap)";
  const subLines = doc.splitTextToSize(subtitle, maxWidth);
  doc.text(subLines, marginX, y);
  y += subLines.length * 14 + 4;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const metaLine = selectedGroup
    ? `Usulan Peserta: ${selectedGroup.target_participants} orang  |  Total Pertanyaan: ${questions.length} butir (Khusus Level + Umum)`
    : `Total Pertanyaan: ${questions.length} butir`;
  const metaLines = doc.splitTextToSize(metaLine, maxWidth);
  doc.text(metaLines, marginX, y);
  y += metaLines.length * 12 + 4;

  doc.setDrawColor(203, 213, 225);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 18;

  if (questions.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text("Belum ada pertanyaan FGD untuk kelompok ini.", marginX, y);
  } else {
    const indentX = marginX + 10;
    const textWidth = maxWidth - 20;

    questions.forEach((q, idx) => {
      // PENTING: Set font & size SEBELUM splitTextToSize agar lebar baris terukur akurat dan tidak terpotong
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      const qLabel = `${idx + 1}. [${cleanPdfText(q.dimension)}] - ${cleanPdfText(q.group_name || "Semua Kelompok (Umum)")}`;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      const coreLines = doc.splitTextToSize(
        cleanPdfText(q.core_question),
        textWidth
      );

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      const probeLines = q.probing_notes
        ? doc.splitTextToSize(
            `Probing: ${cleanPdfText(q.probing_notes)}`,
            textWidth
          )
        : [];

      doc.setFont("helvetica", "italic");
      doc.setFontSize(9);
      const purposeLines = q.purpose
        ? doc.splitTextToSize(
            `Tujuan: ${cleanPdfText(q.purpose)}`,
            textWidth
          )
        : [];

      const probingItems = getProbingSurveyItems(q.probing_notes, q.dimension);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const probingItemWrapped = probingItems.map((it) =>
        doc.splitTextToSize(
          `- ${it.no}: ${cleanPdfText(it.text)}`,
          textWidth - 8
        )
      );
      const probingItemsHeight =
        probingItemWrapped.length > 0
          ? 13 +
            probingItemWrapped.reduce((sum, lines) => sum + lines.length * 10.5, 0)
          : 0;

      const blockHeight =
        16 +
        coreLines.length * 13 +
        probeLines.length * 11 +
        purposeLines.length * 11 +
        probingItemsHeight +
        18;

      ensureSpace(blockHeight);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(4, 120, 87);
      doc.text(qLabel, marginX, y);
      y += 14;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(coreLines, indentX, y);
      y += coreLines.length * 13 + 3;

      if (probeLines.length > 0) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text(probeLines, indentX, y);
        y += probeLines.length * 11 + 2;
      }

      if (purposeLines.length > 0) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text(purposeLines, indentX, y);
        y += purposeLines.length * 11 + 2;
      }

      if (probingItemWrapped.length > 0) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(120, 132, 150);
        doc.text("Butir yang di-probing:", indentX, y);
        y += 11;

        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(120, 132, 150);
        for (const itemLines of probingItemWrapped) {
          doc.text(itemLines, indentX + 6, y);
          y += itemLines.length * 10.5;
        }
        y += 3;
      }

      y += 10;
    });
  }

  addPageFooters();

  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "EXPORT",
    entityType: "FGD_QUESTIONS_PDF",
    entityId: selectedGroup ? selectedGroup.name : "all",
    summary: `Membuka/mengunduh PDF Panduan Pertanyaan FGD (${selectedGroup ? selectedGroup.name : "Semua Level"})`,
  });

  const pdfBuffer = Buffer.from(doc.output("arraybuffer"));
  const safeSlug = selectedGroup
    ? selectedGroup.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
    : "semua-level";

  return new NextResponse(pdfBuffer, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="panduan-fgd-${safeSlug}.pdf"`,
    },
  });
}
