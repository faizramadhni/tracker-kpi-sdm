import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { signSessionToken } from "../src/lib/auth-utils";
import { anonymizeTranscriptText } from "../src/lib/fgd-transcript-analyzer";
import { buildReportModel } from "../src/lib/report-model";
import { assertSafeLocalTestDb } from "../scripts/reconcile-t3";

const ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "KOORDINATOR",
  "STAF_SDM",
  "PIMPINAN",
  "VISITOR",
] as const;

type Role = (typeof ROLES)[number];

interface AuditEntry {
  userId: number | null;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  summary: string;
  newValue?: unknown;
}

function createFixtureStore() {
  const auditLogs: AuditEntry[] = [];
  let emptyP1Mode = false;

  const settings = [
    { key: "min_respondent_threshold", value: "2" }, // Harus dipaksa >= 5
    { key: "kpi_csi_threshold", value: "80" },
    { key: "satisfaction_target_pct", value: "80" },
    { key: "kpi_satisfied_definition", value: "PROPORTION" },
  ];

  const gates = [
    { id: 1, code: "A", title: "Gate A", description: "", status: "TERPENUHI", approved_by: "Admin", approved_at: "2026-12-01" },
    { id: 2, code: "B", title: "Gate B", description: "", status: "TERPENUHI", approved_by: "Admin", approved_at: "2026-12-01" },
    { id: 3, code: "C", title: "Gate C", description: "", status: "TERPENUHI", approved_by: "Admin", approved_at: "2026-12-01" },
    { id: 4, code: "D", title: "Gate D", description: "", status: "TERPENUHI", approved_by: "Admin", approved_at: "2026-12-01" },
  ];

  const aggRows = [
    { id: 1, round: "P1", unit_id: null, unit_name: null, job_level: null, dimension: "Keseluruhan", respondent_count: 445, avg_csi: 78.4, satisfied_pct: 54.2, enps_promoter_pct: 40, enps_passive_pct: 35, enps_detractor_pct: 25 },
    { id: 2, round: "P1", unit_id: null, unit_name: null, job_level: null, dimension: "Organisasi", respondent_count: 320, avg_csi: 76.0, satisfied_pct: 52.5, enps_promoter_pct: 40, enps_passive_pct: 35, enps_detractor_pct: 25 },
    { id: 3, round: "P1", unit_id: 10, unit_name: "UnitBesarSatu", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 25, avg_csi: 80.1, satisfied_pct: 60.0, enps_promoter_pct: null, enps_passive_pct: null, enps_detractor_pct: null },
    { id: 4, round: "P1", unit_id: 11, unit_name: "UnitBesarDua", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 15, avg_csi: 75.0, satisfied_pct: 48.0, enps_promoter_pct: null, enps_passive_pct: null, enps_detractor_pct: null },
    { id: 5, round: "P1", unit_id: 12, unit_name: "UnitTertekan2A", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 2, avg_csi: 90.0, satisfied_pct: 100.0, enps_promoter_pct: null, enps_passive_pct: null, enps_detractor_pct: null },
    { id: 6, round: "P1", unit_id: 13, unit_name: "UnitTertekan3B", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 3, avg_csi: 50.0, satisfied_pct: 0.0, enps_promoter_pct: null, enps_passive_pct: null, enps_detractor_pct: null },
    { id: 7, round: "P1", unit_id: 14, unit_name: "UnitTertekan4C", job_level: null, dimension: "Ringkasan CSI Unit", respondent_count: 4, avg_csi: 70.0, satisfied_pct: 50.0, enps_promoter_pct: null, enps_passive_pct: null, enps_detractor_pct: null },
  ];

  const monitoringUnits = [
    { id: 10, name: "UnitBesarSatu", active_employees: 30, invited_count: 30, responded_count: 25, recorded_at: "2026-12-10" },
    { id: 12, name: "UnitTertekan2A", active_employees: 3, invited_count: 3, responded_count: 2, recorded_at: "2026-12-10" },
  ];

  const themes = [
    { id: 1, session_id: 1, plan_code: "FGD-1", group_name: "Guru", theme_category: "Kompensasi", csi_dimension: "Benefit & Kompensasi", linked_survey_items: "Q20", anonymized_quote: "KutipanResmiDisetujui", quote_approved: 1, impact_note: "Dampak", root_cause_note: "Akar", proposed_solution: "Usulan", action_category: "C", is_strong_theme: 1, team_urgency_score: 4, consensus_level: "MAYORITAS", relevance_score: 80, is_simulation: 1 },
    { id: 2, session_id: 1, plan_code: "FGD-1", group_name: "Guru", theme_category: "Beban Kerja", csi_dimension: "Pekerjaan", linked_survey_items: "Q6", anonymized_quote: "KutipanRahasiaBelumDisetujui", quote_approved: 0, impact_note: "Dampak 2", root_cause_note: "Akar 2", proposed_solution: "Usulan 2", action_category: "B", is_strong_theme: 0, team_urgency_score: 3, consensus_level: "SEBAGIAN", relevance_score: 50, is_simulation: 1 },
  ];

  return {
    auditLogs,
    setEmptyP1Mode(v: boolean) {
      emptyP1Mode = v;
    },
    async queryAll(sql: string) {
      if (sql.includes("FROM system_settings")) return settings;
      if (sql.includes("FROM decision_gates")) return gates;
      if (sql.includes("FROM survey_aggregate_results")) return emptyP1Mode ? [] : aggRows;
      if (sql.includes("FROM units u")) return monitoringUnits;
      if (sql.includes("FROM fgd_qualitative_themes")) {
        if (sql.includes("quote_approved, 0) = 1")) {
          return themes.filter((t) => t.quote_approved === 1);
        }
        return themes;
      }
      if (sql.includes("FROM fgd_sessions")) return [{ id: 1, plan_code: "FGD-1", group_code: "G", group_name: "Guru", session_date: "2026-12-05", participant_count: 8, status: "Selesai", has_transcript: 1, is_simulation: 1 }];
      if (sql.includes("FROM fgd_job_groups")) return [{ id: 1, code: "G", name: "Guru", level_mapping_desc: "Guru", mapped_job_levels: "Guru", target_participants: 8, sort_order: 1 }];
      if (sql.includes("FROM employees")) return [{ nip: "1001", nama: "Pegawai Uji", email: "pegawai@uji.test", job_level: "Guru", unit_id: 10, unit_name: "UnitBesarSatu", tenure_years: 2 }];
      return [];
    },
    async queryOne(sql: string) {
      if (sql.includes("FROM survey_aggregate_results")) {
        if (emptyP1Mode) return null;
        if (sql.includes("SUM(respondent_count)")) return { tot_n: 40, weighted_csi: 3128, weighted_sat: 2220 };
        return aggRows[0];
      }
      if (sql.includes("FROM survey_import_metadata")) return emptyP1Mode ? null : { round: "P1", snapshot_date: "2026-12-10", source_label: "Uji", total_respondents: 445, complete_25_count: 320, satisfied_official_count: 241, missing_item_count: 125, duplicate_count: 0, exact_threshold_count: 137, csi_histogram_json: "[]", is_simulation: 0 };
      if (sql.includes("survey_p1_filled = 1")) return { cnt: 441 };
      if (sql.includes("FROM employees")) return { cnt: 513 };
      if (sql.includes("FROM units")) return { total_active: 513 };
      if (sql.includes("FROM survey_monitoring_snapshots")) return { responded: emptyP1Mode ? 0 : 445, snapshot_count: emptyP1Mode ? 0 : 2 };
      if (sql.includes("FROM fgd_session_plans")) return { cnt: 7 };
      return { cnt: 0 };
    },
    async execute() {
      return { insertId: 1, affectedRows: 1 };
    },
    async logAudit(entry: AuditEntry) {
      auditLogs.push(entry);
    },
  };
}

