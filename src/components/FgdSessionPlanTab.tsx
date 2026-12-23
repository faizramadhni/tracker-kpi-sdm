"use client";

import { Fragment, useState } from "react";
import { CalendarClock, CalendarPlus, Download, Filter, Info, Lock, Users } from "lucide-react";
import FgdGroupCandidatesPanel, {
  type LockedParticipant,
} from "./FgdGroupCandidatesPanel";
import type {
  EmployeeCandidate,
  GroupRecommendationResult,
  RecommendedParticipant,
} from "@/lib/fgd-selection";

export interface FgdSessionPlan {
  id: number;
  code: string;
  label: string;
  job_group_codes: string;
  subgroup: string | null;
  priority: number;
  focus_dimensions: string;
  modules: string;
  duration_minutes: number;
  target_main: number;
  target_reserve: number;
}

export interface FgdGroupPolicy {
  id: number;
  code?: string | null;
  name: string;
  fgd_policy?: string | null;
  alternative_policy?: string | null;
  policy_reason?: string | null;
  merge_with?: string | null;
  session_codes?: string | null;
  candidates?: EmployeeCandidate[];
  recommendations?: GroupRecommendationResult | null;
}

export interface ParticipantSelectionRule {
  method?: string;
  source?: string;
  main?: number;
  reserve?: number;
  no_overlap_between_sessions?: boolean;
  exclude?: string[];
}

const LEVEL_BOTTOM_UP_ORDER: Record<string, number> = {
  LVL_H: 1,
  LVL_G: 2,
  LVL_F: 3,
  LVL_E: 4,
  LVL_D: 5,
  LVL_C: 6,
  LVL_AB: 7,
};

function getPlanBottomUpRank(jobGroupCodes: string): number {
  const firstCode = jobGroupCodes.split(",")[0]?.trim().toUpperCase() || "";
  return LEVEL_BOTTOM_UP_ORDER[firstCode] ?? 99;
}

