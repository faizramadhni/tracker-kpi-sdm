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

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const { searchParams } = new URL(req.url);
  const groupIdParam = searchParams.get("groupId") || "all";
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

  // Header
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(6, 78, 59); // emerald-900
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
  doc.text(metaLine, marginX, y);
  y += 12;

  doc.setDrawColor(203, 213, 225);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 18;

  if (questions.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text("Belum ada pertanyaan FGD untuk kelompok ini.", marginX, y);
  } else {
    questions.forEach((q, idx) => {
      const qLabel = `${idx + 1}. [${cleanPdfText(q.dimension)}] - ${cleanPdfText(q.group_name || "Semua Kelompok (Umum)")}`;
      const coreLines = doc.splitTextToSize(cleanPdfText(q.core_question), maxWidth - 12);
      const probeLines = q.probing_notes
        ? doc.splitTextToSize(`Probing: ${cleanPdfText(q.probing_notes)}`, maxWidth - 12)
        : [];
      const purposeLines = q.purpose
        ? doc.splitTextToSize(`Tujuan: ${cleanPdfText(q.purpose)}`, maxWidth - 12)
        : [];

      const blockHeight =
        16 +
        coreLines.length * 13 +
        probeLines.length * 11 +
        purposeLines.length * 11 +
        18;

      ensureSpace(blockHeight);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(4, 120, 87); // emerald-700
      doc.text(qLabel, marginX, y);
      y += 14;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      doc.setTextColor(15, 23, 42);
      doc.text(coreLines, marginX + 10, y);
      y += coreLines.length * 13 + 3;

      if (probeLines.length > 0) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor(51, 65, 85);
        doc.text(probeLines, marginX + 10, y);
        y += probeLines.length * 11 + 2;
      }

      if (purposeLines.length > 0) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text(purposeLines, marginX + 10, y);
        y += purposeLines.length * 11 + 2;
      }

      y += 10;
    });
  }

  // Footer nomor halaman
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Tracker KPI SDM-CUS-002 • Yayasan Dar el-Iman`,
      marginX,
      pageHeight - 24
    );
    doc.text(
      `Halaman ${p} dari ${totalPages}`,
      pageWidth - marginX - 60,
      pageHeight - 24
    );
  }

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
