import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { requireApiUser } from "@/lib/auth";
import { logAudit, queryAll, queryOne, withTransaction } from "@/lib/db";
import { getFgdV2Permissions, isRatificationAuthority } from "@/lib/fgd-ai-v2-rbac";
import {
  evaluateD2PanelSession,
  type D2PanelThemeInput,
  type D2RunoffRound,
} from "@/lib/fgd-d2-panel";

export interface D2CardInput {
  cardNo: number;
  color: "HIJAU" | "KUNING" | "BIRU";
  text: string;
  themeId?: string | null;
}

export interface D2ThemeDeepDiveNote {
  themeId: string;
  situasi: string;
  dampak: string;
  dugaanPenyebab: string;
  usulan: string;
  kategoriTindakLanjut: "A" | "B" | "C" | "D" | "";
  pendapatBerbeda: string;
}

export interface D2NotesInput {
  /** Catatan pendalaman terpisah per ID tema urutan 17/10/8 menit. */
  deepDiveNotes?: Record<string, D2ThemeDeepDiveNote>;
  /** Kompatibilitas mundur catatan sesi lama bila belum terpetakan ke ID tema. */
  situasi?: string;
  dampak?: string;
  dugaanPenyebab?: string;
  usulan?: string;
  kategoriTindakLanjut?: "A" | "B" | "C" | "D" | "";
  keberatan?: string;
  alasanPilihanAkhir?: string;
  konfirmasiRumusanPeserta?: boolean;
  catatanFasilitator?: string;
  catatanKeluarRuang?: string;
}

interface SessionRow extends RowDataPacket {
  id: number;
  is_simulation: number;
  participant_count: number;
}

interface PanelVersionRow extends RowDataPacket {
  id: number;
  session_id: number;
  panel_version: number;
  is_simulation: number;
  participants: number;
  counts_checked_twice: number;
  d1_cards_json: string | null;
  panel_themes_json: string;
  runoffs_json: string | null;
  final_votes_json: string | null;
  notes_json: string | null;
  order_status: string;
  can_confirm_order: number;
  top3_json: string | null;
  final_status: string;
  final_leaders_json: string | null;
  stickers_json: string | null;
  critical_ids_json: string | null;
  runoff_trace_json: string | null;
  issues_json: string | null;
  review_status: string;
  ratification_status: string;
  is_active_version: number;
  revision_reason: string | null;
  created_by_name: string | null;
  created_by_role: string | null;
  confirmed_by_name: string | null;
  confirmed_at: string | null;
  ratified_by_name: string | null;
  ratified_at: string | null;
  created_at: string;
}

function safeJsonParseStrict<T>(raw: string | null | undefined, fallback: T, label: string): T {
  if (raw === null || raw === undefined || raw === "") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(`Data JSON korup pada kolom ${label}.`);
  }
}

function normalizeNotes(raw: unknown): D2NotesInput {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const src = raw as Record<string, unknown>;
  const deepDiveNotes: Record<string, D2ThemeDeepDiveNote> = {};
  if (typeof src.deepDiveNotes === "object" && src.deepDiveNotes !== null && !Array.isArray(src.deepDiveNotes)) {
    for (const [tid, val] of Object.entries(src.deepDiveNotes as Record<string, unknown>)) {
      if (!tid.trim() || typeof val !== "object" || val === null || Array.isArray(val)) continue;
      const n = val as Record<string, unknown>;
      const kat = String(n.kategoriTindakLanjut || "").trim().toUpperCase();
      deepDiveNotes[tid.trim()] = {
        themeId: tid.trim(),
        situasi: String(n.situasi || "").slice(0, 4000),
        dampak: String(n.dampak || "").slice(0, 4000),
        dugaanPenyebab: String(n.dugaanPenyebab || "").slice(0, 4000),
        usulan: String(n.usulan || "").slice(0, 4000),
        kategoriTindakLanjut: kat === "A" || kat === "B" || kat === "C" || kat === "D" ? kat : "",
        pendapatBerbeda: String(n.pendapatBerbeda || "").slice(0, 4000),
      };
    }
  }
  const legacyKat = String(src.kategoriTindakLanjut || "").trim().toUpperCase();
  return {
    deepDiveNotes,
    situasi: String(src.situasi || "").slice(0, 4000),
    dampak: String(src.dampak || "").slice(0, 4000),
    dugaanPenyebab: String(src.dugaanPenyebab || "").slice(0, 4000),
    usulan: String(src.usulan || "").slice(0, 4000),
    kategoriTindakLanjut:
      legacyKat === "A" || legacyKat === "B" || legacyKat === "C" || legacyKat === "D" ? legacyKat : "",
    keberatan: String(src.keberatan || "").slice(0, 4000),
    alasanPilihanAkhir: String(src.alasanPilihanAkhir || "").slice(0, 4000),
    konfirmasiRumusanPeserta: src.konfirmasiRumusanPeserta === true,
    catatanFasilitator: String(src.catatanFasilitator || "").slice(0, 4000),
    catatanKeluarRuang: String(src.catatanKeluarRuang || "").slice(0, 4000),
  };
}

