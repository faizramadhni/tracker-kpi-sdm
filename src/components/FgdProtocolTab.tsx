"use client";

import { useState } from "react";
import {
  BookOpen,
  Clock,
  ShieldCheck,
  Users,
  CheckSquare,
  Copy,
  Check,
  AlertCircle,
} from "lucide-react";

export interface FgdProtocolConfigs {
  meta?: {
    dokumen?: string;
    sumber?: string;
    status?: string;
    catatan?: string[];
  };
  session_phases?: Array<{
    order: number;
    code: string;
    start: number;
    end: number;
    title: string;
  }>;
  roles?: Array<{
    code: string;
    who_suggested?: string;
    constraints?: string[];
    optional?: boolean;
    duty: string;
  }>;
  tata_tertib?: string[];
  prep_checklist?: Array<{
    when: string;
    item: string;
    evidence: string;
  }>;
  opening_script_template?: string;
  forbidden_patterns?: Array<{
    pattern: string;
    reason: string;
  }>;
  analysis_rules?: {
    strong_theme?: string;
    single_theme?: string;
    frequency_unit?: string;
    classification?: Record<string, string>;
  };
}

export default function FgdProtocolTab({
  configs,
}: {
  configs: FgdProtocolConfigs;
}) {
  const [copied, setCopied] = useState(false);

  const phases = configs.session_phases || [];
  const roles = configs.roles || [];
  const rules = configs.tata_tertib || [];
  const checklist = configs.prep_checklist || [];
  const script = configs.opening_script_template || "";
  const forbidden = configs.forbidden_patterns || [];
  const analysis = configs.analysis_rules;

  async function handleCopyScript() {
    if (!script) return;
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="space-y-4">
      {/* Header Dokumen */}
      <div className="ui-card p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#191919]" strokeWidth={1.75} />
            <h2 className="text-[15px] font-semibold text-[#191919]">
              {configs.meta?.dokumen || "Instruksi Kerja Pelaksanaan FGD (SDM-CUS-002)"}
            </h2>
          </div>
          <p className="text-[12px] text-[#737373] mt-1">
            {configs.meta?.sumber || "Instruksi Kerja Pelaksanaan FGD + Lampiran D"}
            {configs.meta?.status ? ` • Status: ${configs.meta.status}` : ""}
          </p>
        </div>
        <span className="inline-flex items-center px-2.5 py-1 rounded-[6px] text-[11px] font-medium bg-[#F7F7F5] border border-[#E7E7E5] text-[#191919] shrink-0">
          Durasi Standar: 120 Menit
        </span>
      </div>

      {/* Alur Sesi 120 Menit */}
      <div className="ui-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#191919]" strokeWidth={1.75} />
          <h3 className="text-[14px] font-semibold text-[#191919]">
            Alur Sesi FGD (120 Menit)
          </h3>
        </div>
        <p className="text-[12px] text-[#737373]">
          Peserta menulis secara individu di awal sesi (tanpa pekerjaan rumah dan tanpa nama) untuk mencegah <em>groupthink</em> dan dominasi peserta vokal.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px] text-left">
            <thead className="bg-[#F7F7F5] text-[#737373] text-[11px] uppercase tracking-wider border-b border-[#E7E7E5]">
              <tr>
                <th className="py-2 px-3">Tahap</th>
                <th className="py-2 px-3">Menit</th>
                <th className="py-2 px-3">Kode</th>
                <th className="py-2 px-3">Kegiatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEC]">
              {phases.map((p) => (
                <tr key={p.code} className="hover:bg-[#F7F7F5] transition-colors">
                  <td className="py-2 px-3 font-medium text-[#191919] tabular-nums">
                    {p.order}
                  </td>
                  <td className="py-2 px-3 font-medium text-[#191919] whitespace-nowrap tabular-nums">
                    {p.start}–{p.end}
                  </td>
                  <td className="py-2 px-3 font-mono text-[11px] text-[#737373]">
                    {p.code}
                  </td>
                  <td className="py-2 px-3 text-[#191919]">{p.title}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Skrip Pembukaan */}
      {script && (
        <div className="ui-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-[#191919]">
              Skrip Pembukaan Fasilitator
            </h3>
            <button
              type="button"
              onClick={handleCopyScript}
              className="ui-btn-secondary px-3 py-1.5 text-[12px]"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#39835D]" strokeWidth={1.75} />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Salin Skrip
                </>
              )}
            </button>
          </div>
          <blockquote className="p-3.5 rounded-[8px] bg-[#F7F7F5] border border-[#E7E7E5] text-[12px] text-[#191919] leading-relaxed">
            {script}
          </blockquote>
        </div>
      )}

      {/* Prinsip Etik & Tata Tertib + Pantangan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="ui-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#191919]" strokeWidth={1.75} />
            <h3 className="text-[14px] font-semibold text-[#191919]">
              Prinsip Etik &amp; Tata Tertib ({rules.length})
            </h3>
          </div>
          <ol className="list-decimal pl-4 space-y-1.5 text-[12px] text-[#191919] leading-relaxed">
            {rules.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ol>
        </div>

        <div className="space-y-4">
          {/* Peran Pelaksana */}
          <div className="ui-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#191919]" strokeWidth={1.75} />
              <h3 className="text-[14px] font-semibold text-[#191919]">
                Peran &amp; Batasan Pelaksana
              </h3>
            </div>
            <div className="space-y-2.5">
              {roles.map((role) => (
                <div
                  key={role.code}
                  className="p-3 rounded-[8px] border border-[#E7E7E5] bg-[#F7F7F5]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#191919]">
                      {role.code.replace(/_/g, " ")}
                    </span>
                    {role.who_suggested && (
                      <span className="text-[11px] text-[#737373]">
                        Usulan: {role.who_suggested}
                      </span>
                    )}
                    {role.optional && (
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-[#FFFFFF] border border-[#E7E7E5] text-[#737373]">
                        Opsional
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-[#737373] mt-1">{role.duty}</p>
                  {role.constraints && role.constraints.length > 0 && (
                    <p className="text-[11px] text-[#191919] mt-1">
                      Syarat: {role.constraints.join(" • ")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Pola Pertanyaan yang Dihindari */}
          {forbidden.length > 0 && (
            <div className="ui-card p-5 space-y-2.5">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#B98535]" strokeWidth={1.75} />
                <h3 className="text-[14px] font-semibold text-[#191919]">
                  Pertanyaan yang Harus Dihindari
                </h3>
              </div>
              <div className="space-y-1.5">
                {forbidden.map((f, i) => (
                  <div
                    key={i}
                    className="flex items-start justify-between gap-3 text-[12px] py-1.5 border-b border-[#EEEEEC] last:border-b-0"
                  >
                    <code className="text-[11px] px-1.5 py-0.5 rounded bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]">
                      &quot;{f.pattern}&quot;
                    </code>
                    <span className="text-[#737373] text-right">{f.reason}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Kalender Kerja & Ceklis Persiapan */}
      <div className="ui-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <CheckSquare className="w-4 h-4 text-[#191919]" strokeWidth={1.75} />
          <h3 className="text-[14px] font-semibold text-[#191919]">
            Kalender Kerja &amp; Ceklis Persiapan (H-14 s.d. H+14)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px] text-left">
            <thead className="bg-[#F7F7F5] text-[#737373] text-[11px] uppercase tracking-wider border-b border-[#E7E7E5]">
              <tr>
                <th className="py-2 px-3">Waktu</th>
                <th className="py-2 px-3">Kegiatan</th>
                <th className="py-2 px-3">Bukti Pelaksanaan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEC]">
              {checklist.map((c, i) => (
                <tr key={i} className="hover:bg-[#F7F7F5] transition-colors">
                  <td className="py-2 px-3 font-semibold text-[#191919] whitespace-nowrap">
                    {c.when}
                  </td>
                  <td className="py-2 px-3 text-[#191919]">{c.item}</td>
                  <td className="py-2 px-3 text-[#737373]">{c.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Aturan Analisis Pasca-FGD */}
      {analysis && (
        <div className="ui-card p-5 space-y-3">
          <h3 className="text-[14px] font-semibold text-[#191919]">
            Aturan Analisis &amp; Klasifikasi Temuan Pasca-FGD
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
            <div className="p-3 rounded-[8px] bg-[#F7F7F5] border border-[#E7E7E5]">
              <p className="font-semibold text-[#191919]">Tema Kuat</p>
              <p className="text-[#737373] mt-1">{analysis.strong_theme}</p>
            </div>
            <div className="p-3 rounded-[8px] bg-[#F7F7F5] border border-[#E7E7E5]">
              <p className="font-semibold text-[#191919]">Tema Tunggal</p>
              <p className="text-[#737373] mt-1">{analysis.single_theme}</p>
            </div>
            <div className="p-3 rounded-[8px] bg-[#F7F7F5] border border-[#E7E7E5]">
              <p className="font-semibold text-[#191919]">Satuan Pelaporan</p>
              <p className="text-[#737373] mt-1">{analysis.frequency_unit}</p>
            </div>
          </div>
          {analysis.classification && (
            <div className="flex flex-wrap gap-2 pt-1">
              {Object.entries(analysis.classification).map(([code, desc]) => (
                <span
                  key={code}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] bg-[#FFFFFF] border border-[#E7E7E5] text-[#191919]"
                >
                  <strong className="font-semibold">Golongan {code}:</strong>{" "}
                  <span className="text-[#737373]">{desc}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
