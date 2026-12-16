import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { logAudit, queryOne } from "@/lib/db";

/**
 * Diagnostik baca-saja (khusus SUPER_ADMIN) untuk rekonsiliasi T3:
 * membandingkan jumlah responden pada baris agregat "Keseluruhan" vs employees.survey_p1_filled = 1
 * tanpa mengubah data dan tanpa menampilkan nama atau email pegawai.
 */
export async function GET() {
  const { user, errorResponse } = await requireApiUser(["SUPER_ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  const overallRow = await queryOne<{ respondent_count: number }>(
    `SELECT respondent_count
     FROM survey_aggregate_results
     WHERE round = 'P1' AND unit_id IS NULL AND (job_level IS NULL OR job_level = '')
       AND LOWER(dimension) IN ('keseluruhan', 'overall', 'total')
     ORDER BY id DESC LIMIT 1`
  );

  const metaRow = await queryOne<{
    total_respondents: number;
    missing_item_count: number | null;
  }>(
    `SELECT total_respondents, missing_item_count
     FROM survey_import_metadata
     WHERE round = 'P1'
     ORDER BY id DESC LIMIT 1`
  );

  const empFilledRow = await queryOne<{ cnt: number }>(
    `SELECT COUNT(*) as cnt
     FROM employees
     WHERE is_active = 1 AND employment_status = 'Aktif' AND survey_p1_filled = 1`
  );

  const empNoEmailRow = await queryOne<{ cnt: number }>(
    `SELECT COUNT(*) as cnt
     FROM employees
     WHERE is_active = 1 AND employment_status = 'Aktif' AND (email IS NULL OR TRIM(email) = '')`
  );

  const empInactiveRow = await queryOne<{ cnt: number }>(
    `SELECT COUNT(*) as cnt
     FROM employees
     WHERE is_active = 0 OR employment_status != 'Aktif'`
  );

  const aggregateOverallN =
    overallRow?.respondent_count ?? metaRow?.total_respondents ?? null;
  const employeesFilledN = Number(empFilledRow?.cnt ?? 0);
  const difference =
    aggregateOverallN !== null ? aggregateOverallN - employeesFilledN : null;

  const unmatchedReasons = [
    {
      reason:
        "Responden di berkas ekspor SIMAK tidak cocok dengan nama/email pegawai aktif di tabel employees (atau sudah nonaktif/pindah)",
      estimatedCount: difference !== null && difference > 0 ? difference : 0,
    },
    {
      reason: "Pegawai aktif tanpa alamat email di tabel employees (pencocokan hanya mengandalkan nama)",
      estimatedCount: Number(empNoEmailRow?.cnt ?? 0),
    },
    {
      reason: "Pegawai berstatus nonaktif di tabel employees (dilewati saat penandaan survey_p1_filled)",
      estimatedCount: Number(empInactiveRow?.cnt ?? 0),
    },
  ];

  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "AUDIT_VIEW",
    entityType: "RECONCILE_T3",
    summary: `Menjalankan diagnostik baca-saja rekonsiliasi T3 (agregat=${aggregateOverallN ?? "null"}, filled=${employeesFilledN})`,
  });

  return NextResponse.json({
    readOnly: true,
    aggregateOverallN,
    employeesFilledN,
    difference,
    missingItemCount: metaRow?.missing_item_count ?? null,
    unmatchedReasons,
  });
}
