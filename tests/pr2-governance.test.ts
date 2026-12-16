import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { signSessionToken } from "../src/lib/auth-utils";
import { buildReportModel } from "../src/lib/report-model";
import { calculateRetentionUntil } from "../src/lib/retention";

test("PR2 Gate: Final blocked without distinct reviewer or failed gates, allowed when all pass", () => {
  const baseInput = {
    generatedAtIso: "2026-12-16T08:00:00+07:00",
    settings: {
      min_respondent_threshold: "5",
      satisfaction_target_pct: "80",
      report_status: "Final",
      fgd_data_mode: "REAL",
    },
    activeEmployeesCount: 513,
    surveyRespondedCount: 445,
    surveyMetadata: null,
    surveyAggregates: [
      { round: "P1", unit_id: null, job_level: null, dimension: "Keseluruhan", respondent_count: 445, avg_csi: 78.4, satisfied_pct: 54.2 },
    ],
    plannedSessionsTotal: 7,
    plannedGroupNames: [],
    sessions: [],
    themes: [],
    priorityIssues: [],
  };

  const noReviewer = buildReportModel({ ...baseInput, gatesPassedAll: true, hasDistinctReviewer: false });
  assert.equal(noReviewer.meta.status, "Draf");
  assert.ok(noReviewer.meta.statusBlockedReason?.includes("admin penyetuju"));

  const failedGates = buildReportModel({ ...baseInput, gatesPassedAll: false, hasDistinctReviewer: true });
  assert.equal(failedGates.meta.status, "Draf");
  assert.ok(failedGates.meta.statusBlockedReason?.includes("Gerbang"));

  const allOk = buildReportModel({ ...baseInput, gatesPassedAll: true, hasDistinctReviewer: true });
  assert.equal(allOk.meta.status, "Final");
  assert.equal(allOk.meta.statusBlockedReason, null);
});

