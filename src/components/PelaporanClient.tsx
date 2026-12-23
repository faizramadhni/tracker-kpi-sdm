"use client";

import { useEffect, useState } from "react";
import { Download, Lock, Unlock } from "lucide-react";
import { jsPDF } from "jspdf";
import { Document, Packer, Paragraph, HeadingLevel, TextRun } from "docx";

interface ReportSection {
  title: string;
  content: string;
  locked?: boolean;
}

export default function PelaporanClient() {
  const [sections, setSections] = useState<ReportSection[]>([]);
  const [findingsUnlocked, setFindingsUnlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    fetch("/api/reports")
      .then((r) => r.json())
      .then((d) => {
        setSections(d.sections || []);
        setFindingsUnlocked(Boolean(d.findingsUnlocked));
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  async function logExport(format: string) {
    await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format }),
    });
  }

  async function handleExportPdf() {
    setExporting(true);
    try {
      const doc = new jsPDF({ unit: "pt", format: "a4" });
      const marginX = 50;
      const pageWidth = doc.internal.pageSize.getWidth();
      const maxWidth = pageWidth - marginX * 2;
      let y = 50;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      const headerTitle = doc.splitTextToSize(
        "Laporan KPI SDM-CUS-002 (Tingkat Kepuasan Kerja Pegawai)",
        maxWidth
      ) as string[];
      doc.text(headerTitle, marginX, y);
      y += headerTitle.length * 18;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      const headerSub = doc.splitTextToSize(
        "Bidang SDM Yayasan Dar el-Iman • Periode Jul 2026 - Jun 2027",
        maxWidth
      ) as string[];
      doc.text(headerSub, marginX, y);
      y += headerSub.length * 14 + 12;

      for (const sec of sections) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        const titleLines = doc.splitTextToSize(sec.title, maxWidth) as string[];
        if (y + titleLines.length * 16 > 780) {
          doc.addPage();
          y = 50;
        }
        doc.text(titleLines, marginX, y);
        y += titleLines.length * 15 + 3;

        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        const lines = doc.splitTextToSize(sec.content, maxWidth) as string[];
        for (const line of lines) {
          if (y > 780) {
            doc.addPage();
            y = 50;
          }
          doc.text(line, marginX, y);
          y += 14;
        }
        y += 10;
      }

      doc.save("Laporan-KPI-SDM-CUS-002.pdf");
      await logExport("PDF");
    } finally {
      setExporting(false);
    }
  }

  async function handleExportDocx() {
    setExporting(true);
    try {
      const children: Paragraph[] = [
        new Paragraph({
          text: "Laporan KPI SDM-CUS-002 (Tingkat Kepuasan Kerja Pegawai)",
          heading: HeadingLevel.TITLE,
        }),
        new Paragraph({
          children: [
            new TextRun({
              text: "Bidang SDM Yayasan Dar el-Iman • Periode Jul 2026 – Jun 2027",
              italics: true,
            }),
          ],
        }),
        new Paragraph({ text: "" }),
      ];

      for (const sec of sections) {
        children.push(
          new Paragraph({
            text: sec.title,
            heading: HeadingLevel.HEADING_2,
          })
        );
        for (const para of sec.content.split("\n")) {
          children.push(new Paragraph({ text: para }));
        }
        children.push(new Paragraph({ text: "" }));
      }

      const doc = new Document({
        sections: [{ children }],
      });
      const blob = await Packer.toBlob(doc);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Laporan-KPI-SDM-CUS-002.docx";
      a.click();
      URL.revokeObjectURL(url);
      await logExport("DOCX");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#DCE6EE]">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#25313D]">
            Pelaporan Standar KPI SDM-CUS-002
          </h1>
          <p className="text-[13px] text-[#64748B] mt-1">
            Kerangka laporan otomatis 10 bagian sesuai standar Yayasan Dar el-Iman dengan ekspor ke PDF dan DOCX.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleExportPdf}
            disabled={loading || exporting || !findingsUnlocked}
            title={!findingsUnlocked ? "Terkunci sampai Gerbang A, B, dan D terpenuhi" : ""}
            className="ui-btn-primary px-3.5 py-2 text-[12px] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} /> Ekspor PDF
          </button>
          <button
            onClick={handleExportDocx}
            disabled={loading || exporting || !findingsUnlocked}
            title={!findingsUnlocked ? "Terkunci sampai Gerbang A, B, dan D terpenuhi" : ""}
            className="ui-btn-secondary px-3.5 py-2 text-[12px] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} /> Ekspor DOCX
          </button>
        </div>
      </div>

      <div
        className={`p-3.5 rounded-[10px] border text-[12px] flex items-center gap-2 ${
          findingsUnlocked
            ? "bg-[#EEF6F1] border-[#D0E6D9] text-[#39835D]"
            : "bg-[#FAF4E8] border-[#EDE0C2] text-[#B98535]"
        }`}
      >
        {findingsUnlocked ? (
          <>
            <Unlock className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span>
              Gerbang A, B, dan D telah terpenuhi. Bagian{" "}
              <strong className="font-semibold">Findings</strong> dan{" "}
              <strong className="font-semibold">Analysis</strong> terisi otomatis.
            </span>
          </>
        ) : (
          <>
            <Lock className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span>
              Bagian <strong className="font-semibold">Findings</strong> dan{" "}
              <strong className="font-semibold">Analysis</strong> terkunci sampai Gerbang A, B, dan D terpenuhi.
            </span>
          </>
        )}
      </div>

      {loading ? (
        <div className="ui-card p-6 text-[13px] text-[#64748B]">
          Menyusun kerangka laporan...
        </div>
      ) : (
        <div className="space-y-4">
          {sections.map((sec, idx) => (
            <div
              key={idx}
              className={`rounded-[12px] border p-5 ${
                sec.locked
                  ? "border-[#EDE0C2] bg-[#FAF4E8]/30"
                  : "border-[#DCE6EE] bg-[#FFFFFF]"
              }`}
            >
              <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-[#E6EEF5]">
                <h2 className="text-[15px] font-semibold text-[#25313D]">
                  {sec.title}
                </h2>
                {sec.locked && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2] shrink-0">
                    <Lock className="w-3 h-3" strokeWidth={1.75} /> Terkunci
                  </span>
                )}
              </div>
              <pre className="whitespace-pre-wrap font-sans text-[13px] text-[#64748B] leading-relaxed">
                {sec.content}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
