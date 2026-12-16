import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateAdminFinalApproval,
  normalizeThemeStatus,
  resolveThemeStatusAfterEdit,
} from "../src/lib/fgd-governance";

test("Butir 1: normalizeThemeStatus maps legacy values to DRAF or DISETUJUI", () => {
  assert.equal(normalizeThemeStatus("Draf"), "DRAF");
  assert.equal(normalizeThemeStatus("Dianalisis"), "DRAF");
  assert.equal(normalizeThemeStatus(null), "DRAF");
  assert.equal(normalizeThemeStatus("Ditinjau"), "DISETUJUI");
  assert.equal(normalizeThemeStatus("Final"), "DISETUJUI");
  assert.equal(normalizeThemeStatus("DISETUJUI"), "DISETUJUI");
});

test("Butir 1: editing DISETUJUI theme reverts it to DRAF", () => {
  assert.equal(resolveThemeStatusAfterEdit("DISETUJUI", "DISETUJUI", true), "DRAF");
  assert.equal(resolveThemeStatusAfterEdit("Ditinjau", undefined, true), "DRAF");
  assert.equal(resolveThemeStatusAfterEdit("DRAF", "DISETUJUI", false), "DISETUJUI");
});

test("Butir 1: Final approval requires distinct admin when multiple admins exist, or singleAdminApproved when 1 active admin", () => {
  const twoAdminsDistinct = evaluateAdminFinalApproval([1, 2], 1);
  assert.equal(twoAdminsDistinct.hasDistinctApprover, true);
  assert.equal(twoAdminsDistinct.singleAdminApproved, false);
  assert.equal(twoAdminsDistinct.approvalNote, null);

  const singleAdmin = evaluateAdminFinalApproval([1], 1);
  assert.equal(singleAdmin.hasDistinctApprover, true);
  assert.equal(singleAdmin.singleAdminApproved, true);
  assert.equal(singleAdmin.approvalNote, "disetujui tanpa pemeriksa kedua");

  const zeroAdmins = evaluateAdminFinalApproval([], 1);
  assert.equal(zeroAdmins.hasDistinctApprover, false);
});
