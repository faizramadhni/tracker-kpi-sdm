import test from "node:test";
import assert from "node:assert/strict";
import {
  applyDynamicScheduleWarnings,
  computeTaskScheduleWarning,
} from "../src/lib/schedule-sync";

test("clears warning when Tahap 17 end_date matches survey_close_date", () => {
  const warning = computeTaskScheduleWarning(
    {
      code: "17",
      status: "SELESAI",
      start_date: "2026-09-12",
      end_date: "2026-12-09",
      actual_end_date: "2026-12-09",
      schedule_warning: "Jadwal tidak sinkron: data menunjukkan survei dibuka 12 Sep dan ditutup 9 Des 2026",
    },
    { survey_close_date: "2026-12-09" }
  );
  assert.equal(warning, null);
});

test("clears warning when Tahap 17 is SELESAI and actual_end_date matches survey_close_date", () => {
  const warning = computeTaskScheduleWarning(
    {
      code: "17",
      status: "SELESAI",
      start_date: "2026-10-01",
      end_date: "2026-11-30",
      actual_end_date: "2026-12-09",
    },
    { survey_close_date: "2026-12-09" }
  );
  assert.equal(warning, null);
});

test("warns dynamically when Tahap 17 end_date differs from survey_close_date", () => {
  const warning = computeTaskScheduleWarning(
    {
      code: "17",
      status: "BERJALAN",
      start_date: "2026-10-01",
      end_date: "2026-11-30",
    },
    { survey_close_date: "2026-12-09" }
  );
  assert.match(warning ?? "", /2026-11-30/);
  assert.match(warning ?? "", /2026-12-09/);
});

test("warns when Tahap 18 deadline is earlier than survey_close_date", () => {
  const warning = computeTaskScheduleWarning(
    {
      code: "18",
      status: "BELUM",
      start_date: "2026-11-01",
      end_date: "2026-11-30",
    },
    { survey_close_date: "2026-12-09" }
  );
  assert.match(warning ?? "", /Tahap 18/);
  assert.match(warning ?? "", /2026-11-30/);
});

test("clears warning for Tahap 18 when deadline is after survey_close_date", () => {
  const warning = computeTaskScheduleWarning(
    {
      code: "18",
      status: "BELUM",
      start_date: "2026-12-10",
      end_date: "2026-12-30",
    },
    { survey_close_date: "2026-12-09" }
  );
  assert.equal(warning, null);
});

test("warns when Tahap 20 differs from survey_p2_date and ignores placeholder", () => {
  const withPlaceholder = computeTaskScheduleWarning(
    {
      code: "20",
      status: "BELUM",
      start_date: "2027-05-01",
      end_date: "2027-05-31",
    },
    { survey_p2_date: "[ISI]" }
  );
  assert.equal(withPlaceholder, null);

  const mismatched = computeTaskScheduleWarning(
    {
      code: "20",
      status: "BELUM",
      start_date: "2027-05-01",
      end_date: "2027-05-31",
    },
    { survey_p2_date: "2027-06-05" }
  );
  assert.match(mismatched ?? "", /2027-06-05/);
});

test("warns when start_date is after end_date", () => {
  const tasks = applyDynamicScheduleWarnings(
    [
      {
        code: "19",
        status: "BELUM",
        start_date: "2027-04-01",
        end_date: "2027-03-31",
      },
    ],
    {}
  );
  assert.match(tasks[0].schedule_warning ?? "", /tanggal mulai/);
});
