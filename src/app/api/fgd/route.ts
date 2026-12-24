import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, getDb, queryAll, queryOne, withTransaction, logAudit } from "@/lib/db";
import { upsertFgdSeed } from "@/lib/fgd-seed";
import {
  buildStratifiedGroupRecommendations,
  type UnitSelectionMeta,
  type UnitSatisfactionTier,
} from "@/lib/fgd-selection";
import { calculateThemeRelevanceScore } from "@/lib/fgd-transcript-analyzer";
import { sanitizePiiFromText } from "@/lib/report-model";
import {
  normalizeThemeStatus,
  resolveThemeStatusAfterEdit,
  parseThemeEvidence,
  hasThemeEvidence,
} from "@/lib/fgd-governance";
import {
  computeCrossSessionThemeRanking,
  computeCrossSessionThemeRankingV2,
  computeCrossSessionThemeRankingV3,
  isThemeCompleteForApproval,
  normalizeThemeSourceLabel,
  normalizeTriangulationStatus,
  THEME_MAPPING_SUGGESTIONS,
  type ThemeVoteRow,
  type ThemeVoteRowV2,
} from "@/lib/fgd-ranking";
import { computeSessionCompleteness } from "@/lib/fgd-efficiency";

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  const isAdminOrSuper = user.role === "SUPER_ADMIN" || user.role === "ADMIN";
  const isPimpinan = !isAdminOrSuper;
  const { searchParams } = new URL(req.url);
  const selectionSeed = searchParams.get("seed")?.trim() || "sdm-cus-002-fgd";

  const gatesRows = await queryAll<{ code: string; status: string }>(
    "SELECT code, status FROM decision_gates WHERE code IN ('C', 'D')"
  );
  const gates: Record<string, boolean> = {};
  for (const g of gatesRows) gates[g.code] = g.status === "TERPENUHI";

  const rawGroups = await queryAll<{
    id: number;
    code: string | null;
    name: string;
    level_mapping_desc: string;
    mapped_job_levels: string | null;
    target_participants: number;
    sort_order: number;
    fgd_policy: string | null;
    alternative_policy: string | null;
    policy_reason: string | null;
    merge_with: string | null;
    session_codes: string | null;
  }>("SELECT * FROM fgd_job_groups ORDER BY sort_order ASC, id ASC");

  const jobLevels = await queryAll<{ job_level: string; cnt: number }>(
    "SELECT job_level, COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif' GROUP BY job_level ORDER BY job_level ASC"
  );

  const levelCountMap = new Map<string, number>();
  for (const jl of jobLevels) {
    levelCountMap.set(String(jl.job_level).trim().toLowerCase(), Number(jl.cnt));
  }

  // ATURAN KERAHASIAAN: Daftar kandidat & saran peserta per level hanya untuk Bidang SDM (diblokir untuk PIMPINAN/VISITOR)
  const allEmployees = isPimpinan
    ? []
    : await queryAll<{
        nip: string;
        nama: string;
        job_level: string;
        unit_id: number | null;
        unit_name: string | null;
        tenure_years: number | null;
      }>(
        `
        SELECT e.nip, e.nama, e.job_level, e.unit_id, COALESCE(u.name, '-') as unit_name, e.tenure_years
        FROM employees e
        LEFT JOIN units u ON e.unit_id = u.id
        WHERE e.is_active = 1 AND e.employment_status = 'Aktif'
        ORDER BY u.name ASC, e.nama ASC
      `
      );

  // Hitung strata kepuasan agregat unit (RENDAH/SEDANG/TINGGI) & klasifikasi Unit Kecil (tanpa skor individu)
  const unitMetaById: Record<number, UnitSelectionMeta> = {};
  if (!isPimpinan) {
    const thresholdRow = await queryOne<{ value: string }>(
      "SELECT value FROM system_settings WHERE `key` = 'min_respondent_threshold'"
    );
    const minThreshold = Number(thresholdRow?.value || 5);

    const allUnits = await queryAll<{
      id: number;
      active_employees: number;
    }>("SELECT id, active_employees FROM units");

    const activeSizes = allUnits
      .map((u) => Number(u.active_employees || 0))
      .filter((n) => n > 0)
      .sort((a, b) => a - b);
    const medianSize =
      activeSizes.length > 0
        ? activeSizes[Math.floor(activeSizes.length / 2)]
        : 40;

    const unitAggs = await queryAll<{
      unit_id: number;
      avg_csi: number | null;
      respondent_count: number;
    }>(
      `SELECT unit_id, avg_csi, respondent_count
       FROM survey_aggregate_results
       WHERE round = 'P1'
         AND unit_id IS NOT NULL
         AND dimension = 'Ringkasan CSI Unit'
         AND avg_csi IS NOT NULL`
    );

    const validAggs = unitAggs
      .filter((a) => a.avg_csi !== null)
      .sort((a, b) => Number(a.avg_csi) - Number(b.avg_csi));

    const tierByUnitId = new Map<number, UnitSatisfactionTier>();
    if (validAggs.length > 0) {
      const third = Math.max(1, Math.ceil(validAggs.length / 3));
      validAggs.forEach((a, idx) => {
        let tier: UnitSatisfactionTier = "TINGGI";
        if (idx < third) tier = "RENDAH";
        else if (idx < third * 2) tier = "SEDANG";
        tierByUnitId.set(Number(a.unit_id), tier);
      });
    }

    for (const u of allUnits) {
      const size = Number(u.active_employees || 0);
      unitMetaById[u.id] = {
        tier: tierByUnitId.get(u.id) || "UMUM",
        isSmallUnit: size > 0 && size <= medianSize,
        activeEmployees: size,
      };
    }
  }

  const groups = rawGroups.map((g) => {
    const mapped = (g.mapped_job_levels || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const mappedLower = new Set(mapped.map((m) => m.toLowerCase()));
    const matchedEmployeeCount = mapped.reduce(
      (sum, lvl) => sum + (levelCountMap.get(lvl.toLowerCase()) || 0),
      0
    );
    const candidates = isPimpinan
      ? []
      : allEmployees.filter((emp) =>
          mappedLower.has(String(emp.job_level).trim().toLowerCase())
        );
    const recommendations = isPimpinan
      ? null
      : buildStratifiedGroupRecommendations({
          candidates,
          groupCode: g.code ?? null,
          fgdPolicy: g.fgd_policy ?? null,
          sessionCodesRaw: g.session_codes ?? null,
          targetParticipants: Number(g.target_participants || 10),
          unitMetaById,
          seed: selectionSeed,
        });
    return {
      ...g,
      mapped_levels: mapped,
      matched_employee_count: matchedEmployeeCount,
      candidates,
      recommendations,
    };
  });

  const rawQuestions = await queryAll<Record<string, unknown>>(
    `
      SELECT q.*, g.name as group_name
      FROM fgd_questions q
      LEFT JOIN fgd_job_groups g ON q.target_group_id = g.id
      ORDER BY q.sort_order ASC, q.dimension ASC, q.id ASC
    `
  );

  // ATURAN KERAHASIAAN: evidence_note_sdm_only tidak boleh dikirim ke PIMPINAN/VISITOR
  const questions = rawQuestions.map((q) => {
    if (isPimpinan) {
      const { evidence_note_sdm_only: _omit, ...safeQ } = q;
      return safeQ;
    }
    return q;
  });

  const sessionPlans = await queryAll(
    "SELECT * FROM fgd_session_plans ORDER BY sort_order ASC, id ASC"
  );

  const rawProtocolConfigs = await queryAll<{
    config_key: string;
    config_json: string;
  }>("SELECT config_key, config_json FROM fgd_protocol_configs");
  const protocolConfigs: Record<string, unknown> = {};
  for (const row of rawProtocolConfigs) {
    try {
      protocolConfigs[row.config_key] = JSON.parse(row.config_json);
    } catch {
      protocolConfigs[row.config_key] = row.config_json;
    }
  }

  const rawSessions = await queryAll<Record<string, unknown>>(
    `
      SELECT s.*, g.name as group_name,
             COALESCE(s.is_simulation, 0) as is_simulation,
             CASE WHEN trf.session_id IS NOT NULL THEN 1 ELSE 0 END as has_transcript
      FROM fgd_sessions s
      JOIN fgd_job_groups g ON s.group_id = g.id
      LEFT JOIN (SELECT DISTINCT session_id FROM fgd_transcripts WHERE COALESCE(is_current, 1) = 1) trf
        ON trf.session_id = s.id
      ORDER BY s.session_date ASC, s.id ASC
    `
  );

  const notes = await queryAll(
    `
      SELECT n.*, q.core_question
      FROM fgd_notes n
      LEFT JOIN fgd_questions q ON n.question_id = q.id
      ORDER BY n.id DESC
    `
  );

  const themes = await queryAll<{
    id: number;
    session_id: number;
    theme_category: string;
    frequency: number;
    sticker_count: number;
    anonymized_quote: string;
    impact_note: string | null;
    root_cause_note: string | null;
    proposed_solution: string | null;
    action_category: string | null;
    is_strong_theme: number;
    csi_dimension: string | null;
    source_type: string | null;
    team_urgency_score: number | null;
    consensus_level: string | null;
    relevance_score: number | null;
    quote_approved?: number;
    theme_status?: string | null;
    mapping_status?: string | null;
    mapped_aspect?: string | null;
    mapped_items?: string | null;
    mapping_confirmed_by?: string | null;
    mapping_confirmed_at?: string | null;
    status_triangulasi?: string | null;
    bukti_triangulasi?: string | null;
    situasi?: string | null;
    perbedaan_pendapat?: string | null;
    keyakinan?: string | null;
    keyakinan_alasan?: string | null;
    bukti?: string | null;
    analysis_source?: string | null;
    linked_survey_items?: string | null;
    is_superseded?: number;
    evidence_verification_status?: string | null;
    group_name: string;
  }>(
    `
      SELECT t.*, g.name as group_name
      FROM fgd_qualitative_themes t
      JOIN fgd_sessions s ON t.session_id = s.id
      JOIN fgd_job_groups g ON s.group_id = g.id
      WHERE t.deleted_at IS NULL AND COALESCE(t.is_superseded, 0) = 0
      ORDER BY t.session_id ASC, t.id DESC
    `
  );

  const voteRows = await queryAll<ThemeVoteRowV2 & { plan_code?: string | null }>(
    `SELECT v.session_id, s.plan_code, v.theme_id, v.theme_category,
            v.cards_green, v.cards_yellow, v.cards_blue, v.stickers, v.tradeoff_votes,
            v.sticker_record_status
     FROM fgd_theme_votes v
     LEFT JOIN fgd_sessions s ON v.session_id = s.id`
  );

  const fgdModeRow = await queryOne<{ value: string }>(
    "SELECT value FROM system_settings WHERE `key` = 'fgd_data_mode'"
  );
  const isRealMode = fgdModeRow?.value === "REAL";
  const simSessionIds = new Set(
    rawSessions.filter((s) => Number(s.is_simulation) === 1).map((s) => Number(s.id))
  );
  const themesForRanking = isRealMode
    ? themes.filter(
        (t) => Number((t as { is_simulation?: number }).is_simulation || 0) !== 1 && !simSessionIds.has(t.session_id)
      )
    : themes;
  const activeSessionsForRanking = isRealMode
    ? rawSessions.filter((s) => Number(s.is_simulation) !== 1)
    : rawSessions;
  const sessionPlanMap: Record<number, string> = {};
  for (const s of rawSessions) {
    sessionPlanMap[Number(s.id)] = String(s.plan_code || `FGD-${s.id}`);
  }

  const rankedThemes = computeCrossSessionThemeRanking(
    themesForRanking.map((t) => ({
      id: t.id,
      session_id: t.session_id,
      plan_code: sessionPlanMap[t.session_id],
      theme_category: t.theme_category,
      frequency: t.frequency,
      csi_dimension: t.csi_dimension,
      mapped_aspect: t.mapped_aspect,
      action_category: t.action_category,
      anonymized_quote: t.quote_approved === 1 ? sanitizePiiFromText(t.anonymized_quote || "", []) : "",
      quote_approved: t.quote_approved,
      mapping_status: t.mapping_status,
    })),
    isRealMode ? voteRows.filter((v) => !simSessionIds.has(v.session_id)) : voteRows,
    activeSessionsForRanking.length || 1,
    sessionPlanMap
  );

  const rankingV2Themes = themes.map((t) => ({
    id: t.id,
    session_id: t.session_id,
    plan_code: sessionPlanMap[t.session_id],
    theme_category: t.theme_category,
    frequency: t.frequency,
    csi_dimension: t.csi_dimension,
    mapped_aspect: t.mapped_aspect,
    action_category: t.action_category,
    anonymized_quote: t.quote_approved === 1 ? sanitizePiiFromText(t.anonymized_quote || "", []) : "",
    quote_approved: t.quote_approved,
    mapping_status: t.mapping_status,
    theme_status: t.theme_status,
    source_type: t.source_type,
    analysis_source: t.analysis_source,
    team_urgency_score: t.team_urgency_score,
    consensus_level: t.consensus_level,
    is_superseded: t.is_superseded,
    is_simulation: (t as { is_simulation?: number }).is_simulation,
    evidence_verification_status: t.evidence_verification_status,
  }));

  const sessionMetasForV2 = rawSessions.map((s) => ({
    id: Number(s.id),
    status: String(s.status || "Terjadwal"),
    is_simulation: Number(s.is_simulation || 0),
  }));

  const rankedThemesV2Official = computeCrossSessionThemeRankingV2({
    themes: rankingV2Themes,
    votes: voteRows,
    sessions: sessionMetasForV2,
    mode: "OFFICIAL_RESULTS",
    isRealMode,
    sessionPlanCodeMap: sessionPlanMap,
  });

  const rankedThemesV2Working =
    user.role === "VISITOR"
      ? rankedThemesV2Official
      : computeCrossSessionThemeRankingV2({
          themes: rankingV2Themes,
          votes: voteRows,
          sessions: sessionMetasForV2,
          mode: "WORKING_ANALYSIS",
          isRealMode,
          sessionPlanCodeMap: sessionPlanMap,
        });

  const sessionMetasForV3 = rawSessions.map((s) => ({
    id: Number(s.id),
    status: String(s.status || "TERJADWAL"),
    is_simulation: Number(s.is_simulation || 0),
    job_level: s.group_name ? String(s.group_name) : null,
  }));

  const rankedThemesV3Official = computeCrossSessionThemeRankingV3({
    themes: rankingV2Themes,
    votes: voteRows,
    sessions: sessionMetasForV3,
    mode: "OFFICIAL_RESULTS",
    isRealMode,
    sessionPlanCodeMap: sessionPlanMap,
  });

  const rankedThemesV3Working =
    user.role === "VISITOR"
      ? rankedThemesV3Official
      : computeCrossSessionThemeRankingV3({
          themes: rankingV2Themes,
          votes: voteRows,
          sessions: sessionMetasForV3,
          mode: "WORKING_ANALYSIS",
          isRealMode,
          sessionPlanCodeMap: sessionPlanMap,
        });

  // ATURAN KERAHASIAAN: Konten mentah FGD (transkrip, observasi, kartu, tema mentah, kutipan belum disetujui, catatan) hanya untuk SUPER_ADMIN dan ADMIN
  const transcripts = isAdminOrSuper
    ? await queryAll(
        `
          SELECT tr.id, tr.session_id, tr.source_filename, tr.pii_masked_count,
                 tr.word_count, tr.segment_count, tr.analysis_json,
                 tr.team_consensus_level, tr.team_urgency_score,
                 COALESCE(tr.version, 1) as version, tr.retention_until,
                 tr.recording_deleted_at, tr.uploaded_by, tr.updated_at,
                 s.plan_code, g.name as group_name
          FROM fgd_transcripts tr
          JOIN fgd_sessions s ON tr.session_id = s.id
          JOIN fgd_job_groups g ON s.group_id = g.id
          LEFT JOIN fgd_session_exclusions ex ON ex.session_id = s.id AND ex.user_id = ?
          WHERE COALESCE(tr.is_current, 1) = 1 AND ex.id IS NULL
          ORDER BY tr.updated_at DESC, tr.id DESC
        `,
        [user.userId]
      )
    : [];

  const lockedCountRows = await queryAll<{ plan_code: string; cnt: number }>(
    "SELECT plan_code, COUNT(*) as cnt FROM fgd_session_participants GROUP BY plan_code"
  );
  const lockedCountByPlan: Record<string, number> = {};
  for (const r of lockedCountRows) {
    lockedCountByPlan[r.plan_code] = Number(r.cnt);
  }

  // ATURAN KERAHASIAAN: Daftar peserta terkunci hanya untuk Bidang SDM (diblokir untuk PIMPINAN/VISITOR)
  const lockedParticipantsByPlan: Record<string, Array<Record<string, unknown>>> = {};
  if (!isPimpinan) {
    const lockedRows = await queryAll<Record<string, unknown>>(
      `SELECT id, plan_code, nip, nama, job_level, unit_name, unit_tier, is_small_unit,
              slot_type, slot_number, reason, attendance_status, locked_by, locked_at
       FROM fgd_session_participants
       ORDER BY plan_code ASC, (slot_type = 'CADANGAN') ASC, slot_number ASC`
    );
    for (const row of lockedRows) {
      const code = String(row.plan_code);
      if (!lockedParticipantsByPlan[code]) lockedParticipantsByPlan[code] = [];
      lockedParticipantsByPlan[code].push(row);
    }
  }

  const safeThemes = isAdminOrSuper
    ? themes.map((t) => {
        const comp = isThemeCompleteForApproval({
          situasi: t.situasi,
          impact_note: t.impact_note,
          root_cause_note: t.root_cause_note,
          proposed_solution: t.proposed_solution,
        });
        return {
          ...t,
          theme_status: normalizeThemeStatus(t.theme_status),
          source_type: normalizeThemeSourceLabel(t.source_type),
          mapping_status: t.mapping_status || "USULAN",
          completeness_label: comp.label,
          completeness_missing: comp.missingFields,
        };
      })
    : [];

  const sessionExclusions: Record<number, number[]> = {};
  let adminUsers: Array<{ id: number; name: string; username: string; role: string }> = [];
  if (isAdminOrSuper) {
    const exRows = await queryAll<{ session_id: number; user_id: number }>(
      "SELECT session_id, user_id FROM fgd_session_exclusions"
    );
    for (const row of exRows) {
      const sid = Number(row.session_id);
      if (!sessionExclusions[sid]) sessionExclusions[sid] = [];
      sessionExclusions[sid].push(Number(row.user_id));
    }
    adminUsers = await queryAll<{ id: number; name: string; username: string; role: string }>(
      "SELECT id, name, username, role FROM users WHERE is_active = 1 AND role IN ('SUPER_ADMIN', 'ADMIN') ORDER BY name ASC"
    );
  }

  // ATURAN KERAHASIAAN: Daftar/catatan peserta FGD tidak boleh dikirim ke peran non-Admin
  const sessions = rawSessions.map((s) => {
    const sid = Number(s.id);
    const sVotes = voteRows.filter((v) => Number(v.session_id) === sid);
    const sThemes = themes.filter((t) => Number(t.session_id) === sid);
    const hasNotulen = notes.some((n) => Number((n as { session_id?: number }).session_id) === sid);
    const completeness = computeSessionCompleteness({
      sessionStatus: String(s.status || "Terjadwal"),
      hasTranscriptOrNotulen: Boolean(s.has_transcript) || hasNotulen,
      hasCardsPerColor: sVotes.some((v) => v.cards_green + v.cards_yellow + v.cards_blue > 0),
      hasStickers: sVotes.some((v) => v.stickers > 0),
      hasTradeoff: sVotes.some((v) => v.tradeoff_votes > 0),
      hasObservationOptional: transcripts.some(
        (tr) => Number((tr as { session_id?: number }).session_id) === sid && Boolean((tr as { team_consensus_level?: string }).team_consensus_level)
      ),
      hasConfirmedThemes: sThemes.some((t) => String(t.mapping_status || "") === "DIKONFIRMASI"),
      allThemesApproved:
        sThemes.length > 0 && sThemes.every((t) => normalizeThemeStatus(t.theme_status) === "DISETUJUI"),
    });
    const withWarn = {
      ...s,
      has_transcript: Boolean(s.has_transcript),
      schedule_transcript_warning:
        String(s.status) === "Terjadwal" && Boolean(s.has_transcript),
      completeness,
    };
    if (isPimpinan) {
      const { participant_notes_internal: _omit, ...safeSession } = withWarn as Record<string, unknown>;
      return safeSession;
    }
    return withWarn;
  });

  return NextResponse.json({
    fgdExecutionUnlocked: Boolean(gates["C"] && gates["D"]),
    gates,
    groups,
    sessionPlans,
    protocolConfigs,
    lockedCountByPlan,
    lockedParticipantsByPlan,
    jobLevels,
    questions,
    sessions,
    notes: isAdminOrSuper ? notes : [],
    themes: safeThemes,
    rankedThemes,
    rankedThemesV2: {
      official: rankedThemesV2Official,
      working: rankedThemesV2Working,
    },
    rankedThemesV3: {
      official: rankedThemesV3Official,
      working: rankedThemesV3Working,
    },
    votes: isAdminOrSuper ? voteRows : [],
    mappingSuggestions: isAdminOrSuper ? THEME_MAPPING_SUGGESTIONS : [],
    transcripts,
    sessionExclusions,
    adminUsers,
  });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();

    if (body.type === "sync_seed") {
      if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
        return NextResponse.json(
          { error: "Hanya Admin SDM yang dapat menyinkronkan seed FGD." },
          { status: 403 }
        );
      }
      const pool = await getDb();
      const stats = await upsertFgdSeed(pool);
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_SEED",
        summary: `Sinkronisasi seed FGD (UPSERT_BY_CODE): ${stats.plansUpserted} rencana sesi, ${stats.questionsUpserted} pertanyaan, ${stats.groupsUpserted} kelompok`,
        newValue: stats,
      });
      return NextResponse.json({ ok: true, ...stats });
    }

    if (body.type === "lock_participants") {
      const planCode = String(body.plan_code || "").trim();
      const participants = Array.isArray(body.participants) ? body.participants : [];
      if (!planCode || participants.length === 0) {
        return NextResponse.json(
          { error: "Kode sesi dan daftar peserta wajib diisi." },
          { status: 400 }
        );
      }
      await withTransaction(async (conn) => {
        await conn.execute(
          "DELETE FROM fgd_session_participants WHERE plan_code = ?",
          [planCode]
        );
        for (const p of participants) {
          await conn.execute(
            `INSERT INTO fgd_session_participants
             (plan_code, nip, nama, job_level, unit_name, unit_tier, is_small_unit,
              slot_type, slot_number, reason, attendance_status, locked_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TERPILIH', ?)`,
            [
              planCode,
              String(p.nip),
              String(p.nama),
              String(p.job_level || "-"),
              String(p.unit_name || "-"),
              String(p.unit_tier || "UMUM"),
              p.is_small_unit ? 1 : 0,
              String(p.slot_type || "UTAMA"),
              Number(p.slot_number || 1),
              p.reason ? String(p.reason) : null,
              user.name,
            ]
          );
        }
      });
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "APPROVE",
        entityType: "FGD_PARTICIPANTS",
        entityId: planCode,
        summary: `Mengunci/ACC ${participants.length} calon peserta FGD untuk sesi ${planCode}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "unlock_participants") {
      const planCode = String(body.plan_code || "").trim();
      if (!planCode) {
        return NextResponse.json({ error: "Kode sesi wajib diisi." }, { status: 400 });
      }
      await execute("DELETE FROM fgd_session_participants WHERE plan_code = ?", [
        planCode,
      ]);
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "DELETE",
        entityType: "FGD_PARTICIPANTS",
        entityId: planCode,
        summary: `Membuka kunci daftar calon peserta FGD sesi ${planCode}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "group") {
      if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
        return NextResponse.json(
          { error: "Hanya Admin yang dapat mengubah kelompok level jabatan." },
          { status: 403 }
        );
      }
      const res = await execute(
        "INSERT INTO fgd_job_groups (name, level_mapping_desc, mapped_job_levels, target_participants, sort_order) VALUES (?, ?, ?, ?, ?)",
        [
          String(body.name || "").trim(),
          String(body.level_mapping_desc || "").trim(),
          body.mapped_job_levels ? String(body.mapped_job_levels).trim() : null,
          Number(body.target_participants || 7),
          Number(body.sort_order || 10),
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_GROUP",
        entityId: Number(res.insertId),
        summary: `Menambahkan kelompok FGD: ${body.name}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "question") {
      const res = await execute(
        "INSERT INTO fgd_questions (dimension, target_group_id, core_question, probing_notes, purpose, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
        [
          String(body.dimension),
          body.target_group_id ? Number(body.target_group_id) : null,
          String(body.core_question || "").trim(),
          body.probing_notes ? String(body.probing_notes) : null,
          body.purpose ? String(body.purpose) : null,
          Number(body.sort_order || 1),
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_QUESTION",
        entityId: Number(res.insertId),
        summary: `Menambahkan pertanyaan FGD pada dimensi ${body.dimension}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "import_questions") {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (rows.length === 0) {
        return NextResponse.json(
          { error: "Tidak ada baris pertanyaan yang valid untuk diimpor." },
          { status: 400 }
        );
      }

      const allGroups = await queryAll<{ id: number; name: string; sort_order: number }>(
        "SELECT id, name, sort_order FROM fgd_job_groups ORDER BY sort_order ASC, id ASC"
      );
      let nextGroupOrder =
        allGroups.reduce((max, g) => Math.max(max, Number(g.sort_order || 0)), 0) + 1;

      let inserted = 0;
      let updated = 0;
      for (const r of rows) {
        const coreQ = String(r.core_question || "").trim();
        const dim = String(r.dimension || "").trim();
        if (!coreQ || !dim) continue;

        let groupId: number | null = r.target_group_id
          ? Number(r.target_group_id)
          : null;
        if (!groupId && r.target_group_name) {
          const rawGroupName = String(r.target_group_name).trim();
          const targetLower = rawGroupName.toLowerCase();
          const isAll =
            !targetLower ||
            targetLower === "semua kelompok" ||
            targetLower === "semua" ||
            targetLower === "all";

          if (!isAll) {
            let matched = allGroups.find(
              (g) => g.name.trim().toLowerCase() === targetLower
            );
            if (!matched) {
              // Padankan nama kelompok deskriptif ke kelompok Level DB (A-H) jika tersedia
              const aliasRules: Array<[RegExp, string]> = [
                [/pengurus|yayasan/, "level a & b"],
                [/kabid|kepala bidang|divisi/, "level c"],
                [/kepala unit|mudir/, "level d"],
                [/wakil/, "level e"],
                [/bendahara|wali kelas|administrasi|tu/, "level f"],
                [/guru|ustadz|pendidik/, "level g"],
                [/operator|ob|dapur|satpam|keamanan|kebersihan|sarpras/, "level h"],
              ];
              for (const [re, targetGroupKey] of aliasRules) {
                if (re.test(targetLower)) {
                  matched = allGroups.find(
                    (g) => g.name.trim().toLowerCase() === targetGroupKey
                  );
                  if (matched) break;
                }
              }
            }
            if (!matched) {
              const gRes = await execute(
                "INSERT INTO fgd_job_groups (name, level_mapping_desc, target_participants, sort_order) VALUES (?, ?, 7, ?)",
                [rawGroupName, `Kelompok FGD: ${rawGroupName}`, nextGroupOrder]
              );
              matched = {
                id: Number(gRes.insertId),
                name: rawGroupName,
                sort_order: nextGroupOrder,
              };
              allGroups.push(matched);
              nextGroupOrder++;
            }
            groupId = matched.id;
          }
        }

        const existingQ = await queryAll<{ id: number }>(
          "SELECT id FROM fgd_questions WHERE LOWER(dimension) = LOWER(?) AND LOWER(core_question) = LOWER(?) LIMIT 1",
          [dim, coreQ]
        );

        const probing = r.probing_notes ? String(r.probing_notes).trim() : null;
        const purpose = r.purpose ? String(r.purpose).trim() : null;
        const sortOrder = Number(r.sort_order || inserted + updated + 1);

        if (existingQ.length > 0) {
          await execute(
            "UPDATE fgd_questions SET target_group_id = ?, probing_notes = COALESCE(?, probing_notes), purpose = COALESCE(?, purpose), sort_order = ? WHERE id = ?",
            [groupId, probing, purpose, sortOrder, existingQ[0].id]
          );
          updated++;
        } else {
          await execute(
            "INSERT INTO fgd_questions (dimension, target_group_id, core_question, probing_notes, purpose, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
            [dim, groupId, coreQ, probing, purpose, sortOrder]
          );
          inserted++;
        }
      }

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_QUESTION",
        entityId: inserted + updated,
        summary: `Mengimpor bank pertanyaan FGD (${inserted} baru, ${updated} diperbarui)`,
      });

      return NextResponse.json({ ok: true, inserted, updated });
    }

    // Cek Gerbang C & D sebelum membuat/melaksanakan sesi FGD
    const gatesRows = await queryAll<{ code: string; status: string }>(
      "SELECT code, status FROM decision_gates WHERE code IN ('C', 'D')"
    );
    const cOk = gatesRows.some((g) => g.code === "C" && g.status === "TERPENUHI");
    const dOk = gatesRows.some((g) => g.code === "D" && g.status === "TERPENUHI");
    if (!cOk || !dOk) {
      return NextResponse.json(
        {
          error:
            "Sesi & pelaksanaan FGD terkunci sebelum Gerbang C (Protokol Kerahasiaan) dan Gerbang D (Survei P1 Ditutup) terpenuhi.",
        },
        { status: 400 }
      );
    }

    if (body.type === "session") {
      const res = await execute(
        `
          INSERT INTO fgd_sessions
          (group_id, plan_code, session_date, session_time, location, duration_minutes, facilitator,
           notetaker, participant_count, participant_notes_internal, logistics_needs, invitation_status, audio_consent_all)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          Number(body.group_id),
          body.plan_code ? String(body.plan_code).trim() : null,
          String(body.session_date),
          String(body.session_time),
          String(body.location),
          Number(body.duration_minutes || 120),
          String(body.facilitator),
          String(body.notetaker),
          Number(body.participant_count || 0),
          body.participant_notes_internal
            ? String(body.participant_notes_internal)
            : null,
          body.logistics_needs ? String(body.logistics_needs) : null,
          String(body.invitation_status || "Direncanakan"),
          body.audio_consent_all ? 1 : 0,
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_SESSION",
        entityId: Number(res.insertId),
        summary: `Menjadwalkan sesi FGD${body.plan_code ? ` (${body.plan_code})` : ""} pada ${body.session_date} di ${body.location}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "note") {
      const res = await execute(
        "INSERT INTO fgd_notes (session_id, question_id, structured_notes, created_by) VALUES (?, ?, ?, ?)",
        [
          Number(body.session_id),
          body.question_id ? Number(body.question_id) : null,
          String(body.structured_notes || "").trim(),
          user.name,
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_NOTE",
        entityId: Number(res.insertId),
        summary: `Mencatat notulen terstruktur sesi FGD #${body.session_id}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "theme") {
      const reason = String(body.reason || "").trim();
      if (reason.length < 3) {
        return NextResponse.json(
          { error: "Alasan pengeditan tema wajib diisi (minimal 3 karakter)." },
          { status: 400 }
        );
      }

      const sessionId = Number(body.session_id);
      const themeCategory = String(body.theme_category || "").trim();
      const frequency = Math.max(1, Number(body.frequency || 1));
      const stickerCount = Math.max(0, Number(body.sticker_count || 0));
      const actionCat = body.action_category
        ? String(body.action_category).trim().toUpperCase()
        : null;
      const csiDimension = body.csi_dimension
        ? String(body.csi_dimension).trim()
        : null;
      const sourceTypeRaw = String(body.source_type || "MANUAL").trim().toUpperCase();
      const sourceType = ["MANUAL", "TRANSKRIP", "TRIANGULASI"].includes(sourceTypeRaw)
        ? sourceTypeRaw
        : "MANUAL";
      const teamUrgencyScore = Math.min(5, Math.max(1, Number(body.team_urgency_score || 3)));
      const consensusRaw = String(body.consensus_level || "SEBAGIAN").trim().toUpperCase();
      const consensusLevel = ["MAYORITAS", "SEBAGIAN", "TUNGGAL"].includes(consensusRaw)
        ? consensusRaw
        : "SEBAGIAN";

      const sessionRow = await queryOne<{ participant_count: number }>(
        "SELECT participant_count FROM fgd_sessions WHERE id = ?",
        [sessionId]
      );
      const participantCount = Number(sessionRow?.participant_count || 0);

      const otherSessions = await queryAll<{ session_id: number }>(
        "SELECT DISTINCT session_id FROM fgd_qualitative_themes WHERE LOWER(theme_category) = LOWER(?) AND session_id != ?",
        [themeCategory, sessionId]
      );
      const appearsInMultipleSessions = otherSessions.length >= 1;
      const majorityStickers =
        participantCount > 0 && stickerCount > participantCount / 2;
      const isStrongTheme = appearsInMultipleSessions || majorityStickers ? 1 : 0;

      const relevanceScore = calculateThemeRelevanceScore({
        frequency,
        stickerCount,
        urgencyScore: teamUrgencyScore,
        consensusLevel,
        crossSessionCount: otherSessions.length,
      });

      const res = await execute(
        `INSERT INTO fgd_qualitative_themes
         (session_id, theme_category, frequency, sticker_count, anonymized_quote,
          impact_note, root_cause_note, proposed_solution, action_category, is_strong_theme,
          csi_dimension, source_type, team_urgency_score, consensus_level, relevance_score)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          sessionId,
          themeCategory,
          frequency,
          stickerCount,
          String(body.anonymized_quote || "").trim(),
          body.impact_note ? String(body.impact_note).trim() : null,
          body.root_cause_note ? String(body.root_cause_note).trim() : null,
          body.proposed_solution ? String(body.proposed_solution).trim() : null,
          actionCat && ["A", "B", "C", "D"].includes(actionCat) ? actionCat : null,
          isStrongTheme,
          csiDimension,
          sourceType,
          teamUrgencyScore,
          consensusLevel,
          relevanceScore,
        ]
      );

      if (appearsInMultipleSessions) {
        await execute(
          "UPDATE fgd_qualitative_themes SET is_strong_theme = 1 WHERE LOWER(theme_category) = LOWER(?)",
          [themeCategory]
        );
      }

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "CREATE",
        entityType: "FGD_THEME",
        entityId: Number(res.insertId),
        summary: `Menambahkan kode tema kualitatif (${themeCategory}, ${stickerCount} stiker, skor relevansi ${relevanceScore}) pada sesi FGD #${sessionId}`,
      });
      return NextResponse.json({ ok: true, is_strong_theme: isStrongTheme, relevance_score: relevanceScore });
    }

    return NextResponse.json({ error: "Tipe aksi tidak dikenali." }, { status: 400 });
  } catch (err) {
    console.error("FGD POST error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan data FGD." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    if (body.type === "session_update") {
      const id = Number(body.id);
      if (!id) {
        return NextResponse.json({ error: "ID sesi tidak valid." }, { status: 400 });
      }
      await execute(
        `UPDATE fgd_sessions
         SET group_id = ?, plan_code = ?, session_date = ?, session_time = ?,
             location = ?, duration_minutes = ?, facilitator = ?, notetaker = ?,
             participant_count = ?, participant_notes_internal = ?,
             logistics_needs = ?, status = ?
         WHERE id = ?`,
        [
          Number(body.group_id),
          body.plan_code ? String(body.plan_code).trim() : null,
          String(body.session_date),
          String(body.session_time),
          String(body.location),
          Number(body.duration_minutes || 120),
          String(body.facilitator),
          String(body.notetaker),
          Number(body.participant_count || 0),
          body.participant_notes_internal
            ? String(body.participant_notes_internal)
            : null,
          body.logistics_needs ? String(body.logistics_needs) : null,
          String(body.status || "Terjadwal"),
          id,
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_SESSION",
        entityId: id,
        summary: `Memperbarui jadwal sesi FGD #${id}${body.plan_code ? ` (${body.plan_code})` : ""}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "session_simulation") {
      if (!["ADMIN", "SUPER_ADMIN"].includes(user.role)) {
        return NextResponse.json(
          { error: "Hanya Super Admin dan Admin yang dapat mengubah status simulasi sesi." },
          { status: 403 }
        );
      }
      const sessionId = Number(body.id || body.session_id || 0);
      const nextSim = body.is_simulation ? 1 : 0;
      const cur = await queryOne<{ is_simulation: number }>(
        "SELECT COALESCE(is_simulation, 0) as is_simulation FROM fgd_sessions WHERE id = ?",
        [sessionId]
      );
      if (!cur) {
        return NextResponse.json({ error: "Sesi FGD tidak ditemukan." }, { status: 404 });
      }
      await execute("UPDATE fgd_sessions SET is_simulation = ? WHERE id = ?", [nextSim, sessionId]);
      await execute(
        "UPDATE fgd_qualitative_themes SET is_simulation = ? WHERE session_id = ? AND deleted_at IS NULL",
        [nextSim, sessionId]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_SESSION_SIMULATION",
        entityId: sessionId,
        summary: `Mengubah mode sesi FGD #${sessionId} menjadi ${nextSim ? "SIMULASI" : "NYATA"}`,
        oldValue: { is_simulation: cur.is_simulation },
        newValue: { is_simulation: nextSim },
      });
      return NextResponse.json({ ok: true, is_simulation: nextSim });
    }

    if (body.type === "cleanup_simulation") {
      if (!["ADMIN", "SUPER_ADMIN"].includes(user.role)) {
        return NextResponse.json(
          { error: "Hanya Super Admin dan Admin yang dapat membersihkan data simulasi." },
          { status: 403 }
        );
      }
      if (String(body.confirmText || "").trim() !== "HAPUS SIMULASI") {
        return NextResponse.json(
          { error: "Konfirmasi ganda gagal: ketik HAPUS SIMULASI." },
          { status: 400 }
        );
      }
      await execute(
        "UPDATE fgd_qualitative_themes SET deleted_at = NOW(), deleted_by = ? WHERE COALESCE(is_simulation, 0) = 1 AND deleted_at IS NULL",
        [user.userId]
      );
      await execute(
        "UPDATE fgd_transcripts tr JOIN fgd_sessions s ON tr.session_id = s.id SET tr.is_current = 0 WHERE COALESCE(s.is_simulation, 0) = 1"
      );
      await execute("DELETE FROM fgd_sessions WHERE COALESCE(is_simulation, 0) = 1");
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "DELETE",
        entityType: "FGD_SIMULATION_CLEANUP",
        summary: "Membersihkan seluruh data sesi & tema berstatus SIMULASI",
        reason: String(body.reason || "Pembersihan data simulasi oleh Admin"),
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "participant_status") {
      const id = Number(body.id);
      const status = String(body.attendance_status || "TERPILIH");
      if (!id || !["TERPILIH", "HADIR", "BERHALANGAN"].includes(status)) {
        return NextResponse.json({ error: "Status peserta tidak valid." }, { status: 400 });
      }
      await execute(
        "UPDATE fgd_session_participants SET attendance_status = ? WHERE id = ?",
        [status, id]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_PARTICIPANTS",
        entityId: id,
        summary: `Memperbarui status kehadiran peserta terkunci #${id} menjadi ${status}`,
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "session_upload") {
      await execute(
        "UPDATE fgd_sessions SET recording_or_doc_path = ?, status = ? WHERE id = ?",
        [
          body.recording_or_doc_path || null,
          String(body.status || "Selesai"),
          Number(body.id),
        ]
      );
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_SESSION",
        entityId: Number(body.id),
        summary: `Memperbarui berkas/status sesi FGD #${body.id}`,
      });
      return NextResponse.json({ ok: true });
    }
    if (body.type === "group_mapping") {
      if (!["ADMIN", "SUPER_ADMIN"].includes(user.role)) {
        return NextResponse.json(
          { error: "Hanya Admin yang dapat mengubah padanan level jabatan FGD." },
          { status: 403 }
        );
      }
      const groupId = Number(body.id);
      const mappedLevels = String(body.mapped_job_levels || "").trim();
      const desc =
        body.level_mapping_desc !== undefined
          ? String(body.level_mapping_desc).trim()
          : undefined;

      if (desc !== undefined) {
        await execute(
          "UPDATE fgd_job_groups SET mapped_job_levels = ?, level_mapping_desc = ? WHERE id = ?",
          [mappedLevels || null, desc, groupId]
        );
      } else {
        await execute(
          "UPDATE fgd_job_groups SET mapped_job_levels = ? WHERE id = ?",
          [mappedLevels || null, groupId]
        );
      }
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_GROUP",
        entityId: groupId,
        summary: `Memperbarui padanan level jabatan DB (${mappedLevels || "-"}) pada kelompok FGD #${groupId}`,
      });
      return NextResponse.json({ ok: true });
    }
    if (body.type === "theme_update") {
      if (!["ADMIN", "SUPER_ADMIN"].includes(user.role)) {
        return NextResponse.json(
          { error: "Hanya Super Admin dan Admin yang dapat mengedit analisis tema." },
          { status: 403 }
        );
      }
      const id = Number(body.id);
      if (!id) {
        return NextResponse.json({ error: "ID tema tidak valid." }, { status: 400 });
      }
      const existing = await queryOne<{
        theme_category: string;
        theme_status: string | null;
      }>(
        "SELECT theme_category, COALESCE(theme_status, 'DRAF') as theme_status FROM fgd_qualitative_themes WHERE id = ? AND deleted_at IS NULL",
        [id]
      );
      if (!existing) {
        return NextResponse.json({ error: "Data tema tidak ditemukan." }, { status: 404 });
      }

      const requestedStatus = body.theme_status !== undefined ? String(body.theme_status) : undefined;
      const statusOnlyApproval =
        Boolean(body.status_only) &&
        requestedStatus !== undefined &&
        normalizeThemeStatus(requestedStatus) === "DISETUJUI";
      const nextThemeStatus = resolveThemeStatusAfterEdit(
        existing.theme_status,
        requestedStatus,
        !statusOnlyApproval
      );

      const nextSituasi = body.situasi !== undefined ? String(body.situasi || "").trim() || null : null;
      const nextImpact = body.impact_note ? String(body.impact_note).trim() : null;
      const nextRootCause = body.root_cause_note ? String(body.root_cause_note).trim() : null;
      const nextSolution = body.proposed_solution ? String(body.proposed_solution).trim() : null;
      const nextPerbedaan = body.perbedaan_pendapat ? String(body.perbedaan_pendapat).trim() : null;
      const keyakinanRaw = body.keyakinan ? String(body.keyakinan).trim().toUpperCase() : null;
      const nextKeyakinan =
        keyakinanRaw && ["TINGGI", "SEDANG", "RENDAH"].includes(keyakinanRaw)
          ? keyakinanRaw
          : null;
      const nextKeyakinanAlasan = body.keyakinan_alasan
        ? String(body.keyakinan_alasan).trim()
        : null;
      const parsedEvidence = parseThemeEvidence(body.bukti);
      const nextBuktiJson =
        parsedEvidence.segments.length > 0 || parsedEvidence.cards.length > 0
          ? JSON.stringify(parsedEvidence)
          : body.bukti !== undefined
          ? null
          : undefined;
      const nextAnalysisSource =
        body.analysis_source && ["MANUAL", "AI_DRAFT"].includes(String(body.analysis_source).toUpperCase())
          ? String(body.analysis_source).toUpperCase()
          : undefined;

      if (nextThemeStatus === "DISETUJUI") {
        const hasAnyContent = Boolean(
          nextSituasi ||
            nextImpact ||
            nextRootCause ||
            nextSolution ||
            String(body.anonymized_quote || "").trim()
        );
        if (!hasAnyContent) {
          return NextResponse.json(
            { error: "Isi minimal ringkasan situasi, dampak, usulan, atau kutipan sebelum menyetujui." },
            { status: 400 }
          );
        }
      }

      const reason = body.reason ? String(body.reason).trim() : undefined;

      const sessionId = Number(body.session_id);
      const themeCategory = String(body.theme_category || "").trim();
      const frequency = Math.max(1, Number(body.frequency || 1));
      const stickerCount = Math.max(0, Number(body.sticker_count || 0));
      const actionCat = body.action_category
        ? String(body.action_category).trim().toUpperCase()
        : null;
      const csiDimension = body.csi_dimension
        ? String(body.csi_dimension).trim()
        : null;
      const teamUrgencyScore = Math.min(5, Math.max(1, Number(body.team_urgency_score || 3)));
      const consensusRaw = String(body.consensus_level || "SEBAGIAN").trim().toUpperCase();
      const consensusLevel = ["MAYORITAS", "SEBAGIAN", "TUNGGAL"].includes(consensusRaw)
        ? consensusRaw
        : "SEBAGIAN";

      const sessionRow = await queryOne<{ participant_count: number }>(
        "SELECT participant_count FROM fgd_sessions WHERE id = ?",
        [sessionId]
      );
      const participantCount = Number(sessionRow?.participant_count || 0);

      const otherSessions = await queryAll<{ session_id: number }>(
        "SELECT DISTINCT session_id FROM fgd_qualitative_themes WHERE LOWER(theme_category) = LOWER(?) AND session_id != ? AND id != ?",
        [themeCategory, sessionId, id]
      );
      const appearsInMultipleSessions = otherSessions.length >= 1;
      const majorityStickers =
        participantCount > 0 && stickerCount > participantCount / 2;
      const isStrongTheme = appearsInMultipleSessions || majorityStickers ? 1 : 0;

      const relevanceScore = calculateThemeRelevanceScore({
        frequency,
        stickerCount,
        urgencyScore: teamUrgencyScore,
        consensusLevel,
        crossSessionCount: otherSessions.length,
      });

      await execute(
        `UPDATE fgd_qualitative_themes
         SET session_id = ?, theme_category = ?, frequency = ?, sticker_count = ?,
             anonymized_quote = ?, situasi = COALESCE(?, situasi),
             impact_note = ?, root_cause_note = ?,
             proposed_solution = ?, perbedaan_pendapat = COALESCE(?, perbedaan_pendapat),
             keyakinan = COALESCE(?, keyakinan), keyakinan_alasan = COALESCE(?, keyakinan_alasan),
             bukti = COALESCE(?, bukti),
             analysis_source = COALESCE(?, analysis_source),
             action_category = ?, is_strong_theme = ?,
             csi_dimension = ?, team_urgency_score = ?, consensus_level = ?,
             relevance_score = 0,
             quote_approved = COALESCE(?, quote_approved),
             linked_survey_items = COALESCE(?, linked_survey_items),
             theme_status = ?,
             updated_by = ?
         WHERE id = ?`,
        [
          sessionId,
          themeCategory,
          frequency,
          stickerCount,
          String(body.anonymized_quote || "").trim(),
          nextSituasi,
          nextImpact,
          nextRootCause,
          nextSolution,
          nextPerbedaan,
          nextKeyakinan,
          nextKeyakinanAlasan,
          nextBuktiJson ?? null,
          nextAnalysisSource ?? null,
          actionCat && ["A", "B", "C", "D"].includes(actionCat) ? actionCat : null,
          isStrongTheme,
          csiDimension,
          teamUrgencyScore,
          consensusLevel,
          body.quote_approved !== undefined ? (body.quote_approved ? 1 : 0) : null,
          body.linked_survey_items !== undefined
            ? String(body.linked_survey_items || "").trim() || null
            : null,
          nextThemeStatus,
          user.userId,
          id,
        ]
      );

      // Sinkronkan status Tema Kuat pada kategori terkait (dan kategori lama bila berubah)
      const categoriesToSync = Array.from(
        new Set([existing.theme_category, themeCategory].filter(Boolean))
      );
      for (const cat of categoriesToSync) {
        const distinctSessions = await queryAll<{ session_id: number }>(
          "SELECT DISTINCT session_id FROM fgd_qualitative_themes WHERE LOWER(theme_category) = LOWER(?)",
          [cat]
        );
        if (distinctSessions.length >= 2) {
          await execute(
            "UPDATE fgd_qualitative_themes SET is_strong_theme = 1 WHERE LOWER(theme_category) = LOWER(?)",
            [cat]
          );
        }
      }

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_THEME",
        entityId: id,
        summary: `Mengedit analisis tema kualitatif #${id} (${themeCategory}, status: ${nextThemeStatus})`,
        reason,
        oldValue: {
          theme_category: existing.theme_category,
          theme_status: existing.theme_status,
        },
        newValue: {
          theme_category: themeCategory,
          theme_status: nextThemeStatus,
          action_category: actionCat,
          csi_dimension: csiDimension,
        },
      });
      return NextResponse.json({ ok: true, relevance_score: relevanceScore });
    }

    if (body.type === "mapping_confirm") {
      const id = Number(body.id);
      if (!id) {
        return NextResponse.json({ error: "ID tema tidak valid." }, { status: 400 });
      }
      const nextStatus = ["USULAN", "DIKONFIRMASI", "DITOLAK"].includes(
        String(body.mapping_status || "").toUpperCase()
      )
        ? String(body.mapping_status).toUpperCase()
        : "DIKONFIRMASI";
      const mappedAspect = body.mapped_aspect ? String(body.mapped_aspect).trim() : null;
      const mappedItems = body.mapped_items ? String(body.mapped_items).trim() : null;
      const actionCategory = body.action_category
        ? String(body.action_category).trim().toUpperCase()
        : null;

      await execute(
        `UPDATE fgd_qualitative_themes
         SET mapping_status = ?,
             mapped_aspect = COALESCE(?, mapped_aspect),
             mapped_items = COALESCE(?, mapped_items),
             action_category = COALESCE(?, action_category),
             csi_dimension = COALESCE(?, csi_dimension),
             linked_survey_items = COALESCE(?, linked_survey_items),
             mapping_confirmed_by = ?,
             mapping_confirmed_at = NOW(),
             updated_by = ?
         WHERE id = ? AND deleted_at IS NULL`,
        [
          nextStatus,
          mappedAspect,
          mappedItems,
          actionCategory,
          mappedAspect,
          mappedItems,
          user.name,
          user.userId,
          id,
        ]
      );

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_THEME_MAPPING",
        entityId: id,
        summary: `Konfirmasi pemetaan tema #${id} -> ${nextStatus} (${mappedAspect || "-"} / ${mappedItems || "-"})`,
        newValue: {
          mapping_status: nextStatus,
          mapped_aspect: mappedAspect,
          mapped_items: mappedItems,
          action_category: actionCategory,
        },
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "triangulation_update") {
      const id = Number(body.id);
      if (!id) {
        return NextResponse.json({ error: "ID tema tidak valid." }, { status: 400 });
      }
      const nextTriStatus = normalizeTriangulationStatus(body.status_triangulasi);
      const buktiTriangulasi = body.bukti_triangulasi
        ? String(body.bukti_triangulasi).trim()
        : null;

      await execute(
        `UPDATE fgd_qualitative_themes
         SET status_triangulasi = ?, bukti_triangulasi = ?, updated_by = ?
         WHERE id = ? AND deleted_at IS NULL`,
        [nextTriStatus, buktiTriangulasi, user.userId, id]
      );

      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "UPDATE",
        entityType: "FGD_THEME_TRIANGULATION",
        entityId: id,
        summary: `Memperbarui status triangulasi manusia tema #${id} -> ${nextTriStatus || "Belum dinilai"}`,
        newValue: { status_triangulasi: nextTriStatus, bukti_triangulasi: buktiTriangulasi },
      });
      return NextResponse.json({ ok: true });
    }

    if (body.type === "bulk_theme_action") {
      const ids = Array.isArray(body.ids)
        ? body.ids.map((x: unknown) => Number(x)).filter((n: number) => n > 0)
        : [];
      const bulkAction = String(body.action || "");
      if (ids.length === 0) {
        return NextResponse.json({ error: "Pilih minimal satu tema." }, { status: 400 });
      }
      if (bulkAction === "confirm_mapping") {
        for (const id of ids) {
          await execute(
            `UPDATE fgd_qualitative_themes
             SET mapping_status = 'DIKONFIRMASI', mapping_confirmed_by = ?, mapping_confirmed_at = NOW(), updated_by = ?
             WHERE id = ? AND deleted_at IS NULL`,
            [user.name, user.userId, id]
          );
        }
        await logAudit({
          userId: user.userId,
          userName: user.name,
          userRole: user.role,
          action: "UPDATE",
          entityType: "FGD_THEME_BULK_MAPPING",
          summary: `Konfirmasi pemetaan massal untuk ${ids.length} tema`,
          newValue: { ids, mapping_status: "DIKONFIRMASI" },
        });
        return NextResponse.json({ ok: true, count: ids.length });
      }
      if (bulkAction === "set_draf") {
        for (const id of ids) {
          await execute(
            "UPDATE fgd_qualitative_themes SET theme_status = 'DRAF', updated_by = ? WHERE id = ? AND deleted_at IS NULL",
            [user.userId, id]
          );
        }
        await logAudit({
          userId: user.userId,
          userName: user.name,
          userRole: user.role,
          action: "UPDATE",
          entityType: "FGD_THEME_BULK_STATUS",
          summary: `Mengubah status massal ${ids.length} tema menjadi DRAF`,
          newValue: { ids, theme_status: "DRAF" },
        });
        return NextResponse.json({ ok: true, count: ids.length });
      }
      return NextResponse.json({ error: "Aksi massal tidak dikenali." }, { status: 400 });
    }

    return NextResponse.json({ error: "Aksi tidak valid." }, { status: 400 });
  } catch (err) {
    console.error("FGD PATCH error:", err);
    return NextResponse.json({ error: "Gagal memperbarui FGD." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const deleteType = searchParams.get("type") || "session";
    const id = Number(searchParams.get("id") || 0);
    if (!id) {
      return NextResponse.json({ error: "ID wajib diisi." }, { status: 400 });
    }

    if (deleteType === "theme") {
      if (!["ADMIN", "SUPER_ADMIN"].includes(user.role)) {
        return NextResponse.json(
          { error: "Hanya Super Admin dan Admin yang dapat menghapus analisis tema." },
          { status: 403 }
        );
      }
      const reason = String(searchParams.get("reason") || "").trim();
      if (reason.length < 3) {
        return NextResponse.json(
          { error: "Alasan penghapusan tema wajib diisi (minimal 3 karakter)." },
          { status: 400 }
        );
      }
      const existing = await queryOne<{
        theme_category: string;
        theme_status: string | null;
      }>(
        "SELECT theme_category, COALESCE(theme_status, 'DRAF') as theme_status FROM fgd_qualitative_themes WHERE id = ? AND deleted_at IS NULL",
        [id]
      );
      if (!existing) {
        return NextResponse.json({ error: "Tema tidak ditemukan." }, { status: 404 });
      }
      await execute(
        "UPDATE fgd_qualitative_themes SET deleted_at = NOW(), deleted_by = ? WHERE id = ?",
        [user.userId, id]
      );
      if (existing?.theme_category) {
        const distinctSessions = await queryAll<{ session_id: number }>(
          "SELECT DISTINCT session_id FROM fgd_qualitative_themes WHERE LOWER(theme_category) = LOWER(?) AND deleted_at IS NULL",
          [existing.theme_category]
        );
        if (distinctSessions.length < 2) {
          await execute(
            `UPDATE fgd_qualitative_themes t
             JOIN fgd_sessions s ON t.session_id = s.id
             SET t.is_strong_theme = CASE WHEN s.participant_count > 0 AND t.sticker_count > (s.participant_count / 2) THEN 1 ELSE 0 END
             WHERE LOWER(t.theme_category) = LOWER(?)`,
            [existing.theme_category]
          );
        }
      }
      await logAudit({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: "DELETE",
        entityType: "FGD_THEME",
        entityId: id,
        reason,
        summary: `Menghapus analisis tema kualitatif #${id}${existing?.theme_category ? ` (${existing.theme_category})` : ""}`,
      });
      return NextResponse.json({ ok: true });
    }

    await execute("DELETE FROM fgd_sessions WHERE id = ?", [id]);
    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "DELETE",
      entityType: "FGD_SESSION",
      entityId: id,
      summary: `Menghapus jadwal sesi FGD #${id}`,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("FGD DELETE error:", err);
    return NextResponse.json({ error: "Gagal menghapus sesi FGD." }, { status: 500 });
  }
}
