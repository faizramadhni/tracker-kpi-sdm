import test from "node:test";
import assert from "node:assert/strict";
import {
  getFgdV2Permissions,
  isRatificationAuthority,
} from "../src/lib/fgd-ai-v2-rbac";
import { FGD_V2_PHASE1_TABLES_DDL } from "../src/lib/fgd-ai-v2-ddl";

test("RBAC 6 Roles: SUPER_ADMIN and ADMIN have operational + ratification rights; only SUPER_ADMIN has global AI config", () => {
  const sa = getFgdV2Permissions("SUPER_ADMIN");
  assert.equal(sa.canViewRuns, true);
  assert.equal(sa.canRunSystem1, true);
  assert.equal(sa.canRunSystem2, true);
  assert.equal(sa.canControlRun, true);
  assert.equal(sa.canSetActiveVersion, true);
  assert.equal(sa.canReviewAndRatify, true);
  assert.equal(sa.canConfigureGlobalAi, true);

  const admin = getFgdV2Permissions("ADMIN");
  assert.equal(admin.canViewRuns, true);
  assert.equal(admin.canRunSystem1, true);
  assert.equal(admin.canRunSystem2, true);
  assert.equal(admin.canControlRun, true);
  assert.equal(admin.canSetActiveVersion, true);
  assert.equal(admin.canReviewAndRatify, true);
  assert.equal(admin.canConfigureGlobalAi, false);
});

test("RBAC 6 Roles: KOORDINATOR and STAF_SDM require session assignment and cannot run AI, review, or ratify", () => {
  for (const role of ["KOORDINATOR", "STAF_SDM"] as const) {
    const p = getFgdV2Permissions(role);
    assert.equal(p.canViewRuns, true);
    assert.equal(p.requiresSessionAssignment, true);
    assert.equal(p.canViewUnredactedQuotes, false);
    assert.equal(p.canRunSystem1, false);
    assert.equal(p.canRunSystem2, false);
    assert.equal(p.canControlRun, false);
    assert.equal(p.canSetActiveVersion, false);
    assert.equal(p.canReviewAndRatify, false);
    assert.equal(isRatificationAuthority(role), false);
  }
});

test("RBAC 6 Roles: PIMPINAN can review, ratify, and request reanalysis, but cannot run AI or view unredacted quotes", () => {
  const p = getFgdV2Permissions("PIMPINAN");
  assert.equal(p.canViewRuns, true);
  assert.equal(p.canViewUnredactedQuotes, false);
  assert.equal(p.canRunSystem1, false);
  assert.equal(p.canRunSystem2, false);
  assert.equal(p.canControlRun, false);
  assert.equal(p.canReviewAndRatify, true);
  assert.equal(p.canRequestReanalysis, true);
  assert.equal(p.canConfigureGlobalAi, false);
  assert.equal(isRatificationAuthority("PIMPINAN"), true);
});

test("RBAC 6 Roles: VISITOR has zero operational AI or ratification permissions", () => {
  const v = getFgdV2Permissions("VISITOR");
  assert.equal(v.canViewRuns, false);
  assert.equal(v.canRunSystem1, false);
  assert.equal(v.canRunSystem2, false);
  assert.equal(v.canReviewAndRatify, false);
  assert.equal(isRatificationAuthority("VISITOR"), false);
});

test("Ratification & Status Separation: DDL separates process status, review status, ratification status, and active flag", () => {
  const allSql = FGD_V2_PHASE1_TABLES_DDL.join("\n");
  assert.match(allSql, /ratification_status VARCHAR\(30\) NOT NULL DEFAULT 'BELUM_DISAHKAN'/);
  assert.match(allSql, /ratified_by_role VARCHAR\(30\) NULL/);
  assert.match(allSql, /run_version INT NOT NULL DEFAULT 1/);
  assert.match(allSql, /reviewer_role VARCHAR\(30\) NOT NULL DEFAULT 'ADMIN'/);
});
