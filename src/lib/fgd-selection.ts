export type UnitSatisfactionTier = "RENDAH" | "SEDANG" | "TINGGI" | "UMUM";

export interface UnitSelectionMeta {
  tier: UnitSatisfactionTier;
  isSmallUnit: boolean;
  activeEmployees: number;
}

export interface EmployeeCandidate {
  nip: string;
  nama: string;
  job_level: string;
  unit_id?: number | null;
  unit_name: string | null;
  tenure_years?: number | null;
}

export interface RecommendedParticipant {
  nip: string;
  nama: string;
  job_level: string;
  unit_name: string;
  tenure_years: number | null;
  unit_tier: UnitSatisfactionTier;
  is_small_unit: boolean;
  slot_type: "UTAMA" | "CADANGAN";
  slot_number: number;
  session_code: string;
  reason: string;
}

export interface SessionRecommendationBucket {
  session_code: string;
  main: RecommendedParticipant[];
  reserve: RecommendedParticipant[];
  units_represented: number;
  tier_counts: Record<UnitSatisfactionTier, number>;
  small_unit_count: number;
}

export interface GroupRecommendationResult {
  policy_note: string | null;
  summary_reason: string;
  units_total: number;
  units_represented: number;
  by_session: Record<string, SessionRecommendationBucket>;
}

const TIER_LABEL: Record<UnitSatisfactionTier, string> = {
  RENDAH: "Rendah",
  SEDANG: "Sedang",
  TINGGI: "Tinggi",
  UMUM: "Belum Ada Agregat Unit",
};

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function interleaveSmallAndLarge(
  units: string[],
  isSmallFn: (u: string) => boolean
): string[] {
  const small = units.filter(isSmallFn);
  const regular = units.filter((u) => !isSmallFn(u));
  const out: string[] = [];
  const maxLen = Math.max(small.length, regular.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < small.length) out.push(small[i]);
    if (i < regular.length) out.push(regular[i]);
  }
  return out;
}

export const MIN_FGD_TENURE_YEARS = 0.5; // > 6 bulan

/**
 * Memilih saran peserta FGD secara acak berstrata berdasarkan:
 * 1) Syarat kelayakan: masa kerja > 6 bulan (tenure_years > 0.5)
 * 2) Strata kepuasan agregat unit (Rendah / Sedang / Tinggi — BUKAN skor individu)
 * 3) Keterwakilan unit kecil & besar secara berimbang
 * 4) Bebas tumpang tindih antar sesi pada level yang dipecah
 */