test("DB guard rejects non-local non-test databases", () => {
  assert.throws(() => assertSafeLocalTestDb("prod-mysql.dareliman.or.id", "tracker_kpi"), /DITOLAK/);
  assert.doesNotThrow(() => assertSafeLocalTestDb("localhost", "tracker_kpi_test"));
});

test("HTTP Integration: 7 endpoints x 6 roles + Audit Data + empty P1 + masking edge cases", async () => {
  const store = createFixtureStore();
  let currentCookieHeader = "";

  const origLoad = (Module as unknown as { _load: (...args: unknown[]) => unknown })._load;
  (Module as unknown as { _load: (...args: unknown[]) => unknown })._load = function (
    ...args: unknown[]
  ) {
    let request = String(args[0] ?? "");
    const parent = args[1];
    const isMain = args[2];
    if (request === "next/headers") {
      return {
        cookies: async () => ({
          get: (name: string) => {
            if (name === "kpi_sdm_session" && currentCookieHeader) {
              return { value: currentCookieHeader };
            }
            return undefined;
          },
        }),
      };
    }
    if (request === "@/lib/db" || request.endsWith("/db") || request.endsWith("\\db")) {
      return {
        queryAll: store.queryAll,
        queryOne: store.queryOne,
        execute: store.execute,
        logAudit: store.logAudit,
      };
    }
    if (request.startsWith("@/")) {
      request = join(__dirname, "../src", request.slice(2));
    }
    return origLoad.call(this, request, parent, isMain);
  };

  try {
    const dashboardRoute = await import("../src/app/api/dashboard/route");
    const resultsRoute = await import("../src/app/api/results/route");
    const reportsRoute = await import("../src/app/api/reports/route");
    const fgdRoute = await import("../src/app/api/fgd/route");
    const reportExportRoute = await import("../src/app/api/fgd/report-export/route");
    const monitoringRoute = await import("../src/app/api/monitoring/route");
    const auditDataRoute = await import("../src/app/api/audit-data/route");

    const makeReq = (url: string, init?: { method?: string; body?: string }) =>
      new NextRequest(url, {
        method: init?.method || "GET",
        body: init?.body,
        headers: init?.body ? { "Content-Type": "application/json" } : undefined,
      });

    for (const role of ROLES) {
      currentCookieHeader = signSessionToken({
        userId: 1,
        username: role.toLowerCase(),
        name: `User ${role}`,
        role: role as Role,
      });

      // 1. dashboard
      const dashRes = await dashboardRoute.GET();
      const dashText = await dashRes.text();
      assert.equal(dashRes.status, 200);
      assert.equal(dashText.includes("suppressed"), false);
      assert.equal(dashText.includes("UnitTertekan"), false);

      // 2. results
      const resRes = await resultsRoute.GET();
      const resText = await resRes.text();
      assert.equal(resRes.status, 200);
      assert.equal(resText.includes("suppressed"), false, `results tidak boleh mengandung kata suppressed untuk ${role}`);
      for (const small of ["UnitTertekan2A", "UnitTertekan3B", "UnitTertekan4C"]) {
        assert.equal(resText.includes(small), false, `results tidak boleh bocor ${small} untuk ${role}`);
      }

      // 3. reports
      const repRes = await reportsRoute.GET();
      const repText = await repRes.text();
      assert.equal(repRes.status, 200);
      assert.equal(repText.includes("suppressed"), false);
      assert.equal(repText.includes("UnitTertekan"), false);
      assert.equal(repText.includes("KutipanRahasiaBelumDisetujui"), false);

      // 4. fgd
      const fgdRes = await fgdRoute.GET(makeReq("http://localhost:3000/api/fgd"));
      const fgdText = await fgdRes.text();
      assert.equal(fgdRes.status, 200);
      assert.equal(fgdText.includes("suppressed"), false);
      if (role === "PIMPINAN" || role === "VISITOR") {
        assert.equal(fgdText.includes("KutipanRahasiaBelumDisetujui"), false);
      }

      // 5. report-export (XLSX & PDF)
      const expRes = await reportExportRoute.GET(
        makeReq("http://localhost:3000/api/fgd/report-export?format=pdf")
      );
      const expBuf = Buffer.from(await expRes.arrayBuffer());
      assert.equal(expRes.status, 200);
      const expStr = expBuf.toString("latin1");
      assert.equal(expStr.includes("UnitTertekan"), false);
      assert.equal(expStr.includes("KutipanRahasiaBelumDisetujui"), false);

      // 6. monitoring
      const monRes = await monitoringRoute.GET();
      const monText = await monRes.text();
      assert.equal(monRes.status, 200);
      assert.equal(monText.includes("suppressed"), false);
      if (role === "PIMPINAN" || role === "VISITOR") {
        assert.equal(monText.includes("UnitTertekan2A"), false);
      }

      // 7. audit-data
      const isAdmin = role === "SUPER_ADMIN" || role === "ADMIN";
      const adNoReason = await auditDataRoute.POST(
        makeReq("http://localhost:3000/api/audit-data", {
          method: "POST",
          body: JSON.stringify({ reason: "" }),
        })
      );
      assert.equal(adNoReason.status, isAdmin ? 400 : 403);
      assert.equal((await adNoReason.text()).includes("UnitTertekan"), false);

      const adValid = await auditDataRoute.POST(
        makeReq("http://localhost:3000/api/audit-data", {
          method: "POST",
          body: JSON.stringify({ reason: "Pemeriksaan rutin kelengkapan data oleh Kabid SDM", round: "P1" }),
        })
      );
      if (isAdmin) {
        assert.equal(adValid.status, 200);
        const adBody = await adValid.text();
        assert.ok(adBody.includes("UnitTertekan2A"));
      } else {
        assert.equal(adValid.status, 403);
      }
    }

    // Verify audit_logs recorded AUDIT_VIEW with reason and filters
    const auditViewLogs = store.auditLogs.filter((l) => l.action === "AUDIT_VIEW");
    assert.equal(auditViewLogs.length, 2); // SUPER_ADMIN & ADMIN only

    // Verify empty P1 mode returns null (no 79.0 / 66.4 fallbacks)
    store.setEmptyP1Mode(true);
    const emptyDash = await dashboardRoute.GET();
    const emptyJson = (await emptyDash.json()) as {
      provisionalBaseline: { avgCsiPct: number | null; csiGe80Pct: number | null };
    };
    assert.equal(emptyJson.provisionalBaseline.avgCsiPct, null);
    assert.equal(emptyJson.provisionalBaseline.csiGe80Pct, null);
  } finally {
    (Module as unknown as { _load: (...args: unknown[]) => unknown })._load = origLoad;
  }

  // Verify AuditDataClient has no export/copy buttons & blocks copy
  const auditClientSrc = readFileSync(
    join(process.cwd(), "src/components/AuditDataClient.tsx"),
    "utf8"
  );
  assert.ok(auditClientSrc.includes("onCopy={(e) => e.preventDefault()}"));
  assert.equal(/<button[^>]*>[\s\S]*?(Export|Ekspor|Download|Unduh|Salin|Copy)|navigator\.clipboard/i.test(auditClientSrc), false);
});