function validateRatifyNotes(notes: D2NotesInput, top3: string[]): string | null {
  if (!notes.alasanPilihanAkhir || !notes.alasanPilihanAkhir.trim()) {
    return "Alasan pilihan akhir wajib diisi sebelum pengesahan.";
  }
  if (notes.konfirmasiRumusanPeserta !== true) {
    return "Konfirmasi rumusan peserta wajib dicentang sebelum pengesahan.";
  }
  if (!notes.catatanFasilitator || !notes.catatanFasilitator.trim()) {
    return "Catatan pemeriksaan fasilitator wajib diisi sebelum pengesahan.";
  }
  const dd = notes.deepDiveNotes || {};
  for (const tid of top3) {
    const entry = dd[tid];
    if (
      !entry ||
      !entry.situasi?.trim() ||
      !entry.dampak?.trim() ||
      !entry.dugaanPenyebab?.trim() ||
      !entry.usulan?.trim() ||
      !["A", "B", "C", "D"].includes(entry.kategoriTindakLanjut)
    ) {
      return `Catatan pendalaman tema ${tid} belum lengkap (situasi, dampak, dugaan akar masalah, usulan, dan kategori A–D wajib diisi).`;
    }
  }
  return null;
}

function formatVersionRow(row: PanelVersionRow, authoritativeParticipants?: number) {
  const issues = safeJsonParseStrict<Array<{ stage: string; code: string; message: string }>>(
    row.issues_json,
    [],
    "issues_json"
  );
  if (
    typeof authoritativeParticipants === "number" &&
    authoritativeParticipants > 0 &&
    row.participants !== authoritativeParticipants &&
    !issues.some((i) => i.code === "PARTICIPANTS_MISMATCH")
  ) {
    issues.push({
      stage: "PANEL",
      code: "PARTICIPANTS_MISMATCH",
      message: `Jumlah peserta panel (${row.participants}) tidak cocok dengan data sesi sah (${authoritativeParticipants}). Rekonsiliasi wajib sebelum konfirmasi/pengesahan.`,
    });
  }
  return {
    id: row.id,
    sessionId: row.session_id,
    panelVersion: row.panel_version,
    simulation: Boolean(row.is_simulation),
    participants: row.participants,
    authoritativeParticipants: authoritativeParticipants ?? row.participants,
    countsCheckedTwice: Boolean(row.counts_checked_twice),
    d1Cards: safeJsonParseStrict<D2CardInput[]>(row.d1_cards_json, [], "d1_cards_json"),
    panelThemes: safeJsonParseStrict<D2PanelThemeInput[]>(row.panel_themes_json, [], "panel_themes_json"),
    runoffs: safeJsonParseStrict<D2RunoffRound[]>(row.runoffs_json, [], "runoffs_json"),
    finalVotes: safeJsonParseStrict<Record<string, number> | null>(row.final_votes_json, null, "final_votes_json"),
    notes: normalizeNotes(safeJsonParseStrict<D2NotesInput>(row.notes_json, {}, "notes_json")),
    orderStatus: row.order_status,
    canConfirmOrder: Boolean(row.can_confirm_order),
    top3: safeJsonParseStrict<string[]>(row.top3_json, [], "top3_json"),
    finalStatus: row.final_status,
    finalLeaders: safeJsonParseStrict<string[]>(row.final_leaders_json, [], "final_leaders_json"),
    stickers: safeJsonParseStrict<Record<string, number | null>>(row.stickers_json, {}, "stickers_json"),
    criticalIds: safeJsonParseStrict<string[]>(row.critical_ids_json, [], "critical_ids_json"),
    runoffTrace: safeJsonParseStrict<unknown[]>(row.runoff_trace_json, [], "runoff_trace_json"),
    issues,
    reviewStatus: row.review_status,
    ratificationStatus: row.ratification_status,
    isActiveVersion: Boolean(row.is_active_version),
    revisionReason: row.revision_reason,
    createdByName: row.created_by_name,
    createdByRole: row.created_by_role,
    confirmedByName: row.confirmed_by_name,
    confirmedAt: row.confirmed_at,
    ratifiedByName: row.ratified_by_name,
    ratifiedAt: row.ratified_at,
    createdAt: row.created_at,
  };
}

