import type { Pool, RowDataPacket } from "mysql2/promise";
import fgdSeedData from "@/data/fgd_seed_data.json";

const DIMENSION_LABEL_MAP: Record<string, string> = {
  ORGANISASI: "Organisasi",
  PEKERJAAN: "Pekerjaan",
  PENGEMBANGAN: "Pengembangan Diri & Karir",
  LINGKUNGAN: "Lingkungan Kerja",
  BENEFIT: "Benefit & Kompensasi",
  KOMITMEN: "Komitmen & Nilai Perusahaan",
};

const GROUP_META_BY_CODE: Record<
  string,
  { name: string; legacyName: string; desc: string; mappedLevels: string; target: number; order: number }
> = {
  LVL_AB: {
    name: "Level A & B (Tidak FGD)",
    legacyName: "Level A & B",
    desc: "Pengurus Yayasan (Level A, B) — Wawancara individual terpisah",
    mappedLevels: "A, B",
    target: 5,
    order: 1,
  },
  LVL_C: {
    name: "Level C",
    legacyName: "Level C",
    desc: "Kepala Bidang / Divisi (Level C) — Sesi FGD-7",
    mappedLevels: "C, Kepala Bidang SDM, Kepala Bagian Recruitment dan Pengembangan, Kepala Bagian Legal Personalia",
    target: 10,
    order: 2,
  },
  LVL_D: {
    name: "Level D",
    legacyName: "Level D",
    desc: "Kepala Unit (Level D) — Sesi FGD-6",
    mappedLevels: "D",
    target: 10,
    order: 3,
  },
  LVL_E: {
    name: "Level E",
    legacyName: "Level E",
    desc: "Wakil Kepala Unit (Level E) — Sesi FGD-1",
    mappedLevels: "E",
    target: 10,
    order: 4,
  },
  LVL_F: {
    name: "Level F",
    legacyName: "Level F",
    desc: "Bendahara & Wali Kelas (Level F) — Sesi FGD-3",
    mappedLevels: "F",
    target: 10,
    order: 5,
  },
  LVL_G: {
    name: "Level G",
    legacyName: "Level G",
    desc: "Guru Biasa / Pendidik (Level G) — Sesi FGD-4 & FGD-5",
    mappedLevels: "G, Staff Bidang SDM",
    target: 10,
    order: 6,
  },
  LVL_H: {
    name: "Level H",
    legacyName: "Level H",
    desc: "Operator: OB, Pegawai Dapur, Satpam (Level H) — Sesi FGD-2",
    mappedLevels: "H",
    target: 10,
    order: 7,
  },
};

/**
 * Mengimpor atau memperbarui data seed FGD secara idempoten (UPSERT_BY_CODE).
 * Tidak memuat skor survei per individu dan tidak menyentuh tabel employees.
 */
