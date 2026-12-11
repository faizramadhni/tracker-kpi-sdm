export interface EmployeeCandidate {
  nip: string;
  nama: string;
  job_level: string;
  unit_name: string | null;
  tenure_years?: number | null;
}

export interface RecommendedParticipant {
  nip: string;
  nama: string;
  job_level: string;
  unit_name: string;
  tenure_years: number | null;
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
}

export interface GroupRecommendationResult {
  policy_note: string | null;
  summary_reason: string;
  units_total: number;
  units_represented: number;
  by_session: Record<string, SessionRecommendationBucket>;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Memilih saran peserta FGD secara acak berstrata per unit kerja dari roster aktif.
 * TIDAK pernah membaca atau menggunakan skor/status survei individu.
 */
export function buildStratifiedGroupRecommendations(params: {
  candidates: EmployeeCandidate[];
  groupCode: string | null;
  fgdPolicy: string | null;
  sessionCodesRaw: string | null;
  targetParticipants: number;
  seed?: string;
}): GroupRecommendationResult {
  const {
    candidates,
    groupCode,
    fgdPolicy,
    sessionCodesRaw,
    targetParticipants,
    seed = "sdm-cus-002-fgd",
  } = params;

  const uniqueUnits = Array.from(
    new Set(candidates.map((c) => (c.unit_name || "Unit Lain").trim() || "Unit Lain"))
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

  for (const sessionCode of effectiveSessions) {
    const available = candidates.filter((c) => !usedNips.has(c.nip));
    const unitBuckets = new Map<string, EmployeeCandidate[]>();

    for (const emp of available) {
      const unit = (emp.unit_name || "Unit Lain").trim() || "Unit Lain";
      const arr = unitBuckets.get(unit) || [];
      arr.push(emp);
      unitBuckets.set(unit, arr);
    }

    // Urutkan unit & kandidat dalam tiap unit secara deterministik berbasis seed
    const orderedUnits = Array.from(unitBuckets.keys()).sort((a, b) => {
      const ha = hashString(`${seed}:${sessionCode}:unit:${a}`);
      const hb = hashString(`${seed}:${sessionCode}:unit:${b}`);
      return ha - hb;
    });

    for (const unit of orderedUnits) {
      const list = unitBuckets.get(unit)!;
      list.sort((a, b) => {
        const ha = hashString(`${seed}:${sessionCode}:emp:${a.nip}`);
        const hb = hashString(`${seed}:${sessionCode}:emp:${b.nip}`);
        return ha - hb;
      });
    }

    const picked: Array<{ emp: EmployeeCandidate; unit: string; round: number }> = [];
    const totalNeeded = mainQuota + reserveQuota;
    let round = 1;

    while (picked.length < totalNeeded) {
      let addedInRound = 0;
      for (const unit of orderedUnits) {
        if (picked.length >= totalNeeded) break;
        const list = unitBuckets.get(unit)!;
        const nextEmp = list.shift();
        if (nextEmp) {
          picked.push({ emp: nextEmp, unit, round });
          usedNips.add(nextEmp.nip);
          addedInRound++;
        }
      }
      if (addedInRound === 0) break;
      round++;
    }

    const main: RecommendedParticipant[] = [];
    const reserve: RecommendedParticipant[] = [];
    const sessionUnits = new Set<string>();

    picked.forEach((item, idx) => {
      const isMain = idx < mainQuota;
      const slotNumber = isMain ? idx + 1 : idx - mainQuota + 1;
      const unitCountOnLevel = candidates.filter(
        (c) => ((c.unit_name || "Unit Lain").trim() || "Unit Lain") === item.unit
      ).length;
      const tenureInfo =
        item.emp.tenure_years && item.emp.tenure_years > 0
          ? `, masa kerja ${Number(item.emp.tenure_years).toFixed(1)} thn`
          : "";

      const reason = isMain
        ? `Utama #${slotNumber} (${sessionCode}) — Perwakilan unit ${item.unit} (${unitCountOnLevel} pegawai di level ini${tenureInfo}); dipilih acak berstrata dari roster aktif tanpa melihat skor survei.`
        : `Cadangan #${slotNumber} (${sessionCode}) — Pengganti dari unit ${item.unit}${tenureInfo} apabila ada peserta utama yang berhalangan/menolak.`;

      const rec: RecommendedParticipant = {
        nip: item.emp.nip,
        nama: item.emp.nama,
        job_level: item.emp.job_level,
        unit_name: item.unit,
        tenure_years: item.emp.tenure_years ?? null,
        slot_type: isMain ? "UTAMA" : "CADANGAN",
        slot_number: slotNumber,
        session_code: sessionCode,
        reason,
      };

      sessionUnits.add(item.unit);
      allRepresentedUnits.add(item.unit);
      if (isMain) main.push(rec);
      else reserve.push(rec);
    });

    bySession[sessionCode] = {
      session_code: sessionCode,
      main,
      reserve,
      units_represented: sessionUnits.size,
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
      : `Acak berstrata per unit dari ${candidates.length} pegawai aktif pada ${uniqueUnits.length} unit kerja (tanpa data survei). Terpilih ${totalMainPicked} peserta utama + ${totalReservePicked} cadangan yang mewakili ${allRepresentedUnits.size} unit${
          effectiveSessions.length > 1
            ? ` (terbagi ke ${effectiveSessions.join(" & ")} tanpa tumpang tindih)`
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