export default function FgdSessionPlanTab({
  plans,
  groups,
  selectionRule,
  coreCountBySession,
  lockedCountByPlan = {},
  lockedParticipantsByPlan = {},
  canEdit = false,
  onReshuffle,
  onLockParticipants,
  onUnlockParticipants,
  onUpdateParticipantStatus,
  onScheduleSession,
  onSelectSessionQuestions,
}: {
  plans: FgdSessionPlan[];
  groups: FgdGroupPolicy[];
  selectionRule?: ParticipantSelectionRule;
  coreCountBySession: Record<string, number>;
  lockedCountByPlan?: Record<string, number>;
  lockedParticipantsByPlan?: Record<string, LockedParticipant[]>;
  canEdit?: boolean;
  onReshuffle?: () => void;
  onLockParticipants?: (
    planCode: string,
    participants: RecommendedParticipant[]
  ) => Promise<void>;
  onUnlockParticipants?: (planCode: string) => Promise<void>;
  onUpdateParticipantStatus?: (id: number, status: string) => Promise<void>;
  onScheduleSession?: (plan: FgdSessionPlan, matchedGroupId?: number) => void;
  onSelectSessionQuestions: (sessionCode: string) => void;
}) {
  const [expandedSession, setExpandedSession] = useState<string | null>(null);
  const sortedPlans = [...plans].sort(
    (a, b) =>
      getPlanBottomUpRank(a.job_group_codes) -
        getPlanBottomUpRank(b.job_group_codes) || a.id - b.id
  );
  return (
    <div className="space-y-4">
      {/* Ringkasan Rencana 7 Sesi FGD */}
      <div className="ui-card p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#25313D]" strokeWidth={1.75} />
              <h2 className="text-[15px] font-semibold text-[#25313D]">
                Rencana 7 Sesi FGD (FGD-1 s.d. FGD-7)
              </h2>
            </div>
            <p className="text-[12px] text-[#64748B] mt-1">
              Desain sesi berdasarkan pemetaan level jabatan, fokus aspek terendah, modul pertanyaan, dan aturan pemisahan atasan-bawahan.
            </p>
          </div>
          <span className="inline-flex items-center px-2.5 py-1 rounded-[6px] text-[11px] font-medium bg-[#F3F8FC] border border-[#DCE6EE] text-[#25313D] shrink-0">
            {plans.length} Sesi Terencana
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[12px] text-left">
            <thead className="bg-[#F3F8FC] text-[#64748B] text-[11px] uppercase tracking-wider border-b border-[#DCE6EE]">
              <tr>
                <th className="py-2.5 px-3">Kode</th>
                <th className="py-2.5 px-3">Kelompok Sesi</th>
                <th className="py-2.5 px-3">Prioritas</th>
                <th className="py-2.5 px-3">Fokus Aspek</th>
                <th className="py-2.5 px-3">Modul</th>
                <th className="py-2.5 px-3">Peserta &amp; Durasi</th>
                <th className="py-2.5 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6EEF5]">
              {sortedPlans.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-4 px-3 text-center text-[#64748B]">
                    Belum ada rencana sesi FGD.
                  </td>
                </tr>
              ) : (
                sortedPlans.map((p) => {
                  const coreCount = coreCountBySession[p.code] || 0;
                  const lockedCount = lockedCountByPlan[p.code] || 0;
                  const isOpen = expandedSession === p.code;
                  const matchedGroup = groups.find(
                    (g) =>
                      (g.code && p.job_group_codes.split(",").includes(g.code)) ||
                      (g.session_codes || "").split(",").includes(p.code)
                  );
                  return (
                    <Fragment key={p.code}>
                      <tr className="hover:bg-[#F3F8FC] transition-colors">
                        <td className="py-3 px-3 font-semibold text-[#25313D] whitespace-nowrap">
                          {p.code}
                        </td>
                        <td className="py-3 px-3 min-w-[200px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-medium text-[#25313D]">{p.label}</p>
                            {lockedCount > 0 && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EEF6F1] text-[#39835D] border border-[#D0E6D9] text-[10px] font-medium">
                                <Lock className="w-2.5 h-2.5" strokeWidth={2} />
                                Terkunci ({lockedCount})
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#64748B] mt-0.5">
                            Level: {p.job_group_codes}
                            {p.subgroup ? ` • Subkelompok: ${p.subgroup}` : ""}
                          </p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium ${
                              p.priority === 1
                                ? "bg-[#4089B8] text-white"
                                : "bg-[#E5EFF6]/70 text-[#25313D] border border-[#DCE6EE]"
                            }`}
                          >
                            Prioritas {p.priority}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-[#25313D]">
                          {p.focus_dimensions.split(",").join(", ")}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex flex-wrap gap-1">
                            {p.modules.split(",").map((m) => (
                              <span
                                key={m}
                                className="px-1.5 py-0.5 rounded bg-[#F3F8FC] border border-[#DCE6EE] text-[11px] font-mono text-[#25313D]"
                              >
                                {m}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[#64748B] whitespace-nowrap tabular-nums">
                          {p.target_main} utama + {p.target_reserve} cadangan
                          <div className="text-[11px]">{p.duration_minutes} menit</div>
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canEdit && matchedGroup && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSession(isOpen ? null : p.code)
                                }
                                className="ui-btn-secondary px-2.5 py-1 text-[11px]"
                              >
                                <Users className="w-3 h-3" strokeWidth={1.75} />
                                {isOpen
                                  ? "Tutup Saran"
                                  : lockedCount > 0
                                  ? `Peserta (${lockedCount})`
                                  : "Saran Peserta"}
                              </button>
                            )}
                            {canEdit && onScheduleSession && (
                              <button
                                type="button"
                                onClick={() =>
                                  onScheduleSession(p, matchedGroup?.id)
                                }
                                className="ui-btn-secondary px-2.5 py-1 text-[11px]"
                              >
                                <CalendarPlus className="w-3 h-3" strokeWidth={1.75} />
                                Jadwalkan
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onSelectSessionQuestions(p.code)}
                              className="ui-btn-secondary px-2.5 py-1 text-[11px]"
                            >
                              <Filter className="w-3 h-3" strokeWidth={1.75} />
                              Pertanyaan ({coreCount} ★)
                            </button>
                            <a
                              href={`/api/fgd/questions-pdf?sessionCode=${encodeURIComponent(p.code)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="ui-btn-primary px-2.5 py-1 text-[11px]"
                            >
                              <Download className="w-3 h-3" strokeWidth={1.75} />
                              PDF
                            </a>
                          </div>
                        </td>
                      </tr>
                      {isOpen && canEdit && matchedGroup && (
                        <tr>
                          <td colSpan={7} className="bg-[#F3F8FC] px-4 pb-4 pt-1">
                            <FgdGroupCandidatesPanel
                              groupName={`${p.code}: ${p.label}`}
                              sessionCode={p.code}
                              candidates={matchedGroup.candidates || []}
                              recommendations={matchedGroup.recommendations}
                              lockedParticipants={lockedParticipantsByPlan[p.code] || []}
                              onReshuffle={onReshuffle}
                              onLockParticipants={onLockParticipants}
                              onUnlockParticipants={onUnlockParticipants}
                              onUpdateParticipantStatus={onUpdateParticipantStatus}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Kebijakan Level & Pengecualian Level A/B */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="ui-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-[#25313D]" strokeWidth={1.75} />
            <h3 className="text-[14px] font-semibold text-[#25313D]">
              Kebijakan Pengelompokan Level Jabatan
            </h3>
          </div>
          <div className="space-y-2">
            {groups.map((g) => (
              <div
                key={g.id}
                className="p-3 rounded-[10px] border border-[#DCE6EE] bg-[#F3F8FC] text-[12px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#25313D]">
                    {g.code ? `${g.code} — ` : ""}
                    {g.name}
                  </span>
                  {g.fgd_policy && (
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        g.fgd_policy === "TIDAK_FGD"
                          ? "bg-[#FAF4E8] text-[#B98535] border border-[#EDE0C2]"
                          : "bg-[#FFFFFF] text-[#25313D] border border-[#DCE6EE]"
                      }`}
                    >
                      {g.fgd_policy.replace(/_/g, " ")}
                    </span>
                  )}
                </div>
                {g.session_codes && (
                  <p className="text-[11px] text-[#64748B] mt-1">
                    Sesi terkait: <strong className="text-[#25313D]">{g.session_codes}</strong>
                    {g.merge_with ? ` (digabung dengan ${g.merge_with})` : ""}
                  </p>
                )}
                {g.alternative_policy && (
                  <p className="text-[11px] text-[#B98535] mt-1">
                    Alternatif: {g.alternative_policy}
                    {g.policy_reason ? ` — ${g.policy_reason}` : ""}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Aturan Seleksi Peserta (Manual/Roster) */}
        {selectionRule && (
          <div className="ui-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#25313D]" strokeWidth={1.75} />
              <h3 className="text-[14px] font-semibold text-[#25313D]">
                Ketentuan Seleksi Peserta (Roster Internal SDM)
              </h3>
            </div>
            <div className="space-y-2 text-[12px] text-[#25313D]">
              <div className="p-3 rounded-[10px] bg-[#F3F8FC] border border-[#DCE6EE] space-y-1">
                <p>
                  <strong className="font-semibold">Metode:</strong>{" "}
                  {selectionRule.method?.replace(/_/g, " ") || "Acak berstrata per unit"}
                </p>
                <p>
                  <strong className="font-semibold">Sumber Data:</strong>{" "}
                  {selectionRule.source || "employees (roster aktif), BUKAN dari data survei"}
                </p>
                <p>
                  <strong className="font-semibold">Kuota per Sesi:</strong>{" "}
                  {selectionRule.main ?? 10} peserta utama + {selectionRule.reserve ?? 2} cadangan
                  {selectionRule.no_overlap_between_sessions ? " (tanpa tumpang tindih antar sesi)" : ""}
                </p>
              </div>
              {selectionRule.exclude && selectionRule.exclude.length > 0 && (
                <div className="p-3 rounded-[10px] border border-[#DCE6EE] space-y-1">
                  <p className="font-semibold text-[#25313D]">Kriteria Pengecualian:</p>
                  <ul className="list-disc pl-4 text-[#64748B] space-y-0.5">
                    {selectionRule.exclude.map((ex, idx) => (
                      <li key={idx}>{ex}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
