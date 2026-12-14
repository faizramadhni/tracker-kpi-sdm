"use client";

import { useMemo, useState } from "react";
import { Check, Copy, RefreshCw, Users } from "lucide-react";
import type {
  EmployeeCandidate,
  GroupRecommendationResult,
  RecommendedParticipant,
} from "@/lib/fgd-selection";

export default function FgdGroupCandidatesPanel({
  groupName,
  candidates,
  recommendations,
  onReshuffle,
}: {
  groupName: string;
  candidates: EmployeeCandidate[];
  recommendations: GroupRecommendationResult | null | undefined;
  onReshuffle?: () => void;
}) {
  const [view, setView] = useState<"recommended" | "all">("recommended");
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState(false);

  const sessionBuckets = useMemo(
    () => (recommendations ? Object.values(recommendations.by_session) : []),
    [recommendations]
  );

  const recommendedLookup = useMemo(() => {
    const map = new Map<string, RecommendedParticipant>();
    for (const bucket of sessionBuckets) {
      for (const p of [...bucket.main, ...bucket.reserve]) {
        map.set(p.nip, p);
      }
    }
    return map;
  }, [sessionBuckets]);

  const totalMain = sessionBuckets.reduce((s, b) => s + b.main.length, 0);
  const totalReserve = sessionBuckets.reduce((s, b) => s + b.reserve.length, 0);

  const filteredAll = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return candidates;
    return candidates.filter((c) =>
      `${c.nip} ${c.nama} ${c.unit_name || ""} ${c.job_level}`
        .toLowerCase()
        .includes(term)
    );
  }, [candidates, search]);

  async function handleCopyInvites() {
    if (sessionBuckets.length === 0) return;
    const lines: string[] = [`SARAN PESERTA FGD — ${groupName}`];
    for (const bucket of sessionBuckets) {
      lines.push(`\n[${bucket.session_code}]`);
      lines.push("Peserta Utama:");
      for (const p of bucket.main) {
        lines.push(`- #${p.slot_number} ${p.nama} (${p.nip}) — ${p.unit_name}`);
      }
      if (bucket.reserve.length > 0) {
        lines.push("Peserta Cadangan:");
        for (const p of bucket.reserve) {
          lines.push(`- Cadangan #${p.slot_number} ${p.nama} (${p.nip}) — ${p.unit_name}`);
        }
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="mt-3 p-3.5 rounded-[8px] border border-[#E7E7E5] bg-[#FFFFFF] space-y-3">
      {/* Sub-tabs & actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[6px] border border-[#E7E7E5] bg-[#F7F7F5] p-0.5">
          <button
            type="button"
            onClick={() => setView("recommended")}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-[5px] cursor-pointer transition-colors ${
              view === "recommended"
                ? "bg-[#FFFFFF] text-[#191919] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                : "text-[#737373] hover:text-[#191919]"
            }`}
          >
            Saran Dipanggil ({totalMain} Utama + {totalReserve} Cadangan)
          </button>
          <button
            type="button"
            onClick={() => setView("all")}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-[5px] cursor-pointer transition-colors ${
              view === "all"
                ? "bg-[#FFFFFF] text-[#191919] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                : "text-[#737373] hover:text-[#191919]"
            }`}
          >
            Semua di Level Ini ({candidates.length})
          </button>
        </div>

        {view === "recommended" && sessionBuckets.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {onReshuffle && (
              <button
                type="button"
                onClick={onReshuffle}
                className="ui-btn-secondary px-2.5 py-1 text-[11px]"
              >
                <RefreshCw className="w-3 h-3" strokeWidth={1.75} />
                Acak Ulang Saran
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyInvites}
              className="ui-btn-secondary px-2.5 py-1 text-[11px]"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-[#39835D]" strokeWidth={1.75} />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" strokeWidth={1.75} />
                  Salin Daftar
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* View 1: Saran Peserta & Alasan */}
      {view === "recommended" && (
        <div className="space-y-3">
          {recommendations?.policy_note ? (
            <div className="p-3 rounded-[7px] bg-[#FAF4E8] border border-[#EDE0C2] text-[12px] text-[#B98535]">
              <strong className="font-semibold">Kebijakan Pengecualian:</strong>{" "}
              {recommendations.policy_note}
            </div>
          ) : (
            <>
              {recommendations?.summary_reason && (
                <div className="p-2.5 rounded-[7px] bg-[#F7F7F5] border border-[#E7E7E5] text-[11px] text-[#737373] flex items-start gap-2">
                  <Users className="w-3.5 h-3.5 text-[#191919] shrink-0 mt-0.5" strokeWidth={1.75} />
                  <span>
                    <strong className="font-medium text-[#191919]">Dasar Pemilihan:</strong>{" "}
                    {recommendations.summary_reason}
                  </span>
                </div>
              )}

              {sessionBuckets.map((bucket) => {
                const combined = [...bucket.main, ...bucket.reserve];
                return (
                  <div key={bucket.session_code} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[#191919]">
                        {bucket.session_code} — {bucket.main.length} Utama +{" "}
                        {bucket.reserve.length} Cadangan
                      </span>
                      <span className="text-[11px] text-[#737373]">
                        Mewakili {bucket.units_represented} unit kerja
                      </span>
                    </div>
                    <div className="max-h-72 overflow-y-auto border border-[#E7E7E5] rounded-[7px]">
                      <table className="w-full text-[11px] text-left">
                        <thead className="bg-[#F7F7F5] text-[#737373] sticky top-0 border-b border-[#E7E7E5]">
                          <tr>
                            <th className="py-1.5 px-2">Status</th>
                            <th className="py-1.5 px-2">NIP &amp; Nama</th>
                            <th className="py-1.5 px-2">Unit</th>
                            <th className="py-1.5 px-2">Alasan Pemilihan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEEEEC]">
                          {combined.map((p) => (
                            <tr key={`${bucket.session_code}-${p.nip}`} className="hover:bg-[#F7F7F5]">
                              <td className="py-1.5 px-2 whitespace-nowrap align-top">
                                <span
                                  className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                    p.slot_type === "UTAMA"
                                      ? "bg-[#292929] text-white"
                                      : "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]"
                                  }`}
                                >
                                  {p.slot_type === "UTAMA"
                                    ? `Utama #${p.slot_number}`
                                    : `Cadangan #${p.slot_number}`}
                                </span>
                              </td>
                              <td className="py-1.5 px-2 align-top">
                                <p className="font-medium text-[#191919]">{p.nama}</p>
                                <p className="font-mono text-[10px] text-[#737373]">{p.nip}</p>
                              </td>
                              <td className="py-1.5 px-2 text-[#737373] align-top">
                                <p className="text-[#191919]">{p.unit_name}</p>
                                <div className="flex flex-wrap gap-1 mt-0.5">
                                  {p.unit_tier && p.unit_tier !== "UMUM" && (
                                    <span
                                      className={`px-1 py-0.2 rounded text-[9px] font-medium ${
                                        p.unit_tier === "RENDAH"
                                          ? "bg-[#FDF2F2] text-[#B42318] border border-[#F9D7D7]"
                                          : p.unit_tier === "SEDANG"
                                          ? "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]"
                                          : "bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9]"
                                      }`}
                                    >
                                      Unit {p.unit_tier === "RENDAH" ? "Rendah" : p.unit_tier === "SEDANG" ? "Sedang" : "Tinggi"}
                                    </span>
                                  )}
                                  {p.is_small_unit && (
                                    <span className="px-1 py-0.2 rounded text-[9px] font-medium bg-[#EFF4F8] text-[#527DA8] border border-[#D2E0EC]">
                                      Unit Kecil
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-1.5 px-2 text-[#737373] align-top">
                                {p.reason}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* View 2: Semua Pegawai di Level Ini */}
      {view === "all" && (
        <div className="space-y-2">
          <input
            type="text"
            placeholder="Cari nama, NIP, atau unit..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="ui-input w-full px-2.5 py-1.5 text-[12px]"
          />
          <div className="max-h-72 overflow-y-auto border border-[#E7E7E5] rounded-[7px]">
            <table className="w-full text-[11px] text-left">
              <thead className="bg-[#F7F7F5] text-[#737373] sticky top-0 border-b border-[#E7E7E5]">
                <tr>
                  <th className="py-1.5 px-2">NIP</th>
                  <th className="py-1.5 px-2">Nama</th>
                  <th className="py-1.5 px-2">Unit</th>
                  <th className="py-1.5 px-2">Status Saran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEEEC]">
                {filteredAll.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-3 px-2 text-center text-[#737373]">
                      Tidak ada pegawai yang sesuai pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredAll.map((c) => {
                    const rec = recommendedLookup.get(c.nip);
                    return (
                      <tr key={c.nip} className="hover:bg-[#F7F7F5]">
                        <td className="py-1.5 px-2 font-mono text-[#737373]">
                          {c.nip}
                        </td>
                        <td className="py-1.5 px-2 font-medium text-[#191919]">
                          {c.nama}
                        </td>
                        <td className="py-1.5 px-2 text-[#737373]">
                          {c.unit_name || "-"}
                        </td>
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          {rec ? (
                            <span
                              className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                rec.slot_type === "UTAMA"
                                  ? "bg-[#292929] text-white"
                                  : "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]"
                              }`}
                            >
                              {rec.slot_type === "UTAMA" ? "Utama" : "Cadangan"} ({rec.session_code})
                            </span>
                          ) : Number(c.tenure_years ?? 0) <= 0.5 ? (
                            <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#F7F7F5] text-[#737373] border border-[#E7E7E5]">
                              Masa kerja ≤ 6 bln
                            </span>
                          ) : (
                            <span className="text-[#737373]">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
