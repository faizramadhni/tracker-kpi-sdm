import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import * as XLSX from "xlsx";
import { requireApiUser } from "@/lib/auth";
import { queryOne, withTransaction, logAudit } from "@/lib/db";
import {
  SURVEY_ASPECT_COLS,
  computeItemAggregatesFromRespondents,
  computeSurveyAggregatesFromRespondents,
  findSimakQItemColumnIndices,
  parseSimakQItemRow,
  resolveSurveyPeriodKey,
  type RespondentSurveyRow,
} from "@/lib/kpi-calculation";

interface SimakRow extends RespondentSurveyRow {
  csiPct: number;
  enpsCat: string;
}

const ASPECT_COLS = SURVEY_ASPECT_COLS;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell.trim());
        cell = "";
      } else if (ch === "\r" && next === "\n") {
        row.push(cell.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cell = "";
        i++;
      } else if (ch === "\n") {
        row.push(cell.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c !== "")) rows.push(row);
  }
  return rows;
}

function findHeaderRowIndex(rows: string[][]): number {
  return rows.findIndex(
    (r) =>
      r.some((c) => c.toLowerCase().includes("unit kerja")) &&
      r.some((c) => c.toLowerCase().includes("csi index"))
  );
}

function parseExcelBuffer(buffer: Buffer): string[][] {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const prioritizedSheets = [
    ...workbook.SheetNames.filter((n) => n.toLowerCase().includes("respon")),
    ...workbook.SheetNames.filter((n) => !n.toLowerCase().includes("respon")),
  ];

  for (const sheetName of prioritizedSheets) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
    });
    const rows = rawRows
      .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "").trim()) : []))
      .filter((r) => r.some((c) => c !== ""));
    if (findHeaderRowIndex(rows) !== -1) {
      return rows;
    }
  }
  return [];
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    const contentType = req.headers.get("content-type") || "";
    let round: "P1" | "P2" = "P1";
    let explicitPeriodKey: string | null = null;
    let parsed: string[][] = [];
    let sourceLabel = "CSV";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      round = formData.get("round") === "P2" ? "P2" : "P1";
      const pk = formData.get("periodKey");
      if (typeof pk === "string" && pk.trim()) explicitPeriodKey = pk.trim();

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Berkas Excel/CSV wajib diunggah." },
          { status: 400 }
        );
      }

      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls")) {
        const buffer = Buffer.from(await file.arrayBuffer());
        parsed = parseExcelBuffer(buffer);
        sourceLabel = "Excel";
      } else {
        const csvText = (await file.text()).replace(/^\uFEFF/, "");
        if (!csvText.trim()) {
          return NextResponse.json(
            { error: "Berkas CSV tidak boleh kosong." },
            { status: 400 }
          );
        }
        parsed = parseCsv(csvText);
      }
    } else {
      const body = await req.json();
      const csvText = String(body.csvText || "").replace(/^\uFEFF/, "");
      round = body.round === "P2" ? "P2" : "P1";

      if (!csvText) {
        return NextResponse.json(
          { error: "Berkas CSV tidak boleh kosong." },
          { status: 400 }
        );
      }
      parsed = parseCsv(csvText);
    }

    const headerIdx = findHeaderRowIndex(parsed);

    if (headerIdx === -1) {
      return NextResponse.json(
        {
          error:
            "Format header ekspor SIMAK tidak ditemukan (harus memuat kolom 'Unit Kerja' dan 'CSI Index (%)').",
        },
        { status: 400 }
      );
    }

    const header = parsed[headerIdx];
    const colNama = header.findIndex((c) =>
      c.toLowerCase().includes("nama")
    );
    const colEmail = header.findIndex((c) =>
      c.toLowerCase().includes("email")
    );
    const colUnit = header.findIndex((c) =>
      c.toLowerCase().includes("unit kerja")
    );
    const colCsi = header.findIndex((c) =>
      c.toLowerCase().includes("csi index")
    );
    const colEnpsCat = header.findIndex((c) =>
      c.toLowerCase().includes("kategori enps")
    );

    const aspectIndices: Array<{ idx: number; dimension: string }> = [];
    for (const ac of ASPECT_COLS) {
      const idx = header.findIndex((c) =>
        c.toLowerCase().includes(ac.headerMatch.toLowerCase())
      );
      if (idx !== -1) aspectIndices.push({ idx, dimension: ac.dimension });
    }

    const qItemIndices = findSimakQItemColumnIndices(header);

    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
    const respondentEmails = new Set<string>();
    const respondentNames = new Set<string>();

    // Ekstrak baris responden TANPA menyimpan Nama Pegawai & Email ke hasil survei
    const respondents: SimakRow[] = [];
    for (let i = headerIdx + 1; i < parsed.length; i++) {
      const cols = parsed[i];
      const firstCell = (cols[0] || "").trim();
      // Berhenti saat mencapai bagian ringkasan "Metrik,Nilai"
      if (firstCell.toLowerCase() === "metrik") break;
      if (!/^\d+$/.test(firstCell)) continue;

      if (colEmail !== -1 && cols[colEmail]) {
        const em = norm(cols[colEmail]);
        if (em && em !== "-") respondentEmails.add(em);
      }
      if (colNama !== -1 && cols[colNama]) {
        const nm = norm(cols[colNama]);
        if (nm && nm !== "-") respondentNames.add(nm);
      }

      const unit = (cols[colUnit] || "Unit Lain / Belum Terdata").trim();
      const csiPct = parseFloat(cols[colCsi] || "0");
      if (isNaN(csiPct)) continue;

      const enpsCat = colEnpsCat !== -1 ? (cols[colEnpsCat] || "").trim() : "";
      const aspects: Record<string, number> = {};
      for (const ai of aspectIndices) {
        const val = parseFloat(cols[ai.idx] || "0");
        if (!isNaN(val) && val > 0) aspects[ai.dimension] = val;
      }

      const { qItemMap, completeScores } = parseSimakQItemRow(cols, qItemIndices);

      respondents.push({
        unit,
        csiPct,
        enpsCat,
        aspects,
        ...(qItemIndices.length > 0 ? { qItemMap } : {}),
        ...(qItemIndices.length === 25 && completeScores.length === 25
          ? { qScores: completeScores }
          : {}),
      });
    }

    if (respondents.length === 0) {
      return NextResponse.json(
        { error: "Tidak ada baris responden yang valid pada CSV." },
        { status: 400 }
      );
    }

    const thresholdRow = await queryOne<{ value: string }>(
      "SELECT value FROM system_settings WHERE `key` = 'kpi_csi_threshold'"
    );
    const csiThreshold =
      thresholdRow?.value && !Number.isNaN(Number(thresholdRow.value))
        ? Number(thresholdRow.value)
        : null;
    if (csiThreshold === null) {
      return NextResponse.json(
        { error: "Parameter kpi_csi_threshold di Pengaturan belum ditetapkan." },
        { status: 400 }
      );
    }

    const byUnit = new Map<string, SimakRow[]>();
    for (const r of respondents) {
      const arr = byUnit.get(r.unit) || [];
      arr.push(r);
      byUnit.set(r.unit, arr);
    }

    const totalN = respondents.length;
    const promoCount = respondents.filter((r) =>
      r.enpsCat.toLowerCase().includes("promoter")
    ).length;
    const pasifCount = respondents.filter((r) =>
      r.enpsCat.toLowerCase().includes("pasif")
    ).length;
    const detCount = respondents.filter((r) =>
      r.enpsCat.toLowerCase().includes("detractor")
    ).length;

    const promoPct = Number(((promoCount / totalN) * 100).toFixed(1));
    const pasifPct = Number(((pasifCount / totalN) * 100).toFixed(1));
    const detPct = Number(((detCount / totalN) * 100).toFixed(1));

    await withTransaction(async (conn) => {
      const unitIdMap = new Map<string, number>();
      for (const [unitName, rows] of byUnit.entries()) {
        const [uRows] = await conn.query<RowDataPacket[]>(
          "SELECT id, active_employees FROM units WHERE LOWER(name) = LOWER(?)",
          [unitName]
        );
        let u = uRows[0] as { id: number; active_employees: number } | undefined;
        if (!u) {
          const [res] = await conn.execute<ResultSetHeader>(
            "INSERT INTO units (name, active_employees) VALUES (?, ?)",
            [unitName, rows.length]
          );
          u = { id: Number(res.insertId), active_employees: rows.length };
        }
        unitIdMap.set(unitName, u.id);
        const invited = Math.max(u.active_employees, rows.length);
        await conn.execute(
          "INSERT INTO survey_monitoring_snapshots (unit_id, invited_count, responded_count, recorded_by) VALUES (?, ?, ?, ?)",
          [u.id, invited, rows.length, user.name]
        );
      }

      // Bersihkan hasil putaran yang sama agar tidak dobel saat re-impor
      await conn.execute(
        "DELETE FROM survey_aggregate_results WHERE round = ?",
        [round]
      );
      await conn.execute(
        "DELETE FROM survey_import_metadata WHERE round = ?",
        [round]
      );

      // 0. Simpan metadata impor & baris Keseluruhan via fungsi perhitungan bersama
      const computedAgg = computeSurveyAggregatesFromRespondents(respondents, {
        csiThreshold,
      });
      const completeCount = respondents.filter(
        (r) => Object.keys(r.aspects).length >= ASPECT_COLS.length
      ).length;
      const missingItemCount = totalN - completeCount;
      const satisfiedOfficialCount = computedAgg.satisfiedCount;
      const exactThresholdCount = respondents.filter(
        (r) => Math.abs(r.csiPct - csiThreshold) < 0.05
      ).length;
      const overallAvgCsi = computedAgg.avgCsiPct;
      const overallSatPct = computedAgg.satisfiedPct;
      const histogram = [
        { label: "<60", min: 0, max: 59.99, count: respondents.filter((r) => r.csiPct < 60).length, isThresholdBin: false },
        { label: "60-69", min: 60, max: 69.99, count: respondents.filter((r) => r.csiPct >= 60 && r.csiPct < 70).length, isThresholdBin: false },
        { label: "70-79", min: 70, max: 79.99, count: respondents.filter((r) => r.csiPct >= 70 && r.csiPct < 80).length, isThresholdBin: false },
        { label: "80-89", min: 80, max: 89.99, count: respondents.filter((r) => r.csiPct >= 80 && r.csiPct < 90).length, isThresholdBin: true },
        { label: "90-100", min: 90, max: 100, count: respondents.filter((r) => r.csiPct >= 90).length, isThresholdBin: false },
      ];

      const [settingRows] = await conn.query<RowDataPacket[]>(
        "SELECT `key`, value FROM system_settings WHERE `key` IN ('survey_period_key', 'survey_cycle', 'survey_close_date', 'survey_p2_date')"
      );
      const settingMap = new Map<string, string>();
      for (const sr of settingRows) {
        if (sr.value) settingMap.set(String(sr.key), String(sr.value));
      }
      const periodKey = resolveSurveyPeriodKey({
        explicitPeriodKey: explicitPeriodKey || settingMap.get("survey_period_key") || settingMap.get("survey_cycle") || null,
        closeDate: round === "P2" ? settingMap.get("survey_p2_date") || settingMap.get("survey_close_date") : settingMap.get("survey_close_date"),
        snapshotDate: new Date().toISOString().slice(0, 10),
      });

      await conn.execute(
        `INSERT INTO survey_import_metadata
         (round, period_key, snapshot_date, source_label, total_respondents, complete_25_count,
          satisfied_official_count, missing_item_count, duplicate_count,
          exact_threshold_count, csi_histogram_json, is_simulation)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        [
          round,
          periodKey,
          new Date().toISOString().slice(0, 10),
          sourceLabel,
          totalN,
          completeCount,
          satisfiedOfficialCount,
          missingItemCount,
          0,
          exactThresholdCount,
          JSON.stringify(histogram),
        ]
      );

      await conn.execute(
        "DELETE FROM survey_item_aggregates WHERE round = ? AND period_key = ? AND unit_id IS NULL",
        [round, periodKey]
      );

      const overallItems = computeItemAggregatesFromRespondents(respondents);
      for (const it of overallItems) {
        await conn.execute(
          `INSERT INTO survey_item_aggregates
           (period_key, round, unit_id, q_code, dimension, valid_n, total_respondents, avg_score, satisfied_pct)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
          [periodKey, round, it.qCode, it.dimension, it.validN, it.totalRespondents, it.avgScore, it.satisfiedPct]
        );
      }

      await conn.execute(
        `INSERT INTO survey_aggregate_results
         (round, unit_id, job_level, dimension, respondent_count, avg_csi, satisfied_pct,
          enps_promoter_pct, enps_passive_pct, enps_detractor_pct)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          round,
          null,
          null,
          "Keseluruhan",
          totalN,
          overallAvgCsi,
          overallSatPct,
          promoPct,
          pasifPct,
          detPct,
        ]
      );

      // 1. Agregat keseluruhan Yayasan per 6 Dimensi (dari fungsi perhitungan bersama)
      for (const aStat of computedAgg.aspectStats) {
        await conn.execute(
          `INSERT INTO survey_aggregate_results
           (round, unit_id, job_level, dimension, respondent_count, avg_csi, satisfied_pct,
            enps_promoter_pct, enps_passive_pct, enps_detractor_pct)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            round,
            null,
            null,
            aStat.dimension,
            aStat.respondentCount,
            aStat.avgCsiPct,
            aStat.satisfiedPct,
            promoPct,
            pasifPct,
            detPct,
          ]
        );
      }

      // Simpan indikator kualitas jawaban (hanya ringkasan agregat, tanpa skor individu)
      await conn.execute(
        `INSERT INTO system_settings (\`key\`, value, description)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = NOW()`,
        [
          `simak_${round.toLowerCase()}_quality_json`,
          JSON.stringify(computedAgg.quality),
          `Ringkasan sensitivitas jawaban seragam Survei ${round}`,
        ]
      );

      // 2. Agregat per Unit Kerja (CSI keseluruhan unit, otomatis terkena filter n < threshold di /hasil)
      for (const [unitName, rows] of byUnit.entries()) {
        const uid = unitIdMap.get(unitName)!;
        const avgUnitCsi = Number(
          (rows.reduce((a, b) => a + b.csiPct, 0) / rows.length).toFixed(1)
        );
        const satUnitPct = Number(
          (
            (rows.filter((r) => r.csiPct >= csiThreshold).length / rows.length) *
            100
          ).toFixed(1)
        );

        await conn.execute(
          `INSERT INTO survey_aggregate_results
           (round, unit_id, job_level, dimension, respondent_count, avg_csi, satisfied_pct,
            enps_promoter_pct, enps_passive_pct, enps_detractor_pct)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            round,
            uid,
            null,
            "Ringkasan CSI Unit",
            rows.length,
            avgUnitCsi,
            satUnitPct,
            null,
            null,
            null,
          ]
        );
      }
      // 3. Tandai status partisipasi (tanpa menyimpan skor) pada kerangka sampel internal SDM
      const filledCol = round === "P2" ? "survey_p2_filled" : "survey_p1_filled";
      await conn.execute(`UPDATE employees SET ${filledCol} = 0`);

      if (respondentEmails.size > 0 || respondentNames.size > 0) {
        const [empRows] = await conn.query<RowDataPacket[]>(
          "SELECT id, nama, email FROM employees WHERE is_active = 1 AND employment_status = 'Aktif'"
        );
        const matchedIds: number[] = [];
        for (const emp of empRows) {
          const empEmail = emp.email ? norm(String(emp.email)) : "";
          const empName = emp.nama ? norm(String(emp.nama)) : "";
          if (
            (empEmail && respondentEmails.has(empEmail)) ||
            (empName && respondentNames.has(empName))
          ) {
            matchedIds.push(Number(emp.id));
          }
        }
        if (matchedIds.length > 0) {
          const placeholders = matchedIds.map(() => "?").join(", ");
          await conn.execute(
            `UPDATE employees SET ${filledCol} = 1 WHERE id IN (${placeholders})`,
            matchedIds
          );
        }
      }
    });

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "SIMAK_IMPORT",
      entityId: round,
      summary: `Mengimpor ${sourceLabel} ekspor SIMAK (${round}): ${totalN} responden dari ${byUnit.size} unit kerja (tanpa menyimpan nama/email responden)`,
    });

    return NextResponse.json({
      ok: true,
      totalRespondents: totalN,
      totalUnits: byUnit.size,
      avgCsiOverall: Number(
        (
          respondents.reduce((a, b) => a + b.csiPct, 0) / respondents.length
        ).toFixed(1)
      ),
    });
  } catch (err) {
    console.error("SIMAK import error:", err);
    return NextResponse.json(
      { error: "Gagal memproses berkas CSV ekspor SIMAK." },
      { status: 500 }
    );
  }
}