/**
 * Fail-closed check for session exclusion (all roles) and positive assignment
 * (KOORDINATOR / STAF_SDM via fgd_session_access). Throws on DB error.
 */
async function assertSessionAccess(
  user: { userId: number; role: string },
  sessionId: number,
  requiresSessionAssignment: boolean
): Promise<string | null> {
  const excluded = await queryOne<RowDataPacket>(
    "SELECT id FROM fgd_session_exclusions WHERE session_id = ? AND user_id = ? LIMIT 1",
    [sessionId, user.userId]
  );
  if (excluded) {
    return "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini.";
  }
  if (requiresSessionAssignment) {
    const assigned = await queryOne<RowDataPacket>(
      "SELECT id FROM fgd_session_access WHERE session_id = ? AND user_id = ? LIMIT 1",
      [sessionId, user.userId]
    );
    if (!assigned) {
      return "Akses ditolak: sesi ini di luar penugasan Anda.";
    }
  }
  return null;
}

function maskCardsIfNeeded<T extends { d1Cards: D2CardInput[] }>(
  formatted: T,
  canViewUnredacted: boolean
): T {
  if (canViewUnredacted) return formatted;
  return {
    ...formatted,
    d1Cards: formatted.d1Cards.map((c) => ({
      cardNo: c.cardNo,
      color: c.color,
      text: "[Terbatas sesuai kewenangan peran]",
      themeId: c.themeId ?? null,
    })),
  };
}

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser([
    "SUPER_ADMIN",
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
    "PIMPINAN",
  ]);
  if (errorResponse || !user) return errorResponse;

  const perms = getFgdV2Permissions(user.role);
  if (!perms.canViewRuns) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const sessionId = Number(searchParams.get("session_id") || 0);
  if (!sessionId || !Number.isInteger(sessionId) || sessionId <= 0) {
    return NextResponse.json({ error: "session_id tidak valid." }, { status: 400 });
  }

  try {
    const accessErr = await assertSessionAccess(user, sessionId, perms.requiresSessionAssignment);
    if (accessErr) {
      return NextResponse.json({ error: accessErr }, { status: 403 });
    }

    const session = await queryOne<SessionRow>(
      "SELECT id, is_simulation, participant_count FROM fgd_sessions WHERE id = ? LIMIT 1",
      [sessionId]
    );
    if (!session) {
      return NextResponse.json({ error: "Sesi FGD tidak ditemukan." }, { status: 404 });
    }

    const rows = await queryAll<PanelVersionRow>(
      `SELECT * FROM fgd_d2_panel_versions
       WHERE session_id = ?
       ORDER BY panel_version DESC`,
      [sessionId]
    );
    const activeRow = rows.find((r) => r.is_active_version === 1) ?? null;
    const officialRow =
      rows.find(
        (r) => r.ratification_status === "RATIFIED" && r.is_simulation === 0
      ) ?? null;

    const authN = Number(session.participant_count);
    const formatSafe = (row: PanelVersionRow) =>
      maskCardsIfNeeded(formatVersionRow(row, authN), perms.canViewUnredactedQuotes);

    return NextResponse.json({
      sessionId,
      authoritativeParticipants: authN,
      simulation: Boolean(session.is_simulation),
      permissions: {
        canEdit: user.role === "SUPER_ADMIN" || user.role === "ADMIN",
        canConfirmOrder: user.role === "SUPER_ADMIN" || user.role === "ADMIN",
        canRequestRevision: isRatificationAuthority(user.role),
        canRatify: isRatificationAuthority(user.role),
        canViewUnredactedQuotes: perms.canViewUnredactedQuotes,
      },
      active: activeRow ? formatSafe(activeRow) : null,
      official: officialRow ? formatSafe(officialRow) : null,
      versions: rows.map(formatSafe),
      emptyMessage: activeRow ? null : "Prioritas peserta belum tercatat",
    });
  } catch (err) {
    console.error("FGD D2 panel GET error:", err);
    return NextResponse.json(
      { error: "Gagal memuat panel D2 sesi FGD atau data JSON/izin tidak dapat diverifikasi." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["SUPER_ADMIN", "ADMIN"]);
  if (errorResponse || !user) return errorResponse;
  const perms = getFgdV2Permissions(user.role);

  try {
    const body = await req.json();
    const sessionId = Number(body?.sessionId ?? body?.session_id ?? 0);
    if (!sessionId || !Number.isInteger(sessionId) || sessionId <= 0) {
      return NextResponse.json({ error: "session_id tidak valid." }, { status: 400 });
    }
    const accessErr = await assertSessionAccess(user, sessionId, perms.requiresSessionAssignment);
    if (accessErr) {
      return NextResponse.json({ error: accessErr }, { status: 403 });
    }

    // Require expectedPanelVersion explicitly (including 0 for initial version).
    const rawExpected = body?.expectedPanelVersion;
    if (
      rawExpected === undefined ||
      rawExpected === null ||
      typeof rawExpected !== "number" ||
      !Number.isInteger(rawExpected) ||
      rawExpected < 0
    ) {
      return NextResponse.json(
        {
          error:
            "expectedPanelVersion wajib dikirim sebagai bilangan bulat >= 0 (gunakan 0 untuk versi awal).",
        },
        { status: 400 }
      );
    }
    const expectedPanelVersion = rawExpected;

    const countsCheckedTwice = body?.countsCheckedTwice === true;
    const panelThemes = Array.isArray(body?.panelThemes)
      ? (body.panelThemes as D2PanelThemeInput[])
      : body?.panel === null
      ? null
      : Array.isArray(body?.panel)
      ? (body.panel as D2PanelThemeInput[])
      : [];
    const runoffs =
      body?.runoffs === null || body?.runoffs === undefined ? [] : body.runoffs;
    const finalVotes =
      body?.finalVotes === null || body?.finalVotes === undefined ? null : body.finalVotes;
    if (body?.d1Cards != null && (!Array.isArray(body.d1Cards) ||
        body.d1Cards.some((c: D2CardInput) => !c || !Number.isInteger(c.cardNo) ||
          c.cardNo < 1 || !["HIJAU", "KUNING", "BIRU"].includes(c.color) || typeof c.text !== "string"))) {
      return NextResponse.json({ error: "Periksa nomor, warna dan isi kartu D1." }, { status: 400 });
    }
    const d1Cards = Array.isArray(body?.d1Cards)
      ? (body.d1Cards as D2CardInput[]).map((c, idx) => ({
          cardNo: Number.isInteger(c?.cardNo) ? c.cardNo : idx + 1,
          color:
            c?.color === "HIJAU" || c?.color === "KUNING" || c?.color === "BIRU"
              ? c.color
              : "KUNING",
          text: String(c?.text || "").trim().slice(0, 1000),
          themeId: c?.themeId ? String(c.themeId).trim() : null,
        }))
      : [];
    const notes = normalizeNotes(body?.notes);
    const revisionReason = body?.revisionReason
      ? String(body.revisionReason).trim().slice(0, 500)
      : null;

    if (new Set(d1Cards.map((card) => card.cardNo)).size !== d1Cards.length) {
      return NextResponse.json({ error: "Nomor kartu D1 harus unik." }, { status: 400 });
    }
    // Kartu yang belum dikelompokkan boleh disimpan dengan themeId null.
    // Tolak teks kosong dan referensi tema yang tidak ada sebelum menulis versi.
    const savedThemeIds = new Set(
      (panelThemes ?? []).map((t) => String(t?.id ?? "").trim()).filter(Boolean)
    );
    for (const card of d1Cards) {
      if (!card.text.trim()) {
        return NextResponse.json(
          { error: `Kartu D1 nomor ${card.cardNo} belum berisi teks. Isi atau hapus kartu ini.` },
          { status: 400 }
        );
      }
      if (card.themeId !== null && card.themeId !== undefined && !savedThemeIds.has(card.themeId)) {
        return NextResponse.json(
          { error: `Tema kartu D1 nomor ${card.cardNo} tidak ada pada panel ini. Tautkan kembali atau kosongkan tautan draf.` },
          { status: 400 }
        );
      }
    }
    const created = await withTransaction(async (conn) => {
      // Lock authoritative session row inside transaction.
      const [sessRows] = await conn.query<SessionRow[]>(
        "SELECT id, is_simulation, participant_count FROM fgd_sessions WHERE id = ? FOR UPDATE",
        [sessionId]
      );
      const session = sessRows[0];
      if (!session) {
        return { notFound: true as const };
      }

      const authN = Number(session.participant_count);
      const rawParticipants = body?.participants;
      const participants =
        typeof rawParticipants === "number" && Number.isInteger(rawParticipants) && rawParticipants > 0
          ? rawParticipants
          : authN;

      const [maxRows] = await conn.query<RowDataPacket[]>(
        "SELECT COALESCE(MAX(panel_version), 0) AS max_ver FROM fgd_d2_panel_versions WHERE session_id = ? FOR UPDATE",
        [sessionId]
      );
      const currentMax = Number(maxRows[0]?.max_ver || 0);

      if (expectedPanelVersion !== currentMax) {
        return { conflict: true as const, currentMax };
      }

      const evaluated = evaluateD2PanelSession({
        id: `S${sessionId}`,
        sessionId,
        simulation: Boolean(session.is_simulation),
        participants,
        countsCheckedTwice,
        panel: panelThemes,
        runoffs,
        finalVotes,
      });

      // Never report a successful save after dropping a ballot supplied by the operator.
      if (evaluated.finalStatus === "INVALID" && finalVotes != null) {
        return { invalidVotes: true as const };
      }
      const issuesToStore = [...evaluated.issues];
      let effectiveOrderStatus = evaluated.orderStatus;
      let effectiveCanConfirmOrder = evaluated.canConfirmOrder;

      if (!Number.isInteger(authN) || authN <= 0 || participants !== authN) {
        issuesToStore.push({
          stage: "PANEL",
          code: "PARTICIPANTS_MISMATCH",
          message: `Jumlah peserta panel (${participants}) tidak cocok dengan data sesi sah (${authN}). Draf disimpan untuk rekonsiliasi; konfirmasi dan pengesahan ditolak sampai sesuai.`,
        });
        effectiveCanConfirmOrder = false;
        if (effectiveOrderStatus === "SIAP") {
          effectiveOrderStatus = "PERLU_CEK";
        }
      }

      const nextVersion = currentMax + 1;

      // Move active working pointer ONLY among working versions.
      // Ratified rows keep ratification_status='RATIFIED' untouched (frozen).
      if (currentMax > 0) {
        await conn.execute(
          "UPDATE fgd_d2_panel_versions SET is_active_version = 0 WHERE session_id = ? AND is_active_version = 1",
          [sessionId]
        );
      }

      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO fgd_d2_panel_versions (
          session_id, panel_version, is_simulation, participants, counts_checked_twice,
          d1_cards_json, panel_themes_json, runoffs_json, final_votes_json, notes_json,
          order_status, can_confirm_order, top3_json, final_status, final_leaders_json,
          stickers_json, critical_ids_json, runoff_trace_json, issues_json,
          review_status, ratification_status, is_active_version, revision_reason,
          created_by_id, created_by_name, created_by_role
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAF', 'UNRATIFIED', 1, ?, ?, ?, ?)`,
        [
          sessionId,
          nextVersion,
          session.is_simulation ? 1 : 0,
          participants,
          countsCheckedTwice ? 1 : 0,
          JSON.stringify(d1Cards),
          JSON.stringify(panelThemes ?? []),
          JSON.stringify(runoffs),
          evaluated.finalVotes ? JSON.stringify(evaluated.finalVotes) : null,
          JSON.stringify(notes),
          effectiveOrderStatus,
          effectiveCanConfirmOrder ? 1 : 0,
          JSON.stringify(effectiveCanConfirmOrder ? evaluated.top3 : []),
          evaluated.finalStatus,
          JSON.stringify(evaluated.finalLeaders),
          JSON.stringify(evaluated.stickers),
          JSON.stringify(evaluated.criticalIds),
          JSON.stringify(evaluated.runoffTrace),
          JSON.stringify(issuesToStore),
          revisionReason,
          user.userId,
          user.name,
          user.role,
        ]
      );

      const [savedRows] = await conn.query<PanelVersionRow[]>(
        "SELECT * FROM fgd_d2_panel_versions WHERE id = ? LIMIT 1",
        [res.insertId]
      );
      return {
        conflict: false as const,
        notFound: false as const,
        row: savedRows[0],
        nextVersion,
        authN,
        effectiveOrderStatus,
        finalStatus: evaluated.finalStatus,
        isSimulation: Boolean(session.is_simulation),
      };
    });

    if ("invalidVotes" in created) {
      return NextResponse.json({
        error: "Draf belum disimpan. Periksa kembali tiga tema, stiker dan rincian suara akhir.",
      }, { status: 400 });
    }
    if ("notFound" in created && created.notFound) {
      return NextResponse.json({ error: "Sesi FGD tidak ditemukan." }, { status: 404 });
    }
    if ("conflict" in created && created.conflict) {
      return NextResponse.json(
        {
          error: `Konflik versi: panel sesi sudah diperbarui ke versi v${created.currentMax}. Muat ulang sebelum menyimpan.`,
          currentVersion: created.currentMax,
        },
        { status: 409 }
      );
    }

    // Metadata-only audit log (no card text, no transcript, no voter identity)
    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "FGD_D2_PANEL_VERSION",
      entityId: created.row.id,
      summary: `Menyimpan draf panel D2 v${created.nextVersion} sesi #${sessionId} (order=${created.effectiveOrderStatus}, final=${created.finalStatus})`,
      newValue: {
        session_id: sessionId,
        panel_version: created.nextVersion,
        is_simulation: created.isSimulation,
        order_status: created.effectiveOrderStatus,
        final_status: created.finalStatus,
        theme_count: Array.isArray(panelThemes) ? panelThemes.length : 0,
        card_count: d1Cards.length,
      },
    });

    return NextResponse.json({
      ok: true,
      active: maskCardsIfNeeded(
        formatVersionRow(created.row, created.authN),
        perms.canViewUnredactedQuotes
      ),
    });
  } catch (err) {
    console.error("FGD D2 panel POST error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan draf panel D2." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser([
    "SUPER_ADMIN",
    "ADMIN",
    "PIMPINAN",
  ]);
  if (errorResponse || !user) return errorResponse;
  const perms = getFgdV2Permissions(user.role);

  try {
    const body = await req.json();
    const sessionId = Number(body?.sessionId ?? body?.session_id ?? 0);
    const panelVersion = Number(body?.panelVersion ?? body?.panel_version ?? 0);
    const action = String(body?.action || "").trim().toUpperCase();
    const revisionReason = body?.revisionReason ? String(body.revisionReason).trim().slice(0, 500) : "";

    if (
      !sessionId ||
      !Number.isInteger(sessionId) ||
      !panelVersion ||
      !Number.isInteger(panelVersion) ||
      !["CONFIRM_ORDER", "RATIFY", "REQUEST_REVISION"].includes(action)
    ) {
      return NextResponse.json(
        { error: "Parameter sessionId, panelVersion, atau action tidak valid." },
        { status: 400 }
      );
    }

    const accessErr = await assertSessionAccess(user, sessionId, perms.requiresSessionAssignment);
    if (accessErr) {
      return NextResponse.json({ error: accessErr }, { status: 403 });
    }

    if (action === "CONFIRM_ORDER" && user.role === "PIMPINAN") {
      return NextResponse.json(
        { error: "Role PIMPINAN tidak berwenang mengonfirmasi urutan operasional." },
        { status: 403 }
      );
    }

    if (action === "RATIFY" && !isRatificationAuthority(user.role)) {
      return NextResponse.json(
        { error: "Anda tidak berwenang melakukan pengesahan." },
        { status: 403 }
      );
    }

    if (action === "REQUEST_REVISION" && !revisionReason) {
      return NextResponse.json(
        { error: "Alasan permintaan revisi wajib diisi." },
        { status: 400 }
      );
    }

    const updated = await withTransaction(async (conn) => {
      const [sessRows] = await conn.query<SessionRow[]>(
        "SELECT id, is_simulation, participant_count FROM fgd_sessions WHERE id = ? FOR UPDATE",
        [sessionId]
      );
      const session = sessRows[0];
      if (!session) {
        return { error: "Sesi FGD tidak ditemukan.", status: 404 as const };
      }

      const [rows] = await conn.query<PanelVersionRow[]>(
        "SELECT * FROM fgd_d2_panel_versions WHERE session_id = ? AND panel_version = ? FOR UPDATE",
        [sessionId, panelVersion]
      );
      const row = rows[0];
      if (!row) {
        return { error: "Versi panel D2 tidak ditemukan.", status: 404 as const };
      }

      if (row.ratification_status === "RATIFIED") {
        return {
          error: "Versi yang sudah disahkan bersifat beku (immutable). Buat versi baru untuk koreksi.",
          status: 409 as const,
        };
      }

      if (row.is_active_version !== 1) {
        return {
          error: "Tindakan ditolak: hanya versi kerja aktif terkini yang dapat dikonfirmasi, disahkan, atau dimintakan revisi.",
          status: 409 as const,
        };
      }

      const authN = Number(session.participant_count);
      const panelThemes = safeJsonParseStrict<D2PanelThemeInput[]>(row.panel_themes_json, [], "panel_themes_json");
      const runoffs = safeJsonParseStrict<D2RunoffRound[]>(row.runoffs_json, [], "runoffs_json");
      const finalVotes = safeJsonParseStrict<Record<string, number> | null>(row.final_votes_json, null, "final_votes_json");
      const notes = normalizeNotes(safeJsonParseStrict<D2NotesInput>(row.notes_json, {}, "notes_json"));

      // Always re-evaluate on server against authoritative session participant count!
      const reEvaluated = evaluateD2PanelSession({
        id: `S${sessionId}`,
        sessionId,
        panelVersion: row.panel_version,
        simulation: Boolean(session.is_simulation),
        participants: row.participants,
        countsCheckedTwice: Boolean(row.counts_checked_twice),
        panel: panelThemes,
        runoffs,
        finalVotes,
      });

      if (action === "CONFIRM_ORDER") {
        if (row.participants !== authN) {
          return {
            error: `Jumlah peserta panel (${row.participants}) berbeda dari data sesi sah (${authN}). Lakukan rekonsiliasi dahulu.`,
            status: 400 as const,
          };
        }
        if (reEvaluated.orderStatus !== "SIAP" || !reEvaluated.canConfirmOrder || reEvaluated.top3.length !== 3) {
          return {
            error: `Urutan belum dapat dikonfirmasi (hasil hitung ulang server: ${reEvaluated.orderStatus}).`,
            status: 400 as const,
          };
        }
        await conn.execute(
          `UPDATE fgd_d2_panel_versions
           SET review_status = 'ORDER_CONFIRMED',
               order_status = ?, can_confirm_order = ?, top3_json = ?,
               confirmed_by_id = ?, confirmed_by_name = ?, confirmed_at = NOW()
           WHERE id = ?`,
          [
            reEvaluated.orderStatus,
            1,
            JSON.stringify(reEvaluated.top3),
            user.userId,
            user.name,
            row.id,
          ]
        );
      } else if (action === "RATIFY") {
        if (session.is_simulation === 1 || row.is_simulation === 1) {
          return {
            error: "Data simulasi tidak dapat disahkan sebagai hasil resmi.",
            status: 400 as const,
          };
        }
        if (row.participants !== authN) {
          return {
            error: `Jumlah peserta panel (${row.participants}) berbeda dari data sesi sah (${authN}). Rekonsiliasi wajib sebelum pengesahan.`,
            status: 400 as const,
          };
        }
        if (row.ratification_status === "REVISION_REQUIRED") {
          return {
            error: "Versi ini memiliki permintaan revisi terbuka. Buat versi baru dan konfirmasi ulang sebelum pengesahan.",
            status: 400 as const,
          };
        }
        if (row.review_status !== "ORDER_CONFIRMED") {
          return {
            error: "Pengesahan hanya dapat dilakukan setelah urutan 3 tema dikonfirmasi.",
            status: 400 as const,
          };
        }
        if (reEvaluated.orderStatus !== "SIAP" || !reEvaluated.canConfirmOrder || reEvaluated.top3.length !== 3) {
          return {
            error: `Pengesahan ditolak: evaluasi ulang urutan bernilai ${reEvaluated.orderStatus}.`,
            status: 400 as const,
          };
        }
        if (reEvaluated.finalStatus !== "TUNGGAL" && reEvaluated.finalStatus !== "SERI") {
          return {
            error: `Pengesahan ditolak: status pilihan akhir harus TUNGGAL atau SERI lengkap (aktual: ${reEvaluated.finalStatus}).`,
            status: 400 as const,
          };
        }
        const cards = safeJsonParseStrict<D2CardInput[]>(row.d1_cards_json, [], "d1_cards_json");
        const ids = new Set(panelThemes.map((t) => t.id.trim()));
        const seen = new Set<number>();
        for (const card of cards) {
          if (!Number.isInteger(card.cardNo) || card.cardNo < 1 || seen.has(card.cardNo) ||
              !card.themeId || !ids.has(card.themeId) || !card.text?.trim() ||
              !["HIJAU", "KUNING", "BIRU"].includes(card.color)) {
            return { error: "Periksa nomor unik, warna, isi dan tautan tema setiap kartu D1.", status: 400 as const };
          }
          seen.add(card.cardNo);
        }
        const notesError = validateRatifyNotes(notes, reEvaluated.top3);
        if (notesError) {
          return { error: notesError, status: 400 as const };
        }
        await conn.execute(
          `UPDATE fgd_d2_panel_versions
           SET ratification_status = 'RATIFIED',
               review_status = 'FINAL_REVIEWED',
               final_status = ?, final_leaders_json = ?,
               ratified_by_id = ?, ratified_by_name = ?, ratified_at = NOW()
           WHERE id = ?`,
          [
            reEvaluated.finalStatus,
            JSON.stringify(reEvaluated.finalLeaders),
            user.userId,
            user.name,
            row.id,
          ]
        );
      } else if (action === "REQUEST_REVISION") {
        await conn.execute(
          `UPDATE fgd_d2_panel_versions
           SET ratification_status = 'REVISION_REQUIRED',
               revision_reason = ?
           WHERE id = ?`,
          [revisionReason, row.id]
        );
      }

      const [fresh] = await conn.query<PanelVersionRow[]>(
        "SELECT * FROM fgd_d2_panel_versions WHERE id = ? LIMIT 1",
        [row.id]
      );
      return { row: fresh[0], status: 200 as const, authN };
    });

    if ("error" in updated) {
      return NextResponse.json({ error: updated.error }, { status: updated.status });
    }

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: action === "RATIFY" ? "APPROVE" : "UPDATE",
      entityType: "FGD_D2_PANEL_VERSION",
      entityId: updated.row.id,
      summary: `Tindakan ${action} pada panel D2 v${panelVersion} sesi #${sessionId}`,
      newValue: {
        session_id: sessionId,
        panel_version: panelVersion,
        action,
        review_status: updated.row.review_status,
        ratification_status: updated.row.ratification_status,
      },
    });

    return NextResponse.json({
      ok: true,
      active: maskCardsIfNeeded(
        formatVersionRow(updated.row, updated.authN),
        perms.canViewUnredactedQuotes
      ),
    });
  } catch (err) {
    console.error("FGD D2 panel PATCH error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui status panel D2." },
      { status: 500 }
    );
  }
}