test("Masking 4d: Ustadz Ali masked, standalone Nur/Edi and common words not masked unless extraMaskWords", () => {
  const raw =
    "Ustadz Ali menyampaikan saran. Nur cahaya dan Edi berjalan indah dengan budi pekerti.";
  const res = anonymizeTranscriptText(raw, [
    { nip: "9999", nama: "Muhammad Ali", email: "ali@test.id" },
  ]);
  assert.equal(res.anonymizedText.includes("Ustadz Ali"), false);
  assert.ok(res.anonymizedText.includes("Nur cahaya"));
  assert.ok(res.anonymizedText.includes("Edi berjalan indah"));
  assert.ok(res.maskBreakdown.honorificName >= 1);

  const resExtra = anonymizeTranscriptText(
    raw,
    [{ nip: "9999", nama: "Muhammad Ali", email: "ali@test.id" }],
    ["Edi"]
  );
  assert.equal(resExtra.anonymizedText.includes("Edi"), false);
  assert.equal(resExtra.maskBreakdown.extraWords, 1);
});

test("ReportModel T3: N mismatch warns in Draf and blocks Final", () => {
  const model = buildReportModel({
    generatedAtIso: "2026-12-16T08:00:00+07:00",
    settings: {
      min_respondent_threshold: "5",
      satisfaction_target_pct: "80",
      report_status: "Final",
      fgd_data_mode: "REAL",
    },
    activeEmployeesCount: 513,
    surveyRespondedCount: 441,
    surveyMetadata: null,
    surveyAggregates: [
      { round: "P1", unit_id: null, job_level: null, dimension: "Keseluruhan", respondent_count: 445, avg_csi: 78.4, satisfied_pct: 54.2 },
    ],
    plannedSessionsTotal: 7,
    plannedGroupNames: [],
    sessions: [],
    themes: [],
    priorityIssues: [],
  });

  assert.equal(model.meta.status, "Draf");
  assert.ok(model.meta.nMismatchWarning?.includes("445"));
  assert.ok(model.meta.nMismatchWarning?.includes("441"));
  assert.ok(model.meta.statusBlockedReason?.includes("selisih N"));
});