export function buildStratifiedGroupRecommendations(params: {
  candidates: EmployeeCandidate[];
  groupCode: string | null;
  fgdPolicy: string | null;
  sessionCodesRaw: string | null;
  targetParticipants: number;
  unitMetaById?: Record<number, UnitSelectionMeta>;
  seed?: string;
}): GroupRecommendationResult {
  const {
    candidates,
    groupCode,
    fgdPolicy,
    sessionCodesRaw,
    targetParticipants,
    unitMetaById = {},
    seed = "sdm-cus-002-fgd",
  } = params;

  const eligibleCandidates = candidates.filter(
    (c) => Number(c.tenure_years ?? 0) > MIN_FGD_TENURE_YEARS
  );

  const uniqueUnits = Array.from(
    new Set(
      eligibleCandidates.map((c) => (c.unit_name || "Unit Lain").trim() || "Unit Lain")
    )
  ).sort((a, b) => a.localeCompare(b));

  if (fgdPolicy === "TIDAK_FGD" || groupCode === "LVL_AB") {
    return {
      policy_note:
        "Level A & B (Pengurus Yayasan) tidak diikutsertakan dalam FGD untuk menjaga kerahasiaan (n < 5) serta prinsip pemisahan atasan-bawahan. Gunakan wawancara individual terpisah bila diperlukan.",
      summary_reason:
        "Dikecualikan dari FGD berdasarkan aturan etik (Pemisahan Pimpinan Yayasan & ambang n < 5).",
      units_total: uniqueUnits.length,
      units_represented: 0,
      by_session: {},
    };
  }

  const sessionCodes = (sessionCodesRaw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const effectiveSessions = sessionCodes.length > 0 ? sessionCodes : ["SESI-1"];

  const mainQuota = Math.max(1, targetParticipants || 10);
  const reserveQuota = 2;
  const usedNips = new Set<string>();
  const bySession: Record<string, SessionRecommendationBucket> = {};
  const allRepresentedUnits = new Set<string>();
  const totalTierCounts: Record<UnitSatisfactionTier, number> = {
    RENDAH: 0,
    SEDANG: 0,
    TINGGI: 0,
    UMUM: 0,
  };
  let totalSmallUnitPicks = 0;

  for (const sessionCode of effectiveSessions) {
    const available = eligibleCandidates.filter((c) => !usedNips.has(c.nip));
    const unitBuckets = new Map<string, EmployeeCandidate[]>();
    const unitInfo = new Map<string, UnitSelectionMeta>();

    for (const emp of available) {
      const unit = (emp.unit_name || "Unit Lain").trim() || "Unit Lain";
      const arr = unitBuckets.get(unit) || [];
      arr.push(emp);
      unitBuckets.set(unit, arr);
      if (!unitInfo.has(unit)) {
        const meta = emp.unit_id ? unitMetaById[emp.unit_id] : undefined;
        unitInfo.set(
          unit,
          meta || { tier: "UMUM", isSmallUnit: false, activeEmployees: 0 }
        );
      }
    }

    // Urutkan kandidat di tiap unit secara deterministik berbasis seed
    for (const [unit, list] of unitBuckets.entries()) {
      list.sort((a, b) => {
        const ha = hashString(`${seed}:${sessionCode}:emp:${a.nip}`);
        const hb = hashString(`${seed}:${sessionCode}:emp:${b.nip}`);
        return ha - hb;
      });
      unitBuckets.set(unit, list);
    }

    // Kelompokkan unit ke dalam 4 strata (Rendah, Sedang, Tinggi, Umum)
    const tiers: UnitSatisfactionTier[] = ["RENDAH", "SEDANG", "TINGGI", "UMUM"];
    const tierQueues: Record<UnitSatisfactionTier, string[]> = {
      RENDAH: [],
      SEDANG: [],
      TINGGI: [],
      UMUM: [],
    };

    for (const tier of tiers) {
      const unitsInTier = Array.from(unitBuckets.keys())
        .filter((u) => unitInfo.get(u)?.tier === tier)
        .sort((a, b) => {
          const ha = hashString(`${seed}:${sessionCode}:unit:${a}`);
          const hb = hashString(`${seed}:${sessionCode}:unit:${b}`);
          return ha - hb;
        });
      // Selang-seling unit kecil dan unit besar agar unit kecil selalu terwakili sejak putaran 1
      tierQueues[tier] = interleaveSmallAndLarge(
        unitsInTier,
        (u) => Boolean(unitInfo.get(u)?.isSmallUnit)
      );
    }

    const picked: Array<{
      emp: EmployeeCandidate;
      unit: string;
      meta: UnitSelectionMeta;
    }> = [];
    const totalNeeded = mainQuota + reserveQuota;

    // Putaran berstrata: rotasi Rendah -> Sedang -> Tinggi -> Umum, 1 kandidat per unit per putaran
    const tierCursor: Record<UnitSatisfactionTier, number> = {
      RENDAH: 0,
      SEDANG: 0,
      TINGGI: 0,
      UMUM: 0,
    };

    while (picked.length < totalNeeded) {
      let addedInCycle = 0;
      for (const tier of tiers) {
        if (picked.length >= totalNeeded) break;
        const queue = tierQueues[tier];
        if (queue.length === 0) continue;

        let tried = 0;
        while (tried < queue.length) {
          const idx = tierCursor[tier] % queue.length;
          tierCursor[tier] = idx + 1;
          const unit = queue[idx];
          const list = unitBuckets.get(unit)!;
          const nextEmp = list.shift();
          if (nextEmp) {
            picked.push({
              emp: nextEmp,
              unit,
              meta: unitInfo.get(unit)!,
            });
            usedNips.add(nextEmp.nip);
            addedInCycle++;
            break;
          }
          tried++;
        }
      }
      if (addedInCycle === 0) break;
    }

    const main: RecommendedParticipant[] = [];
    const reserve: RecommendedParticipant[] = [];
    const sessionUnits = new Set<string>();
    const sessionTierCounts: Record<UnitSatisfactionTier, number> = {
      RENDAH: 0,
      SEDANG: 0,
      TINGGI: 0,
      UMUM: 0,
    };
    let sessionSmallCount = 0;

    picked.forEach((item, idx) => {
      const isMain = idx < mainQuota;
      const slotNumber = isMain ? idx + 1 : idx - mainQuota + 1;
      const unitCountOnLevel = eligibleCandidates.filter(
        (c) => ((c.unit_name || "Unit Lain").trim() || "Unit Lain") === item.unit
      ).length;
      const tenureInfo =
        item.emp.tenure_years && item.emp.tenure_years > 0
          ? `, masa kerja ${Number(item.emp.tenure_years).toFixed(1)} thn (> 6 bln)`
          : "";
      const smallTag = item.meta.isSmallUnit ? " [Unit Kecil]" : "";
      const tierTag = `Strata unit: ${TIER_LABEL[item.meta.tier]}`;

      const reason = isMain
        ? `Utama #${slotNumber} (${sessionCode}) — Perwakilan unit ${item.unit}${smallTag} (${tierTag}; ${unitCountOnLevel} pegawai di level ini${tenureInfo}); dipilih acak berstrata dari roster aktif tanpa skor individu.`
        : `Cadangan #${slotNumber} (${sessionCode}) — Pengganti dari unit ${item.unit}${smallTag} (${tierTag}${tenureInfo}) apabila ada peserta utama yang berhalangan.`;

      const rec: RecommendedParticipant = {
        nip: item.emp.nip,
        nama: item.emp.nama,
        job_level: item.emp.job_level,
        unit_name: item.unit,
        tenure_years: item.emp.tenure_years ?? null,
        unit_tier: item.meta.tier,
        is_small_unit: item.meta.isSmallUnit,
        slot_type: isMain ? "UTAMA" : "CADANGAN",
        slot_number: slotNumber,
        session_code: sessionCode,
        reason,
      };

      sessionUnits.add(item.unit);
      allRepresentedUnits.add(item.unit);
      sessionTierCounts[item.meta.tier]++;
      totalTierCounts[item.meta.tier]++;
      if (item.meta.isSmallUnit) {
        sessionSmallCount++;
        totalSmallUnitPicks++;
      }

      if (isMain) main.push(rec);
      else reserve.push(rec);
    });

    bySession[sessionCode] = {
      session_code: sessionCode,
      main,
      reserve,
      units_represented: sessionUnits.size,
      tier_counts: sessionTierCounts,
      small_unit_count: sessionSmallCount,
    };
  }

  const totalMainPicked = Object.values(bySession).reduce(
    (s, b) => s + b.main.length,
    0
  );
  const totalReservePicked = Object.values(bySession).reduce(
    (s, b) => s + b.reserve.length,
    0
  );

  const summaryReason =
    candidates.length === 0
      ? "Belum ada pegawai aktif yang dipadankan ke kelompok level ini."
      : eligibleCandidates.length === 0
      ? `Tidak ada pegawai dengan masa kerja > 6 bulan dari ${candidates.length} pegawai aktif pada level ini.`
      : `Syarat masa kerja > 6 bulan (${eligibleCandidates.length} memenuhi syarat dari ${candidates.length} pegawai aktif pada ${uniqueUnits.length} unit kerja). Acak berstrata lintas spektrum unit (Rendah: ${totalTierCounts.RENDAH}, Sedang: ${totalTierCounts.SEDANG}, Tinggi: ${totalTierCounts.TINGGI}${
          totalTierCounts.UMUM > 0 ? `, Umum: ${totalTierCounts.UMUM}` : ""
        }; Unit Kecil: ${totalSmallUnitPicks}) tanpa skor survei individu. Terpilih ${totalMainPicked} utama + ${totalReservePicked} cadangan mewakili ${allRepresentedUnits.size} unit${
          effectiveSessions.length > 1
            ? ` (${effectiveSessions.join(" & ")} tanpa tumpang tindih)`
            : ""
        }.`;

  return {
    policy_note: null,
    summary_reason: summaryReason,
    units_total: uniqueUnits.length,
    units_represented: allRepresentedUnits.size,
    by_session: bySession,
  };
}
