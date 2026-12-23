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
    <div className="mt-3 rounded-[10px] border border-[#DCE6EE] bg-[#FFFFFF]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[12px] font-medium text-[#25313D] hover:bg-[#F3F8FC] rounded-[10px] transition-colors cursor-pointer"
      >
        <span className="inline-flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-[#64748B] shrink-0" strokeWidth={1.75} />
          Penjelasan Metode Perhitungan CSI (Proporsi Pegawai dengan CSI ≥ 80)
        </span>
        {open ? (
          <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 pt-3 border-t border-[#E6EEF5] space-y-3 text-[12px] text-[#64748B] leading-relaxed">
          <p>
            Skor survei (skala 1–5) dikonversi ke indeks 0–100% dengan rumus{" "}
            <span className="font-medium text-[#25313D]">
              CSI = (Skor Rata-rata ÷ 5) × 100%
            </span>
            . Definisi &quot;puas&quot; ditetapkan berdasarkan{" "}
            <strong className="font-medium text-[#25313D]">persentase jumlah pegawai</strong> yang skor CSI pribadinya
            mencapai ambang batas minimal <strong className="font-medium text-[#25313D]">80</strong> (setara skala ≥
            4,00 dari 5).
          </p>

          <div className="rounded-[10px] border border-[#DCE6EE] bg-[#F3F8FC] p-3.5 space-y-1.5">
            <p className="font-semibold text-[#25313D]">
              Kelebihan &amp; Catatan Metode Proporsi CSI ≥ 80
            </p>
            <ul className="list-disc pl-4 space-y-1 text-[#64748B]">
              <li>
                <strong className="font-medium text-[#25313D]">Berbasis pemerataan (headcount):</strong> Memastikan
                mayoritas individu pegawai benar-benar puas, tidak tertutup oleh
                skor ekstrem tinggi dari sebagian kecil responden.
              </li>
              <li>
                <strong className="font-medium text-[#25313D]">Fokus intervensi jelas:</strong> Langsung terlihat
                berapa persen pegawai yang masih berada di bawah ambang 80 untuk
                ditindaklanjuti melalui FGD dan program perbaikan.
              </li>
              <li>
                <strong className="font-medium text-[#25313D]">Catatan interpretasi:</strong> Kenaikan skor di bawah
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
