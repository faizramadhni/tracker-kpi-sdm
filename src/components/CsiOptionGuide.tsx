"use client";

import { useState } from "react";
import { HelpCircle, ChevronDown, ChevronUp } from "lucide-react";

export default function CsiOptionGuide({
  defaultOpen = false,
}: {
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 rounded-lg transition-colors"
      >
        <span className="inline-flex items-center gap-1.5">
          <HelpCircle className="w-4 h-4 text-emerald-700 shrink-0" />
          Penjelasan Metode Perhitungan CSI (Proporsi Pegawai dengan CSI ≥ 80)
        </span>
        {open ? (
          <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-3 text-xs text-slate-700 leading-relaxed">
          <p className="text-slate-600">
            Skor survei (skala 1–5) dikonversi ke indeks 0–100% dengan rumus{" "}
            <span className="font-semibold text-slate-800">
              CSI = (Skor Rata-rata ÷ 5) × 100%
            </span>
            . Definisi &quot;puas&quot; ditetapkan berdasarkan{" "}
            <strong>persentase jumlah pegawai</strong> yang skor CSI pribadinya
            mencapai ambang batas minimal <strong>80</strong> (setara skala ≥
            4,00 dari 5).
          </p>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 space-y-1.5">
            <p className="font-bold text-emerald-900">
              Kelebihan &amp; Catatan Metode Proporsi CSI ≥ 80
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
              <li>
                <strong>Berbasis pemerataan (headcount):</strong> Memastikan
                mayoritas individu pegawai benar-benar puas, tidak tertutup oleh
                skor ekstrem tinggi dari sebagian kecil responden.
              </li>
              <li>
                <strong>Fokus intervensi jelas:</strong> Langsung terlihat
                berapa persen pegawai yang masih berada di bawah ambang 80 untuk
                ditindaklanjuti melalui FGD dan program perbaikan.
              </li>
              <li>
                <strong>Catatan interpretasi:</strong> Kenaikan skor di bawah
                ambang 80 (misal dari 65 ke 78) belum menambah persentase puas
                sebelum melewati batas 80.
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
