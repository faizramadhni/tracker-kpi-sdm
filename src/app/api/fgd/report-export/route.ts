import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { queryAll, queryOne, logAudit } from "@/lib/db";
import {
  buildReportModel,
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

    let modelInput;
    if (useFixture && ["SUPER_ADMIN", "ADMIN", "KOORDINATOR", "STAF_SDM"].includes(user.role)) {
      modelInput = createEdgeCaseSimulationFixture();
    } else {
      const settingsRows = await queryAll<{ key: string; value: string }>(
        "SELECT `key`, value FROM system_settings"
      );
      const settings: Record<string, string> = {};
      for (const s of settingsRows) settings[s.key] = s.value;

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
                COALESCE(s.is_simulation, 0) as is_simulation
         FROM fgd_sessions s
         JOIN fgd_job_groups g ON s.group_id = g.id
         LEFT JOIN fgd_transcripts tr ON tr.session_id = s.id
         ORDER BY s.id ASC`
      );

      const themes = await queryAll<RawThemeInput>(
        `SELECT t.id, t.session_id, s.plan_code, g.name as group_name,
                t.theme_category, t.csi_dimension, t.linked_survey_items,
                t.anonymized_quote, COALESCE(t.quote_approved, 0) as quote_approved,
                t.impact_note, t.root_cause_note, t.proposed_solution,
                t.action_category, t.team_urgency_score, t.consensus_level,
                t.relevance_score, COALESCE(t.is_simulation, 0) as is_simulation
         FROM fgd_qualitative_themes t
         JOIN fgd_sessions s ON t.session_id = s.id
         JOIN fgd_job_groups g ON s.group_id = g.id
         WHERE t.deleted_at IS NULL
         ORDER BY COALESCE(t.relevance_score, 0) DESC, t.id DESC`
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

      const isRealMode = settings.fgd_data_mode === "REAL";
      const filteredSessions = isRealMode
        ? sessions.filter((s) => Number(s.is_simulation) !== 1)
        : sessions;
      const simSessionIdSet = new Set(
        sessions.filter((s) => Number(s.is_simulation) === 1).map((s) => s.id)
      );
      const filteredThemes = isRealMode
        ? themes.filter((t) => Number(t.is_simulation) !== 1 && !simSessionIdSet.has(t.session_id))
        : themes;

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
        })),
        themes: filteredThemes,
        priorityIssues,
        piiDirectory,
        gatesPassedAll,
        hasDistinctReviewer: adminApproval.hasDistinctApprover,
        singleAdminApproved: adminApproval.singleAdminApproved,
      };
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
            'attachment; filename="Laporan_Kebijakan_HC_OD_Yayasan.docx"',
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
            'attachment; filename="Laporan_Kebijakan_HC_OD_Yayasan.xlsx"',
        },
      });
    }

    const pdfBuf = renderPdfReport(model, charts);
    return new NextResponse(new Uint8Array(pdfBuf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'attachment; filename="Laporan_Kebijakan_HC_OD_Yayasan.pdf"',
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
