"use client";

import { useEffect, useState } from "react";
import { FileText, Download, Lock, Unlock } from "lucide-react";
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
      let y = 50;
      const maxWidth = 495;

      doc.setFontSize(14);
      doc.text("Laporan KPI SDM-CUS-002 (Tingkat Kepuasan Kerja Pegawai)", 50, y);
      y += 18;
      doc.setFontSize(10);
      doc.text("Bidang SDM Yayasan Dar el-Iman • Periode Jul 2026 - Jun 2027", 50, y);
      y += 24;

      for (const sec of sections) {
        if (y > 750) {
          doc.addPage();
          y = 50;
        }
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.text(sec.title, 50, y);
        y += 16;

        doc.setFontSize(10);
        doc.setFont("helvetica", "normal");
        const lines = doc.splitTextToSize(sec.content, maxWidth) as string[];
        for (const line of lines) {
          if (y > 780) {
            doc.addPage();
            y = 50;
          }
          doc.text(line, 50, y);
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-emerald-700" />
            Pelaporan Standar KPI SDM-CUS-002
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Kerangka laporan otomatis 10 bagian sesuai standar Yayasan Dar
            el-Iman dengan ekspor ke PDF dan DOCX.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleExportPdf}
            disabled={loading || exporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white rounded-lg cursor-pointer"
          >
            <Download className="w-4 h-4" /> Ekspor PDF
          </button>
          <button
            onClick={handleExportDocx}
            disabled={loading || exporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white rounded-lg cursor-pointer"
          >
            <Download className="w-4 h-4" /> Ekspor DOCX
          </button>
        </div>
      </div>

      <div
        className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
          findingsUnlocked
            ? "bg-emerald-50 border-emerald-200 text-emerald-800"
            : "bg-amber-50 border-amber-200 text-amber-900"
        }`}
      >
        {findingsUnlocked ? (
          <>
            <Unlock className="w-4 h-4 shrink-0" />
            <span>
              Gerbang A, B, dan D telah terpenuhi. Bagian{" "}
              <strong>Findings</strong> dan <strong>Analysis</strong> terisi
              otomatis.
            </span>
          </>
        ) : (
          <>
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              Bagian <strong>Findings</strong> dan <strong>Analysis</strong>{" "}
              terkunci sampai Gerbang A, B, dan D terpenuhi.
            </span>
          </>
        )}
      </div>

      {loading ? (
        <div className="p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-500">
          Menyusun kerangka laporan...
        </div>
      ) : (
        <div className="space-y-4">
          {sections.map((sec, idx) => (
            <div
              key={idx}
              className={`bg-white rounded-xl border p-5 ${
                sec.locked ? "border-amber-300 bg-amber-50/30" : "border-slate-200"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-base font-bold text-slate-900">
                  {sec.title}
                </h2>
                {sec.locked && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                    <Lock className="w-3 h-3" /> Terkunci
                  </span>
                )}
              </div>
              <pre className="whitespace-pre-wrap font-sans text-sm text-slate-700 leading-relaxed">
                {sec.content}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
