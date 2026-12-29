/**
 * Server-side builder & access gate for FGD Evidence Review (Tinjauan Bukti SDM).
 * Purely read-only: never invokes S1/S2, never reads latest transcript as substitute,
 * never trusts client-supplied permissions, and never leaks raw text to unauthorized roles.
 */

import { getFgdV2Permissions } from "./fgd-ai-v2-rbac";
import type { UserRole } from "./db";
import {
  buildReview,
  type ReviewAccess,
  type ReviewData,
  type ReviewInput,
} from "./fgd-review";

export type EvidenceReviewResponse =
  | {
      ok: true;
      data: ReviewData;
    }
  | {
      ok: false;
      status: 401 | 403 | 404 | 409 | 422;
      code:
        | "UNAUTHENTICATED"
        | "EXCLUDED"
        | "FORBIDDEN"
        | "NOT_FOUND"
        | "SNAPSHOT_INCOMPLETE"
        | "IDENTITY_MISMATCH";
      error: string;
    };

export interface EvidenceReviewActor {
  userId: number;
  role: UserRole;
  isExcluded: boolean;
  isAssignedToSession?: boolean;
}

export function resolveEvidenceReviewAccess(params: {
  actor: EvidenceReviewActor | null;
  sessionId: number;
  snapshotMatchesRun: boolean;
}): { allowed: true; access: ReviewAccess } | { allowed: false; status: 401 | 403; code: "UNAUTHENTICATED" | "EXCLUDED" | "FORBIDDEN"; error: string } {
  const { actor, sessionId, snapshotMatchesRun } = params;
  if (!actor) {
    return {
      allowed: false,
      status: 401,
      code: "UNAUTHENTICATED",
      error: "Autentikasi diperlukan untuk mengakses Tinjauan Bukti SDM.",
    };
  }
  if (actor.isExcluded) {
    return {
      allowed: false,
      status: 403,
      code: "EXCLUDED",
      error: "Akses ditolak: Anda masuk dalam daftar pengecualian sesi ini.",
    };
  }
  const perms = getFgdV2Permissions(actor.role);
  const roleAllowed = actor.role === "ADMIN" || actor.role === "SUPER_ADMIN";
  if (!roleAllowed || !perms.canViewUnredactedQuotes) {
    return {
      allowed: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Akses ditolak: Tinjauan bukti segmen mentah hanya tersedia bagi ADMIN/SUPER_ADMIN.",
    };
  }
  return {
    allowed: true,
    access: {
      role: actor.role,
      grantedForSession: sessionId,
      canViewUnredactedQuotes: true,
      sessionAllowed: true,
      snapshotMatchesRun,
    },
  };
}

export function buildEvidenceReviewResponse(params: {
  actor: EvidenceReviewActor | null;
  sessionId: number;
  input: ReviewInput | null;
  snapshotMatchesRun: boolean;
  incompleteReason?: string;
}): EvidenceReviewResponse {
  const gate = resolveEvidenceReviewAccess({
    actor: params.actor,
    sessionId: params.sessionId,
    snapshotMatchesRun: params.snapshotMatchesRun,
  });
  if (!gate.allowed) {
    return {
      ok: false,
      status: gate.status,
      code: gate.code,
      error: gate.error,
    };
  }
  if (!params.input) {
    return {
      ok: false,
      status: 409,
      code: "SNAPSHOT_INCOMPLETE",
      error:
        params.incompleteReason ||
        "Run historis ini belum menyimpan hasil per segmen dan snapshot sumber lengkap yang dibutuhkan untuk Tinjauan Bukti SDM.",
    };
  }
  const data = buildReview(gate.access, params.input);
  if (!data) {
    return {
      ok: false,
      status: 422,
      code: "IDENTITY_MISMATCH",
      error:
        "Identitas versi, cakupan segmen, atau verifikasi kutipan tidak konsisten sehingga tinjauan bukti tidak dapat disusun.",
    };
  }
  return { ok: true, data };
}