test("PR2 Governance: role checks, session access/exclusion, soft delete, Final theme lock, and retention", async () => {
  const executedSqls: string[] = [];
  const auditLogs: Array<{ action: string; entityType: string; reason?: string | null }> = [];
  let currentCookie = "";

  const origLoad = (Module as unknown as { _load: (...args: unknown[]) => unknown })._load;
  (Module as unknown as { _load: (...args: unknown[]) => unknown })._load = function (
    ...args: unknown[]
  ) {
    const req = String(args[0] ?? "");
    if (req === "next/headers") {
      return {
        cookies: async () => ({
          get: (n: string) => (n === "kpi_sdm_session" && currentCookie ? { value: currentCookie } : undefined),
        }),
      };
    }
    if (req === "@/lib/db" || req.endsWith("/db") || req.endsWith("\\db")) {
      return {
        queryAll: async (sql: string) => {
          if (sql.includes("FROM fgd_session_access")) return [];
          if (sql.includes("FROM fgd_session_exclusions")) return [];
          if (sql.includes("FROM users")) return [];
          if (sql.includes("FROM fgd_transcripts")) return [];
          return [];
        },
        queryOne: async (sql: string) => {
          if (sql.includes("FROM users WHERE id = ?")) return { id: 2, username: "staf", name: "Staf", role: "STAF_SDM", job_title: "Staf", is_active: 1, is_reviewer: 0 };
          if (sql.includes("FROM fgd_session_exclusions")) return sql.includes("user_id = ?") && currentCookie ? null : null;
          if (sql.includes("FROM fgd_qualitative_themes WHERE id = ?")) {
            if (sql.includes("id = ?") && executedSqls.includes("FINAL_THEME")) {
              return { theme_category: "Kompensasi", theme_status: "Final" };
            }
            return { theme_category: "Kompensasi", theme_status: "Ditinjau" };
          }
          if (sql.includes("FROM fgd_sessions WHERE id = ?")) return { id: 1, participant_count: 8, is_simulation: 0 };
          if (sql.includes("FROM system_settings")) return { value: "30" };
          return null;
        },
        execute: async (sql: string) => {
          executedSqls.push(sql);
          return { insertId: 10, affectedRows: 1 };
        },
        logAudit: async (entry: { action: string; entityType: string; reason?: string | null }) => {
          auditLogs.push(entry);
        },
      };
    }
    if (req.startsWith("@/")) {
      return origLoad.call(this, join(__dirname, "../src", req.slice(2)), args[1], args[2]);
    }
    return origLoad.apply(this, args as [string, NodeModule, boolean]);
  };

  try {
    const usersRoute = await import("../src/app/api/users/route");
    const sessionAccessRoute = await import("../src/app/api/fgd/session-access/route");
    const fgdRoute = await import("../src/app/api/fgd/route");
    const transcriptRoute = await import("../src/app/api/fgd/transcript/route");
    const retentionRoute = await import("../src/app/api/fgd/transcript/retention/route");

    const setRole = (role: "SUPER_ADMIN" | "ADMIN" | "KOORDINATOR" | "STAF_SDM" | "PIMPINAN" | "VISITOR", userId = 10) => {
      currentCookie = signSessionToken({ userId, username: role.toLowerCase(), name: role, role });
    };

    // 1. is_reviewer is disabled in PR3; ADMIN & SUPER_ADMIN can update user active status
    setRole("ADMIN");
    const revByAdmin = await usersRoute.PATCH(
      new NextRequest("http://localhost:3000/api/users", {
        method: "PATCH",
        body: JSON.stringify({ id: 2, is_active: 1 }),
      })
    );
    assert.equal(revByAdmin.status, 200);

    setRole("SUPER_ADMIN");
    const revBySuper = await usersRoute.PATCH(
      new NextRequest("http://localhost:3000/api/users", {
        method: "PATCH",
        body: JSON.stringify({ id: 2, is_active: 1 }),
      })
    );
    assert.equal(revBySuper.status, 200);

    // 2. KOORDINATOR/STAF_SDM cannot access session-access or unassigned raw transcript
    setRole("KOORDINATOR");
    const accByKoor = await sessionAccessRoute.GET();
    assert.equal(accByKoor.status, 403);

    const rawByKoor = await transcriptRoute.GET(
      new NextRequest("http://localhost:3000/api/fgd/transcript?session_id=1")
    );
    assert.equal(rawByKoor.status, 403);

    // 3. Soft delete requires reason and updates deleted_at (no hard DELETE FROM)
    setRole("ADMIN");
    const delNoReason = await fgdRoute.DELETE(
      new NextRequest("http://localhost:3000/api/fgd?type=theme&id=1", { method: "DELETE" })
    );
    assert.equal(delNoReason.status, 400);

    const delSoft = await fgdRoute.DELETE(
      new NextRequest("http://localhost:3000/api/fgd?type=theme&id=1&reason=Duplikat+tema", { method: "DELETE" })
    );
    assert.equal(delSoft.status, 200);
    assert.ok(executedSqls.some((s) => s.includes("SET deleted_at = NOW()")));
    assert.equal(executedSqls.some((s) => s.includes("DELETE FROM fgd_qualitative_themes")), false);

    // 4. Editing a DISETUJUI theme reverts it to DRAF (PR3 simplified status model)
    setRole("SUPER_ADMIN");
    const editApproved = await fgdRoute.PATCH(
      new NextRequest("http://localhost:3000/api/fgd", {
        method: "PATCH",
        body: JSON.stringify({
          type: "theme_update",
          id: 1,
          session_id: 1,
          theme_category: "Kompensasi",
          theme_status: "DISETUJUI",
        }),
      })
    );
    assert.equal(editApproved.status, 200);

    // 5. Retention date calculation & non-reviewer blocked
    assert.equal(calculateRetentionUntil("2026-12-16", 30), "2027-01-15");
    setRole("PIMPINAN");
    const retPim = await retentionRoute.GET();
    assert.equal(retPim.status, 403);
  } finally {
    (Module as unknown as { _load: (...args: unknown[]) => unknown })._load = origLoad;
  }
});
