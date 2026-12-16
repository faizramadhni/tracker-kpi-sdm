/**
 * Pure governance helpers for FGD theme status normalization and admin approval rules.
 */

export type NormalizedThemeStatus = "DRAF" | "DISETUJUI";

/**
 * Maps legacy theme statuses (Draf, Dianalisis, Ditinjau, Final) to DRAF or DISETUJUI.
 */
export function normalizeThemeStatus(status?: string | null): NormalizedThemeStatus {
  const raw = String(status || "").trim().toUpperCase();
  if (raw === "DISETUJUI" || raw === "DITINJAU" || raw === "FINAL") {
    return "DISETUJUI";
  }
  return "DRAF";
}

/**
 * Resolves the next theme status after an update.
 * Editing a DISETUJUI theme reverts it to DRAF unless explicitly approving without content edit.
 */
export function resolveThemeStatusAfterEdit(
  currentStatus: string | null | undefined,
  requestedStatus?: string | null,
  contentEdited = true
): NormalizedThemeStatus {
  const current = normalizeThemeStatus(currentStatus);
  if (current === "DISETUJUI" && contentEdited) {
    return "DRAF";
  }
  if (requestedStatus !== undefined && requestedStatus !== null && requestedStatus !== "") {
    return normalizeThemeStatus(requestedStatus);
  }
  return current;
}

export interface AdminApprovalCheck {
  hasDistinctApprover: boolean;
  singleAdminApproved: boolean;
  approvalNote: string | null;
}

/**
 * Final export requires one active admin distinct from the last modifier.
 * If only one active admin exists in the system, Final is allowed with a clear label.
 */
export function evaluateAdminFinalApproval(
  activeAdminIds: number[],
  lastModifierUserId: number | null
): AdminApprovalCheck {
  const uniqueAdmins = Array.from(new Set(activeAdminIds.filter((id) => id > 0)));
  if (uniqueAdmins.length <= 1) {
    return {
      hasDistinctApprover: uniqueAdmins.length === 1,
      singleAdminApproved: uniqueAdmins.length === 1,
      approvalNote: uniqueAdmins.length === 1 ? "disetujui tanpa pemeriksa kedua" : null,
    };
  }
  const hasOther =
    lastModifierUserId === null ||
    uniqueAdmins.some((id) => id !== lastModifierUserId);
  return {
    hasDistinctApprover: hasOther,
    singleAdminApproved: false,
    approvalNote: null,
  };
}

export interface ThemeEvidenceRef {
  segments: number[];
  cards: number[];
}

export function parseThemeEvidence(raw: unknown): ThemeEvidenceRef {
  if (!raw) return { segments: [], cards: [] };
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { segments: [], cards: [] };
    }
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { segments: [], cards: [] };
  }
  const obj = parsed as { segments?: unknown; cards?: unknown };
  const toNums = (arr: unknown): number[] =>
    Array.isArray(arr)
      ? Array.from(
          new Set(arr.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0))
        )
      : [];
  return {
    segments: toNums(obj.segments),
    cards: toNums(obj.cards),
  };
}

export function hasThemeEvidence(raw: unknown): boolean {
  const ev = parseThemeEvidence(raw);
  return ev.segments.length + ev.cards.length >= 1;
}
