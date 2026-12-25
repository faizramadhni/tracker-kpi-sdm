/**
 * Local Read-Only Preview for Q1-Q25 Backfill (survey_item_aggregates).
 * - Does NOT connect to or modify any database.
 * - Does NOT start the web server or alter survey/KPI results.
 * - Never prints employee identities, free text, or individual row scores.
 *
 * Usage:
 *   node scripts/preview-q1-q25-backfill.mjs --file "<path.xlsx>" [--min-cell-n 5] [--period "12 Sep - 9 Des 2026"]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import XLSX from "xlsx";

const ITEM_TO_ASPECT = {
  Q1: ["O", "Organisasi"],
  Q2: ["O", "Organisasi"],
  Q3: ["O", "Organisasi"],
  Q4: ["O", "Organisasi"],
  Q5: ["P", "Pekerjaan"],
  Q6: ["P", "Pekerjaan"],
  Q7: ["P", "Pekerjaan"],
  Q8: ["P", "Pekerjaan"],
  Q9: ["P", "Pekerjaan"],
  Q10: ["P", "Pekerjaan"],
  Q11: ["K", "Pengembangan Diri & Karir"],
  Q12: ["K", "Pengembangan Diri & Karir"],
  Q13: ["K", "Pengembangan Diri & Karir"],
  Q14: ["K", "Pengembangan Diri & Karir"],
  Q15: ["K", "Pengembangan Diri & Karir"],
  Q16: ["L", "Lingkungan Kerja"],
  Q17: ["L", "Lingkungan Kerja"],
  Q18: ["L", "Lingkungan Kerja"],
  Q19: ["L", "Lingkungan Kerja"],
  Q20: ["B", "Benefit & Kompensasi"],
  Q21: ["B", "Benefit & Kompensasi"],
  Q22: ["B", "Benefit & Kompensasi"],
  Q23: ["N", "Komitmen & Nilai Perusahaan"],
  Q24: ["N", "Komitmen & Nilai Perusahaan"],
  Q25: ["N", "Komitmen & Nilai Perusahaan"],
};

export function findAndValidateQ1ToQ25Headers(header) {
  const found = [];
  for (let qNum = 1; qNum <= 25; qNum++) {
    const qCode = `Q${qNum}`;
    const re = new RegExp(`^(?:\\[\\s*)?q\\s*0?${qNum}(?:\\s*\\])?(?:\\b|\\s|:|-|\\.)`, "i");
    const matches = [];
    header.forEach((cell, idx) => {
      if (re.test(String(cell || "").trim())) matches.push(idx);
    });
    if (matches.length === 0) {
      throw new Error(`Butir ${qCode} hilang dari header lembar Respon Pegawai.`);
    }
    if (matches.length > 1) {
      throw new Error(`Butir ${qCode} duplikat pada header (kolom: ${matches.join(", ")}).`);
    }
    found.push({ qCode, idx: matches[0], headerText: String(header[matches[0]] || "").trim() });
  }
  return found;
}

export function previewSimakQ1ToQ25Buffer(buf, options = {}) {
  const minCellN = Math.max(5, Number(options.minCellN ?? 5));
  const expectedPeriodSubstr = options.expectedPeriodSubstr
    ? String(options.expectedPeriodSubstr).trim().toLowerCase()
    : null;

  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  const wb = XLSX.read(buf, { type: "buffer" });

  // Locate Respon Pegawai sheet
  const prioritized = [
    ...wb.SheetNames.filter((n) => n.toLowerCase().includes("respon")),
    ...wb.SheetNames.filter((n) => !n.toLowerCase().includes("respon")),
  ];

  let targetRows = null;
  let targetSheet = null;
  let headerIdx = -1;

  for (const name of prioritized) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
    const rows = raw
      .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "").trim()) : []))
      .filter((r) => r.some((c) => c !== ""));
    const idx = rows.findIndex(
      (r) =>
        r.some((c) => c.toLowerCase().includes("unit kerja")) &&
        r.some((c) => c.toLowerCase().includes("csi index"))
    );
    if (idx !== -1) {
      targetRows = rows;
      targetSheet = name;
      headerIdx = idx;
      break;
    }
  }

  if (!targetRows || headerIdx === -1) {
    throw new Error("Lembar 'Respon Pegawai' dengan kolom 'Unit Kerja' dan 'CSI Index' tidak ditemukan.");
  }

  // Optional period metadata check on pre-header rows / sheet names
  const preHeaderText = [
    ...wb.SheetNames,
    ...targetRows.slice(0, headerIdx).flat(),
  ]
    .join(" ")
    .toLowerCase();
  if (expectedPeriodSubstr && !preHeaderText.includes(expectedPeriodSubstr)) {
    throw new Error(`Periode survei tidak cocok dengan kriteria '${options.expectedPeriodSubstr}'.`);
  }

  const header = targetRows[headerIdx];
  const qCols = findAndValidateQ1ToQ25Headers(header);
  const unitColIdx = header.findIndex((c) => c.toLowerCase().includes("unit kerja"));
  const csiColIdx = header.findIndex((c) => c.toLowerCase().includes("csi index"));
  const unitFilter = options.unitFilter ? String(options.unitFilter).trim().toLowerCase() : null;

  const dataRows = targetRows.slice(headerIdx + 1).filter((r) => {
    const u = String(r[unitColIdx] || "").trim();
    if (!u || u.toLowerCase().startsWith("total") || u.toLowerCase().startsWith("rata-rata")) return false;
    if (unitFilter && u.toLowerCase() !== unitFilter) return false;
    return true;
  });

  const itemStats = new Map();
  for (const qc of qCols) {
    itemStats.set(qc.qCode, {
      qCode: qc.qCode,
      aspect: ITEM_TO_ASPECT[qc.qCode][0],
      dimension: ITEM_TO_ASPECT[qc.qCode][1],
      validN: 0,
      missingN: 0,
      sumScore: 0,
      satisfiedCount: 0,
    });
  }

  let totalRespondents = 0;
  let csiSum = 0;
  let csiGe80Count = 0;
  let complete25Count = 0;
  let missingItemRespondents = 0;
  let totalValidAnswers = 0;
  let totalDashOrEmpty = 0;
  let completeGroupGe80 = 0;
  let missingGroupGe80 = 0;

  for (let rIdx = 0; rIdx < dataRows.length; rIdx++) {
    const row = dataRows[rIdx];
    const csiRaw = Number(String(row[csiColIdx] || "").replace(",", ".").replace("%", "").trim());
    if (!Number.isFinite(csiRaw)) continue;

    totalRespondents += 1;
    csiSum += csiRaw;
    if (csiRaw >= 80) csiGe80Count += 1;

    let rowValidCount = 0;
    for (const qc of qCols) {
      const rawCell = String(row[qc.idx] ?? "").trim();
      const st = itemStats.get(qc.qCode);
      if (rawCell === "" || rawCell === "-") {
        st.missingN += 1;
        totalDashOrEmpty += 1;
        continue;
      }
      const num = Number(rawCell.replace(",", "."));
      if (!Number.isInteger(num) || num < 1 || num > 5) {
        throw new Error(`Nilai tidak valid pada ${qc.qCode} baris data #${rIdx + 1}: harus bilangan bulat 1-5, kosong, atau '-'.`);
      }
      st.validN += 1;
      st.sumScore += num;
      if (num >= 4) st.satisfiedCount += 1;
      rowValidCount += 1;
      totalValidAnswers += 1;
    }

    if (rowValidCount === 25) {
      complete25Count += 1;
      if (csiRaw >= 80) completeGroupGe80 += 1;
    } else {
      missingItemRespondents += 1;
      if (csiRaw >= 80) missingGroupGe80 += 1;
    }
  }

  const items = qCols.map((qc) => {
    const st = itemStats.get(qc.qCode);
    const suppressed = st.validN < minCellN;
    const avgScore = !suppressed && st.validN > 0 ? Number((st.sumScore / st.validN).toFixed(2)) : null;
    const satisfiedPct = !suppressed && st.validN > 0 ? Number(((st.satisfiedCount / st.validN) * 100).toFixed(1)) : null;
    return {
      qCode: st.qCode,
      aspect: st.aspect,
      dimension: st.dimension,
      validN: st.validN,
      missingN: st.missingN,
      totalRespondents,
      sumScore: suppressed ? null : st.sumScore,
      avgScore,
      satisfiedCount: suppressed ? null : st.satisfiedCount,
      satisfiedPct,
      suppressed,
    };
  });

  return {
    sha256,
    sheetName: targetSheet,
    minCellN,
    totalRespondents,
    csiSum: Number(csiSum.toFixed(2)),
    csiAvg: totalRespondents > 0 ? Number((csiSum / totalRespondents).toFixed(1)) : null,
    csiGe80Count,
    csiGe80Pct: totalRespondents > 0 ? Number(((csiGe80Count / totalRespondents) * 100).toFixed(1)) : null,
    complete25Count,
    missingItemRespondents,
    completeGroupGe80,
    missingGroupGe80,
    totalValidAnswers,
    totalDashOrEmpty,
    items,
  };
}

export const P1_2026_12_10_CONTROL = {
  sha256: "ac79b95a86ac67dc59c3d460bb870421c68f92b1568625d67da0ab220c5ec3b2",
  totalRespondents: 445,
  csiSum: 34472,
  csiAvg: 77.5,
  csiGe80Count: 241,
  csiGe80Pct: 54.2,
  complete25Count: 320,
  missingItemRespondents: 125,
  totalValidAnswers: 8000,
  totalDashOrEmpty: 3125,
};

export function assertControlP1Summary(preview) {
  const c = P1_2026_12_10_CONTROL;
  const checks = [
    ["sha256", preview.sha256, c.sha256],
    ["totalRespondents", preview.totalRespondents, c.totalRespondents],
    ["csiSum", preview.csiSum, c.csiSum],
    ["csiAvg", preview.csiAvg, c.csiAvg],
    ["csiGe80Count", preview.csiGe80Count, c.csiGe80Count],
    ["csiGe80Pct", preview.csiGe80Pct, c.csiGe80Pct],
    ["complete25Count", preview.complete25Count, c.complete25Count],
    ["missingItemRespondents", preview.missingItemRespondents, c.missingItemRespondents],
    ["totalValidAnswers", preview.totalValidAnswers, c.totalValidAnswers],
    ["totalDashOrEmpty", preview.totalDashOrEmpty, c.totalDashOrEmpty],
  ];
  for (const [k, actual, expected] of checks) {
    if (actual !== expected) {
      throw new Error(`Kontrol P1 ${k} tidak cocok: aktual=${actual}, acuan=${expected}`);
    }
  }
}

export async function applyQ1ToQ25BackfillTransaction(pool, opts) {
  const periodKey = String(opts?.periodKey || "").trim();
  const round = opts?.round === "P2" ? "P2" : "P1";
  const preview = opts?.preview;
  const simulateFailAfterCount = Number(opts?.simulateFailAfterCount || 0);

  if (!periodKey) {
    throw new Error("periodKey wajib disediakan secara eksplisit sebelum apply.");
  }
  if (!preview || !Array.isArray(preview.items) || preview.items.length !== 25) {
    throw new Error("Preview harus memuat tepat 25 butir Q1–Q25.");
  }

  const seenQ = new Set();
  for (const it of preview.items) {
    if (!/^Q([1-9]|1\d|2[0-5])$/.test(it.qCode) || seenQ.has(it.qCode)) {
      throw new Error(`Butir Q tidak valid atau duplikat pada preview: ${it.qCode}`);
    }
    seenQ.add(it.qCode);
  }

  const lockName = `backfill_q1_q25_${periodKey}_${round}_YAYASAN`.slice(0, 64);
  const conn = await pool.getConnection();
  try {
    const [lockRows] = await conn.query("SELECT GET_LOCK(?, 15) as acquired", [lockName]);
    if (Number(lockRows?.[0]?.acquired || 0) !== 1) {
      throw new Error(`Gagal memperoleh advisory lock ${lockName}.`);
    }

    await conn.beginTransaction();
    try {
      const [existingRows] = await conn.query(
        `SELECT q_code, dimension, valid_n, total_respondents, avg_score, satisfied_pct
         FROM survey_item_aggregates
         WHERE period_key = ? AND round = ? AND unit_id IS NULL
         ORDER BY q_code ASC
         FOR UPDATE`,
        [periodKey, round]
      );

      if (existingRows.length === 0) {
        let inserted = 0;
        for (const it of preview.items) {
          await conn.execute(
            `INSERT INTO survey_item_aggregates
             (period_key, round, unit_id, q_code, dimension, valid_n, total_respondents, avg_score, satisfied_pct)
             VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
            [
              periodKey,
              round,
              it.qCode,
              it.dimension,
              it.validN,
              it.totalRespondents,
              it.avgScore,
              it.satisfiedPct,
            ]
          );
          inserted++;
          if (simulateFailAfterCount > 0 && inserted >= simulateFailAfterCount) {
            throw new Error(`SIMULATED_MID_TX_FAILURE after ${inserted} inserts`);
          }
        }
        await conn.commit();
        return {
          mode: "apply",
          action: "INSERTED_25",
          periodKey,
          round,
          inserted,
          existingCount: 0,
        };
      }

      if (existingRows.length !== 25) {
        await conn.rollback();
        throw new Error(
          `Data parsial/duplikat terdeteksi untuk (${periodKey}, ${round}, unit_id IS NULL): ${existingRows.length} baris (diharapkan 0 atau 25). Dibatalkan tanpa mengubah data.`
        );
      }

      const byCode = new Map(preview.items.map((it) => [it.qCode, it]));
      const diffs = [];
      const seenExisting = new Set();
      for (const row of existingRows) {
        const q = String(row.q_code);
        if (seenExisting.has(q)) {
          diffs.push(`${q}: duplikat di database`);
          continue;
        }
        seenExisting.add(q);
        const expected = byCode.get(q);
        if (!expected) {
          diffs.push(`${q}: tidak ada pada preview`);
          continue;
        }
        const eqDim = String(row.dimension) === String(expected.dimension);
        const eqValidN = Number(row.valid_n) === Number(expected.validN);
        const eqTotal = Number(row.total_respondents) === Number(expected.totalRespondents);
        const eqAvg =
          (row.avg_score === null ? null : Number(Number(row.avg_score).toFixed(2))) ===
          (expected.avgScore === null ? null : Number(Number(expected.avgScore).toFixed(2)));
        const eqSat =
          (row.satisfied_pct === null ? null : Number(Number(row.satisfied_pct).toFixed(1))) ===
          (expected.satisfiedPct === null ? null : Number(Number(expected.satisfiedPct).toFixed(1)));
        if (!eqDim || !eqValidN || !eqTotal || !eqAvg || !eqSat) {
          diffs.push(
            `${q}: DB=(${row.dimension}, validN=${row.valid_n}, total=${row.total_respondents}, avg=${row.avg_score}, sat=${row.satisfied_pct}) vs Preview=(${expected.dimension}, validN=${expected.validN}, total=${expected.totalRespondents}, avg=${expected.avgScore}, sat=${expected.satisfiedPct})`
          );
        }
      }

      if (diffs.length > 0) {
        await conn.rollback();
        throw new Error(
          `Agregat berbeda terdeteksi untuk (${periodKey}, ${round}, unit_id IS NULL); dibatalkan tanpa menimpa:\n${diffs.join("\n")}`
        );
      }

      await conn.commit();
      return {
        mode: "apply",
        action: "NOOP_IDENTICAL",
        periodKey,
        round,
        inserted: 0,
        existingCount: 25,
      };
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        // already rolled back
      }
      throw err;
    }
  } finally {
    try {
      await conn.query("SELECT RELEASE_LOCK(?)", [lockName]);
    } catch {
      // ignore lock release error
    }
    conn.release();
  }
}

function parseCliArgs(argv) {
  const args = { mode: "preview", round: "P1", confirmApply: false, verifyControlP1: false };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--file") args.file = argv[++i];
    else if (argv[i] === "--min-cell-n") args.minCellN = Number(argv[++i]);
    else if (argv[i] === "--period") args.expectedPeriodSubstr = argv[++i];
    else if (argv[i] === "--period-key") args.periodKey = argv[++i];
    else if (argv[i] === "--round") args.round = argv[++i] === "P2" ? "P2" : "P1";
    else if (argv[i] === "--unit") args.unitFilter = argv[++i];
    else if (argv[i] === "--mode") args.mode = argv[++i];
    else if (argv[i] === "--confirm-apply") args.confirmApply = true;
    else if (argv[i] === "--verify-control-p1") args.verifyControlP1 = true;
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(decodeURIComponent(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1"));
if (isMain) {
  const opts = parseCliArgs(process.argv);
  if (!opts.file) {
    console.error("Usage: node scripts/preview-q1-q25-backfill.mjs --file <path.xlsx> [--mode preview|apply --period-key YYYY-YYYY --confirm-apply]");
    process.exit(1);
  }
  const buf = fs.readFileSync(opts.file);
  const res = previewSimakQ1ToQ25Buffer(buf, opts);
  if (opts.verifyControlP1) {
    assertControlP1Summary(res);
  }
  if (opts.mode === "apply") {
    if (!opts.confirmApply) {
      console.error("Mode apply membutuhkan flag eksplisit --confirm-apply.");
      process.exit(2);
    }
    if (!opts.periodKey) {
      console.error("Mode apply membutuhkan --period-key (mis. 2026-2027) atau resolusi eksplisit.");
      process.exit(2);
    }
    const mysql = (await import("mysql2/promise")).default;
    const pool = process.env.DATABASE_URL
      ? mysql.createPool(process.env.DATABASE_URL)
      : mysql.createPool({
          host: process.env.MYSQL_HOST || "127.0.0.1",
          port: Number(process.env.MYSQL_PORT || "3306"),
          user: process.env.MYSQL_USER,
          password: process.env.MYSQL_PASSWORD,
          database: process.env.MYSQL_DATABASE,
        });
    try {
      const applyRes = await applyQ1ToQ25BackfillTransaction(pool, {
        preview: res,
        periodKey: opts.periodKey,
        round: opts.round,
      });
      console.log(JSON.stringify({ previewSummary: { sha256: res.sha256, totalRespondents: res.totalRespondents, complete25Count: res.complete25Count }, applyResult: applyRes }, null, 2));
    } finally {
      await pool.end();
    }
  } else {
    console.log(JSON.stringify({ mode: "preview", ...res }, null, 2));
  }
}