export async function upsertFgdSeed(pool: Pool): Promise<{
  protocolsUpserted: number;
  groupsUpserted: number;
  plansUpserted: number;
  questionsUpserted: number;
}> {
  const protocolEntries: Array<[string, unknown]> = [
    ["meta", fgdSeedData.meta],
    ["dimensions", fgdSeedData.dimensions],
    ["participant_selection", fgdSeedData.participant_selection],
    ["session_phases", fgdSeedData.session_phases],
    ["roles", fgdSeedData.roles],
    ["tata_tertib", fgdSeedData.tata_tertib],
    ["prep_checklist", fgdSeedData.prep_checklist],
    ["opening_script_template", fgdSeedData.opening_script_template],
    ["forbidden_patterns", fgdSeedData.forbidden_patterns],
    ["analysis_rules", fgdSeedData.analysis_rules],
  ];

  for (const [key, value] of protocolEntries) {
    await pool.execute(
      `INSERT INTO fgd_protocol_configs (config_key, config_json, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE config_json = VALUES(config_json), updated_at = CURRENT_TIMESTAMP`,
      [key, JSON.stringify(value)]
    );
  }

  let groupsUpserted = 0;
  for (const g of fgdSeedData.job_groups) {
    const meta = GROUP_META_BY_CODE[g.code];
    const sessionsList =
      "sessions" in g && Array.isArray(g.sessions)
        ? g.sessions.join(",")
        : "session" in g && typeof g.session === "string"
        ? g.session
        : null;
    const altPolicy = "alternative" in g && typeof g.alternative === "string" ? g.alternative : null;
    const reason = "reason" in g && typeof g.reason === "string" ? g.reason : null;
    const mergeWith = "merge_with" in g && typeof g.merge_with === "string" ? g.merge_with : null;
    const subgroupRuleJson =
      "subgroup_rule" in g && g.subgroup_rule ? JSON.stringify(g.subgroup_rule) : null;

    const [existingByCode] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM fgd_job_groups WHERE code = ?",
      [g.code]
    );

    if (existingByCode.length > 0) {
      await pool.execute(
        `UPDATE fgd_job_groups
         SET name = COALESCE(?, name),
             level_mapping_desc = COALESCE(?, level_mapping_desc),
             mapped_job_levels = COALESCE(?, mapped_job_levels),
             target_participants = COALESCE(?, target_participants),
             sort_order = COALESCE(?, sort_order),
             fgd_policy = ?, alternative_policy = ?, policy_reason = ?,
             merge_with = ?, session_codes = ?, subgroup_rule_json = ?
         WHERE id = ?`,
        [
          meta?.name ?? null,
          meta?.desc ?? null,
          meta?.mappedLevels ?? null,
          meta?.target ?? null,
          meta?.order ?? null,
          g.fgd_policy,
          altPolicy,
          reason,
          mergeWith,
          sessionsList,
          subgroupRuleJson,
          existingByCode[0].id,
        ]
      );
    } else if (meta) {
      const legacyLookupNames =
        g.code === "LVL_H"
          ? [meta.legacyName, meta.name, "Level I"]
          : [meta.legacyName, meta.name];
      const placeholders = legacyLookupNames.map(() => "?").join(", ");
      const [existingLegacy] = await pool.query<RowDataPacket[]>(
        `SELECT id FROM fgd_job_groups WHERE name IN (${placeholders}) ${
          g.code === "LVL_H" ? "OR code = 'LVL_I'" : ""
        }`,
        legacyLookupNames
      );
      if (existingLegacy.length > 0) {
        await pool.execute(
          `UPDATE fgd_job_groups
           SET code = ?, name = ?, level_mapping_desc = ?, mapped_job_levels = ?,
               target_participants = ?, sort_order = ?,
               fgd_policy = ?, alternative_policy = ?, policy_reason = ?,
               merge_with = ?, session_codes = ?, subgroup_rule_json = ?
           WHERE id = ?`,
          [
            g.code,
            meta.name,
            meta.desc,
            meta.mappedLevels,
            meta.target,
            meta.order,
            g.fgd_policy,
            altPolicy,
            reason,
            mergeWith,
            sessionsList,
            subgroupRuleJson,
            existingLegacy[0].id,
          ]
        );
      } else {
        await pool.execute(
          `INSERT INTO fgd_job_groups
           (code, name, level_mapping_desc, mapped_job_levels, target_participants, sort_order,
            fgd_policy, alternative_policy, policy_reason, merge_with, session_codes, subgroup_rule_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            g.code,
            meta.name,
            meta.desc,
            meta.mappedLevels,
            meta.target,
            meta.order,
            g.fgd_policy,
            altPolicy,
            reason,
            mergeWith,
            sessionsList,
            subgroupRuleJson,
          ]
        );
      }
    }
    groupsUpserted++;
  }

  let plansUpserted = 0;
  for (let idx = 0; idx < fgdSeedData.session_plan.length; idx++) {
    const p = fgdSeedData.session_plan[idx];
    const subgroup = "subgroup" in p && typeof p.subgroup === "string" ? p.subgroup : null;
    await pool.execute(
      `INSERT INTO fgd_session_plans
       (code, label, job_group_codes, subgroup, priority, focus_dimensions, modules, duration_minutes, target_main, target_reserve, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         label = VALUES(label),
         job_group_codes = VALUES(job_group_codes),
         subgroup = VALUES(subgroup),
         priority = VALUES(priority),
         focus_dimensions = VALUES(focus_dimensions),
         modules = VALUES(modules),
         duration_minutes = VALUES(duration_minutes),
         target_main = VALUES(target_main),
         target_reserve = VALUES(target_reserve),
         sort_order = VALUES(sort_order)`,
      [
        p.code,
        p.label,
        p.job_groups.join(","),
        subgroup,
        p.priority,
        p.focus.join(","),
        p.modules.join(","),
        p.duration_min,
        fgdSeedData.participant_selection.main,
        fgdSeedData.participant_selection.reserve,
        idx + 1,
      ]
    );
    plansUpserted++;
  }

  let questionsUpserted = 0;
  for (const q of fgdSeedData.questions) {
    const dimLabel = DIMENSION_LABEL_MAP[q.dimension] || q.dimension;
    const appliesJson = JSON.stringify(q.applies_to_sessions);
    const coreForJson = JSON.stringify(q.core_for_sessions);
    const linkedItems = q.linked_survey_items.join(",");
    const decisionQ = q.decision_question.join(",");

    await pool.execute(
      `INSERT INTO fgd_questions
       (code, dimension, module_code, target_group_id, core_question, probing_notes, purpose,
        applies_to_sessions, core_for_sessions, linked_survey_items, decision_question, phase,
        evidence_note_sdm_only, sort_order)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
       ON DUPLICATE KEY UPDATE
         dimension = VALUES(dimension),
         module_code = VALUES(module_code),
         core_question = VALUES(core_question),
         probing_notes = VALUES(probing_notes),
         purpose = VALUES(purpose),
         applies_to_sessions = VALUES(applies_to_sessions),
         core_for_sessions = VALUES(core_for_sessions),
         linked_survey_items = VALUES(linked_survey_items),
         decision_question = VALUES(decision_question),
         phase = VALUES(phase),
         sort_order = VALUES(sort_order)`,
      [
        q.code,
        dimLabel,
        q.module,
        q.core_question,
        q.probing_notes,
        q.purpose,
        appliesJson,
        coreForJson,
        linkedItems,
        decisionQ,
        q.phase,
        q.sort_order,
      ]
    );
    questionsUpserted++;
  }

  return {
    protocolsUpserted: protocolEntries.length,
    groupsUpserted,
    plansUpserted,
    questionsUpserted,
  };
}

export async function importFgdSeedIfNeeded(pool: Pool): Promise<void> {
  const [planRows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) as cnt FROM fgd_session_plans"
  );
  const [qRows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) as cnt FROM fgd_questions WHERE code IS NOT NULL"
  );
  const [protoRows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) as cnt FROM fgd_protocol_configs"
  );
  const [lvlHRows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) as cnt FROM fgd_job_groups WHERE code = 'LVL_H'"
  );
  const [oldScriptRows] = await pool.query<RowDataPacket[]>(
    "SELECT config_json FROM fgd_protocol_configs WHERE config_key = 'opening_script_template'"
  );
  const oldScript = String(oldScriptRows[0]?.config_json || "");
  const [selRows] = await pool.query<RowDataPacket[]>(
    "SELECT config_json FROM fgd_protocol_configs WHERE config_key = 'participant_selection'"
  );
  const selJson = String(selRows[0]?.config_json || "");
  const hasOutdatedProtocol =
    oldScript.includes("hasilnya disampaikan kembali") ||
    oldScript.includes("jika ada yang keberatan") ||
    !selJson.includes("6 bulan");

  const needsImport =
    Number(planRows[0]?.cnt ?? 0) === 0 ||
    Number(qRows[0]?.cnt ?? 0) === 0 ||
    Number(protoRows[0]?.cnt ?? 0) === 0 ||
    Number(lvlHRows[0]?.cnt ?? 0) === 0 ||
    hasOutdatedProtocol;

  if (needsImport) {
    await upsertFgdSeed(pool);
  }
}
