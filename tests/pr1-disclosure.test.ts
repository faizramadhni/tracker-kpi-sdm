import test from "node:test";
import assert from "node:assert/strict";
import {
  GENERIC_SUPPRESSION_MESSAGE,
  applyDisclosureControl,
  resolveMinCellN,
} from "../src/lib/disclosure";
import { anonymizeTranscriptText } from "../src/lib/fgd-transcript-analyzer";

test("resolveMinCellN forces floor of 5 even when setting < 5", () => {
  const r2 = resolveMinCellN("2");
  assert.equal(r2.minCellN, 5);
  assert.equal(r2.belowFloorWarning, true);

  const r10 = resolveMinCellN("10");
  assert.equal(r10.minCellN, 10);
  assert.equal(r10.belowFloorWarning, false);

  const rNull = resolveMinCellN(null);
  assert.equal(rNull.minCellN, 5);
  assert.equal(rNull.belowFloorWarning, false);
});

test("applyDisclosureControl removes N < 5, applies complementary suppression, and masks 0%/100% under N=10", () => {
  // Unit ber-N 1, 2, 3, 4, 5, 6, 10
  const rows = [
    { unit_id: 1, unit_name: "U1", respondent_count: 1, satisfied_pct: 50 },
    { unit_id: 2, unit_name: "U2", respondent_count: 2, satisfied_pct: 50 },
    { unit_id: 3, unit_name: "U3", respondent_count: 3, satisfied_pct: 50 },
    { unit_id: 4, unit_name: "U4", respondent_count: 4, satisfied_pct: 50 },
    { unit_id: 5, unit_name: "U5", respondent_count: 5, satisfied_pct: 100 }, // N<10 & 100% -> null
    { unit_id: 6, unit_name: "U6", respondent_count: 6, satisfied_pct: 0 }, // N<10 & 0% -> null
    { unit_id: 7, unit_name: "U10", respondent_count: 10, satisfied_pct: 100 }, // N>=10 -> stays 100
  ];

  const res = applyDisclosureControl(rows, { minCellN: 5 });
  assert.deepEqual(
    res.visible.map((r) => r.unit_name),
    ["U5", "U6", "U10"]
  );
  assert.equal(res.visible[0].satisfied_pct, null);
  assert.equal(res.visible[1].satisfied_pct, null);
  assert.equal(res.visible[2].satisfied_pct, 100);
  assert.equal(res.hasSuppressed, true);
  assert.equal(res.genericMessage, GENERIC_SUPPRESSION_MESSAGE);

  // Penekanan pelengkap: tepat 1 sel ditekan + ada total pembanding -> 1 sel terkecil berikutnya ikut ditekan
  const singleSuppressed = [
    { unit_id: 1, unit_name: "Small1", respondent_count: 3, satisfied_pct: 50 },
    { unit_id: 2, unit_name: "NextSmallest", respondent_count: 7, satisfied_pct: 60 },
    { unit_id: 3, unit_name: "Large", respondent_count: 40, satisfied_pct: 75 },
  ];
  const compRes = applyDisclosureControl(singleSuppressed, {
    minCellN: 5,
    hasComparisonTotal: true,
  });
  assert.deepEqual(
    compRes.visible.map((r) => r.unit_name),
    ["Large"]
  );
});

test("anonymizeTranscriptText masks inactive employees, emails, phones, honorifics, and partial names", () => {
  const raw =
    "Ustadz Ahmad Fajar (NIP 19901234, ahmad.nonaktif@dareliman.or.id, 081234567890) berkata bahwa Fajar dan Rina perlu dukungan. Ustadzah Maryam setuju.";
  const employees = [
    { nip: "19901234", nama: "Ahmad Fajar", email: "ahmad.nonaktif@dareliman.or.id" },
    { nip: "19915678", nama: "Rina Sari", email: "rina@dareliman.or.id" },
  ];
  const { anonymizedText, maskedCount } = anonymizeTranscriptText(raw, employees);
  assert.ok(maskedCount >= 5);
  for (const leak of [
    "Ahmad Fajar",
    "Fajar",
    "Rina",
    "Maryam",
    "19901234",
    "ahmad.nonaktif@dareliman.or.id",
    "081234567890",
  ]) {
    assert.equal(anonymizedText.includes(leak), false, `Tidak boleh ada "${leak}"`);
  }
});
