import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getFgdV2Permissions } from "@/lib/fgd-ai-v2-rbac";
import { queryAll, queryOne, logAudit } from "@/lib/db";
import {
  buildReportModel,
  type ReportModelInput,
  RawEmployeePiiInput,
  RawPriorityIssueInput,
  RawSessionInput,
  RawSurveyAggregateInput,
  RawSurveyMetadataInput,
  RawThemeInput,
} from "@/lib/report-model";
import { generateReportCharts } from "@/lib/report-charts";
import { renderPdfReport } from "@/lib/report-renderers/pdf-renderer";
import { renderDocxReport } from "@/lib/report-renderers/docx-renderer";
import { renderXlsxReport } from "@/lib/report-renderers/xlsx-renderer";
import { createEdgeCaseSimulationFixture } from "@/lib/report-fixtures";
import { evaluateAdminFinalApproval } from "@/lib/fgd-governance";

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse || !user) return errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const format = (searchParams.get("format") || "pdf").toLowerCase();
    const useFixture = searchParams.get("fixture") === "edge";
    const exportMode = (searchParams.get("mode") || "").toLowerCase();
    const idParam = searchParams.get("session_id");
    const filterSessionId = idParam === null ? null : Number(idParam);
    if (searchParams.getAll("session_id").length > 1 ||
        (idParam !== null && (!/^[1-9][0-9]*$/.test(idParam) || !Number.isSafeInteger(filterSessionId))) ||
        searchParams.getAll("mode").length > 1 ||
        (searchParams.has("mode") && !["official", "working"].includes(exportMode)) ||
        (useFixture && (idParam !== null || exportMode !== ""))) {
      return NextResponse.json({ error: "Parameter ekspor tidak valid." }, { status: 400 });
    }
    const isWorkingMode = exportMode === "working";
    const perms = getFgdV2Permissions(user.role);
    if ((filterSessionId !== null || exportMode !== "") && !perms.canViewRuns) {
      return NextResponse.json({ error: "Ekspor sesi tidak diizinkan." }, { status: 403 });
    }

    let modelInput: ReportModelInput;
    if (useFixture && ["SUPER_ADMIN", "ADMIN", "KOORDINATOR", "STAF_SDM"].includes(user.role)) {
      modelInput = createEdgeCaseSimulationFixture();
    } else {
      const settingsRows = await queryAll<{ key: string; value: string }>(
        "SELECT `key`, value FROM system_settings"
      );
      const settings: Record<string, string> = {};
      for (const s of settingsRows) settings[s.key] = s.value;
      const isRealMode = settings.fgd_data_mode === "REAL";
      if (exportMode === "official" && !isRealMode) {
        return NextResponse.json({ error: "Mode resmi memerlukan data nyata." }, { status: 409 });
      }
      if (isWorkingMode) settings.report_status = "Draf";
      const useOfficialQuery = isRealMode && !isWorkingMode;

      const empTotals = await queryOne<{ cnt: number }>(
        "SELECT COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif'"
      );
      const activeEmployeesCount =
        empTotals?.cnt !== undefined ? Number(empTotals.cnt) : null;

      const filledTotals = await queryOne<{ cnt: number }>(
        "SELECT COUNT(*) as cnt FROM employees WHERE is_active = 1 AND employment_status = 'Aktif' AND survey_p1_filled = 1"
      );
      const surveyRespondedCount =
        filledTotals?.cnt !== undefined ? Number(filledTotals.cnt) : null;

      const surveyMetadata = await queryOne<RawSurveyMetadataInput>(
        `SELECT round, snapshot_date, source_label, total_respondents, complete_25_count,
                satisfied_official_count, missing_item_count, duplicate_count,
                exact_threshold_count, csi_histogram_json, is_simulation
         FROM survey_import_metadata
         WHERE round = 'P1'
         ORDER BY id DESC
         LIMIT 1`
      );

      const surveyAggregates = await queryAll<RawSurveyAggregateInput>(
        `SELECT r.round, r.unit_id, u.name as unit_name, r.job_level, r.dimension,
                r.respondent_count, r.avg_csi, r.satisfied_pct
         FROM survey_aggregate_results r
         LEFT JOIN units u ON r.unit_id = u.id
         WHERE r.round = 'P1'
         ORDER BY r.id ASC`
      );

      const plannedGroups = await queryAll<{ name: string }>(
        "SELECT name FROM fgd_job_groups ORDER BY sort_order ASC, id ASC"
      );
      const plannedPlans = await queryOne<{ cnt: number }>(
        "SELECT COUNT(*) as cnt FROM fgd_session_plans"
      );

      const sessions = await queryAll<RawSessionInput>(
        `SELECT s.id, s.plan_code, g.code as group_code, g.name as group_name,
                s.session_date, s.participant_count, s.status,
                CASE WHEN tr.id IS NOT NULL THEN 1 ELSE 0 END as has_transcript,
                CASE WHEN nt.cnt > 0 THEN 1 ELSE 0 END as has_notulen,
                CASE WHEN tr.team_observation_notes IS NOT NULL AND tr.team_observation_notes != '' THEN 1 ELSE 0 END as has_observation,
                COALESCE(s.is_simulation, 0) as is_simulation
         FROM fgd_sessions s
         JOIN fgd_job_groups g ON s.group_id = g.id
         LEFT JOIN fgd_transcripts tr ON tr.session_id = s.id AND COALESCE(tr.is_current, 1) = 1
         LEFT JOIN (SELECT session_id, COUNT(*) as cnt FROM fgd_notes GROUP BY session_id) nt ON nt.session_id = s.id
         ORDER BY s.id ASC`
      );

      const themes = await queryAll<RawThemeInput>(
        `SELECT t.id, t.session_id, s.plan_code, g.name as group_name,
                t.theme_category, t.csi_dimension, t.linked_survey_items,
                t.anonymized_quote, COALESCE(t.quote_approved, 0) as quote_approved,
                t.impact_note, t.root_cause_note, t.proposed_solution,
                t.action_category, t.team_urgency_score, t.consensus_level,
                t.relevance_score, COALESCE(t.is_simulation, 0) as is_simulation,
                t.theme_status, t.mapping_status, t.mapped_aspect, t.mapped_items,
                t.status_triangulasi, t.bukti_triangulasi, t.situasi,
                t.perbedaan_pendapat, t.keyakinan, t.keyakinan_alasan,
                t.analysis_source, t.source_type
         FROM fgd_qualitative_themes t
         JOIN fgd_sessions s ON t.session_id = s.id
         JOIN fgd_job_groups g ON s.group_id = g.id
         WHERE t.deleted_at IS NULL
         ORDER BY t.session_id ASC, t.id DESC`
      );

      const themeVotes = await queryAll<{
        session_id: number;
        plan_code: string | null;
        theme_category: string;
        cards_green: number;
        cards_yellow: number;
        cards_blue: number;
        stickers: number;
        tradeoff_votes: number;
      }>(
        `SELECT v.session_id, s.plan_code, v.theme_category,
                v.cards_green, v.cards_yellow, v.cards_blue, v.stickers, v.tradeoff_votes
         FROM fgd_theme_votes v
         LEFT JOIN fgd_sessions s ON v.session_id = s.id`
      );

      const fgdRecommendations = await queryAll<{
        id: number;
        jenis: string;
        theme_id: number | null;
        aspek: string | null;
        isi: string;
        golongan: string | null;
        tipe: string | null;
        bidang_terlibat: string | null;
        indikator_awal: string | null;
        opsi_dan_risiko: string | null;
        batas_waktu: string | null;
        status: string;
      }>("SELECT * FROM fgd_recommendations ORDER BY id ASC");

      const obsSummaryRows = await queryAll<{
        session_id: number;
        plan_code: string | null;
        team_consensus_level: string | null;
        has_notes: number;
      }>(
        `SELECT tr.session_id, s.plan_code, tr.team_consensus_level,
                CASE WHEN tr.team_observation_notes IS NOT NULL AND tr.team_observation_notes != '' THEN 1 ELSE 0 END as has_notes
         FROM fgd_transcripts tr
         JOIN fgd_sessions s ON tr.session_id = s.id
         WHERE COALESCE(tr.is_current, 1) = 1`
      );

      const approverRows = await queryAll<{ user_name: string; created_at: string }>(
        `SELECT DISTINCT user_name, MAX(created_at) as created_at
         FROM audit_logs
         WHERE entity_type IN ('FGD_THEME', 'FGD_REPORT')
           AND (summary LIKE '%DISETUJUI%' OR action = 'APPROVE')
         GROUP BY user_name
         ORDER BY created_at DESC`
      );
      const aiModRow = await queryOne<{ cnt: number }>(
        "SELECT COUNT(*) as cnt FROM fgd_qualitative_themes WHERE deleted_at IS NULL AND analysis_source = 'AI_DRAFT' AND updated_by IS NOT NULL"
      );
      const aiRejRow = await queryOne<{ cnt: number }>(
        "SELECT COUNT(*) as cnt FROM fgd_qualitative_themes WHERE deleted_at IS NOT NULL AND analysis_source = 'AI_DRAFT'"
      );

      const priorityIssues = await queryAll<RawPriorityIssueInput>(
        "SELECT * FROM priority_issues ORDER BY id ASC"
      );

      const piiDirectory = await queryAll<RawEmployeePiiInput>(
        "SELECT nama, nip, email FROM employees"
      );

      const gatesRows = await queryAll<{ code: string; status: string }>(
        "SELECT code, status FROM decision_gates"
      );
      const gatesPassedAll =
        ["A", "B", "C", "D"].every((c) =>
          gatesRows.some((g) => g.code === c && g.status === "TERPENUHI")
        );

      const lastModifierRow = await queryOne<{ updated_by: number | null }>(
        "SELECT updated_by FROM fgd_qualitative_themes WHERE deleted_at IS NULL AND updated_by IS NOT NULL ORDER BY id DESC LIMIT 1"
      );
      const activeAdmins = await queryAll<{ id: number }>(
        "SELECT id FROM users WHERE is_active = 1 AND role IN ('SUPER_ADMIN', 'ADMIN')"
      );
      const adminApproval = evaluateAdminFinalApproval(
        activeAdmins.map((a) => Number(a.id)),
        lastModifierRow?.updated_by ?? null
      );

      // The session list, evidence and panel share the same access boundary.
      const excluded = new Set((await queryAll<{ session_id: number }>(
        "SELECT session_id FROM fgd_session_exclusions WHERE user_id = ?", [user.userId]
      )).map((r) => Number(r.session_id)));
      const assigned = perms.requiresSessionAssignment ? new Set((await queryAll<{ session_id: number }>(
        "SELECT session_id FROM fgd_session_access WHERE user_id = ?", [user.userId]
      )).map((r) => Number(r.session_id))) : null;
      const filteredSessions = sessions.filter((s) =>
        (!isRealMode || Number(s.is_simulation) === 0) &&
        (filterSessionId === null || Number(s.id) === filterSessionId) &&
        !excluded.has(Number(s.id)) && (!assigned || assigned.has(Number(s.id)))
      );
      if (filterSessionId !== null && !filteredSessions.length) {
        return NextResponse.json({ error: "Sesi tidak tersedia." }, { status: 404 });
      }
      const allowedSessionIds = new Set(filteredSessions.map((s) => Number(s.id)));
      const simulationById = new Map(filteredSessions.map((s) => [Number(s.id), Number(s.is_simulation)] as const));
      const filteredThemes = themes.filter((t) =>
        allowedSessionIds.has(Number(t.session_id)) && (!isRealMode || Number(t.is_simulation) === 0)
      );
      const themeIds = new Set(filteredThemes.map((t) => Number(t.id)));
      const scoped = filterSessionId !== null || assigned !== null ||
        sessions.some((s) => excluded.has(Number(s.id)));
      const allowedRecommendations = fgdRecommendations.filter((r) =>
        r.theme_id === null ? !scoped : themeIds.has(Number(r.theme_id))
      );

      modelInput = {
        generatedAtIso: new Date().toISOString(),
        settings,
        activeEmployeesCount,
        surveyRespondedCount,
        surveyMetadata: surveyMetadata ?? null,
        surveyAggregates,
        plannedSessionsTotal: Number(plannedPlans?.cnt || 0),
        plannedGroupNames: plannedGroups.map((g) => g.name),
        sessions: filteredSessions.map((s) => ({
          ...s,
          has_transcript: Boolean(s.has_transcript),
          has_notulen: Boolean((s as unknown as { has_notulen?: number }).has_notulen),
          has_observation: Boolean((s as unknown as { has_observation?: number }).has_observation),
        })),
        themes: filteredThemes,
        priorityIssues: scoped ? [] : priorityIssues,
        piiDirectory,
        gatesPassedAll,
        hasDistinctReviewer: adminApproval.hasDistinctApprover,
        singleAdminApproved: adminApproval.singleAdminApproved,
        themeVotes: themeVotes.filter((v) => allowedSessionIds.has(Number(v.session_id))),
        fgdRecommendations: allowedRecommendations,
        teamObservationsSummary: obsSummaryRows.filter((o) => allowedSessionIds.has(Number(o.session_id))).map((o) => ({
          session_id: o.session_id,
          plan_code: o.plan_code || `FGD-${o.session_id}`,
          consensus_level: o.team_consensus_level || "belum tersedia",
          has_notes: Boolean(o.has_notes),
        })),
        reviewTrail: {
          approvers: approverRows.map((a) => a.user_name),
          lastApprovedAt: approverRows[0]?.created_at
            ? String(approverRows[0].created_at).slice(0, 10)
            : null,
          aiFieldsModified: Number(aiModRow?.cnt || 0),
          aiFieldsRejected: Number(aiRejRow?.cnt || 0),
        },
      };
      let d2Sessions: Array<{
        sessionId: number;
        sessionLabel: string;
        panelVersion: number;
        simulation: boolean;
        participants: number;
        countsCheckedTwice: boolean;
        orderStatus: string;
        canConfirmOrder: boolean;
        top3: string[];
        finalStatus: string;
        finalLeaders: string[];
        finalVotes: Record<string, number> | null;
        stickers: Record<string, number | null>;
        themeNames: Record<string, string>;
        runoffTrace: Array<{
          roundIndex: number;
          tiedIds: string[];
          votes: Record<string, number>;
          valid: boolean;
          reason?: string;
        }>;
        criticalIds: string[];
        expectedTotalStickers: number;
        actualTotalStickers: number | null;
        alasanPilihanAkhir?: string;
        keberatan?: string;
        reviewStatus: string;
        ratificationStatus: string;
      }> = [];
      try {
        const d2Rows = !perms.canViewRuns || allowedSessionIds.size === 0 ? [] : await queryAll<{
          session_id: number;
          panel_version: number;
          is_simulation: number;
          participants: number;
          counts_checked_twice: number;
          panel_themes_json: string;
          final_votes_json: string | null;
          notes_json: string | null;
          order_status: string;
          can_confirm_order: number;
          top3_json: string | null;
          final_status: string;
          final_leaders_json: string | null;
          stickers_json: string | null;
          critical_ids_json: string | null;
          runoff_trace_json: string | null;
          review_status: string;
          ratification_status: string;
          is_active_version: number;
        }>(
          useOfficialQuery
            ? `SELECT session_id, panel_version, is_simulation, participants, counts_checked_twice,
                      panel_themes_json, final_votes_json, notes_json, order_status, can_confirm_order,
                      top3_json, final_status, final_leaders_json, stickers_json, critical_ids_json,
                      runoff_trace_json, review_status, ratification_status, is_active_version
               FROM fgd_d2_panel_versions
               WHERE ratification_status = 'RATIFIED' AND is_simulation = 0
               ORDER BY session_id ASC, panel_version DESC`
            : `SELECT session_id, panel_version, is_simulation, participants, counts_checked_twice,
                      panel_themes_json, final_votes_json, notes_json, order_status, can_confirm_order,
                      top3_json, final_status, final_leaders_json, stickers_json, critical_ids_json,
                      runoff_trace_json, review_status, ratification_status, is_active_version
               FROM fgd_d2_panel_versions
               WHERE is_active_version = 1
               ORDER BY session_id ASC, panel_version DESC`
        );
        const seenSession = new Set<number>();
        d2Sessions = d2Rows
          .filter((r) => {
            if (!allowedSessionIds.has(Number(r.session_id))) return false;
            if (Number(r.is_simulation) !== simulationById.get(Number(r.session_id))) return false;
            if (useOfficialQuery && (Number(r.is_simulation) !== 0 || r.ratification_status !== "RATIFIED")) return false;
            if (seenSession.has(r.session_id)) return false;
            seenSession.add(r.session_id);
            return true;
          })
          .map((r) => {
            const themesArr: Array<{ id: string; name?: string }> = JSON.parse(r.panel_themes_json || "[]");
            const themeNames: Record<string, string> = {};
            for (const t of themesArr) themeNames[t.id] = t.name || t.id;
            const notesObj = JSON.parse(r.notes_json || "{}");
            const stickersObj: Record<string, number | null> = JSON.parse(r.stickers_json || "{}");
            const recordedVals = Object.values(stickersObj).filter((v): v is number => typeof v === "number");
            const actualTotal = recordedVals.length > 0 ? recordedVals.reduce((a, b) => a + b, 0) : null;
            return {
              sessionId: r.session_id,
              sessionLabel: `Sesi #${r.session_id}`,
              panelVersion: r.panel_version,
              simulation: Number(r.is_simulation) === 1,
              participants: r.participants,
              countsCheckedTwice: r.counts_checked_twice === 1,
              orderStatus: r.order_status,
              canConfirmOrder: r.can_confirm_order === 1,
              top3: JSON.parse(r.top3_json || "[]"),
              finalStatus: r.final_status,
              finalLeaders: JSON.parse(r.final_leaders_json || "[]"),
              finalVotes: r.final_votes_json ? JSON.parse(r.final_votes_json) : null,
              stickers: stickersObj,
              themeNames,
              runoffTrace: JSON.parse(r.runoff_trace_json || "[]"),
              criticalIds: JSON.parse(r.critical_ids_json || "[]"),
              expectedTotalStickers: r.participants * 3,
              actualTotalStickers: actualTotal,
              alasanPilihanAkhir:
                r.final_status !== "BELUM_ADA" ? notesObj.alasanPilihanAkhir || undefined : undefined,
              keberatan: notesObj.keberatan || undefined,
              reviewStatus: r.review_status,
              ratificationStatus: r.ratification_status,
            };
          });
      } catch (d2Err: unknown) {
        const code = (d2Err as { code?: string })?.code;
        if (code !== "ER_NO_SUCH_TABLE") {
          throw d2Err;
        }
      }

      modelInput.d2Sessions = d2Sessions;
    }

    const model = buildReportModel(modelInput);
    const charts = generateReportCharts(model);

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "EXPORT",
      entityType: "FGD_REPORT",
      summary: `Mengekspor Laporan FGD (format: ${format.toUpperCase()}, hash: ${model.meta.shortHash8}, status: ${model.meta.status}${model.meta.singleAdminApproved ? ", disetujui tanpa pemeriksa kedua" : ""})`,
    });

    if (format === "docx") {
      const buf = await renderDocxReport(model, charts);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition":
            'attachment; filename="Laporan_Hasil_FGD_Putaran_1.docx"',
        },
      });
    }

    if (format === "xlsx") {
      const buf = await renderXlsxReport(model);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition":
            'attachment; filename="Laporan_Hasil_FGD_Putaran_1.xlsx"',
        },
      });
    }

    const pdfBuf = renderPdfReport(model, charts);
    return new NextResponse(new Uint8Array(pdfBuf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'attachment; filename="Laporan_Hasil_FGD_Putaran_1.pdf"',
      },
    });
  } catch (err) {
    console.error("FGD executive report export error:", err);
    return NextResponse.json(
      { error: "Gagal mengekspor laporan kebijakan HC/OD." },
      { status: 500 }
    );
  }
}
