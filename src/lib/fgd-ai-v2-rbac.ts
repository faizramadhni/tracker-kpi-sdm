/**
 * Six-role RBAC policy for FGD Two-Layer AI Analysis & Human Decision Gate.
 * Preserves existing UserRole enum without adding or renaming roles.
 */

import type { UserRole } from "./db";

export interface FgdV2RolePermissions {
  canViewRuns: boolean;
  canViewUnredactedQuotes: boolean;
  canRunSystem1: boolean;
  canRunSystem2: boolean;
  canControlRun: boolean;
  canSetActiveVersion: boolean;
  canReviewAndRatify: boolean;
  canRequestReanalysis: boolean;
  canConfigureGlobalAi: boolean;
  requiresSessionAssignment: boolean;
}

const ROLE_MATRIX: Record<UserRole, FgdV2RolePermissions> = {
  SUPER_ADMIN: {
    canViewRuns: true,
    canViewUnredactedQuotes: true,
    canRunSystem1: true,
    canRunSystem2: true,
    canControlRun: true,
    canSetActiveVersion: true,
    canReviewAndRatify: true,
    canRequestReanalysis: true,
    canConfigureGlobalAi: true,
    requiresSessionAssignment: false,
  },
  ADMIN: {
    canViewRuns: true,
    canViewUnredactedQuotes: true,
    canRunSystem1: true,
    canRunSystem2: true,
    canControlRun: true,
    canSetActiveVersion: true,
    canReviewAndRatify: true,
    canRequestReanalysis: true,
    canConfigureGlobalAi: false,
    requiresSessionAssignment: false,
  },
  KOORDINATOR: {
    canViewRuns: true,
    canViewUnredactedQuotes: false,
    canRunSystem1: false,
    canRunSystem2: false,
    canControlRun: false,
    canSetActiveVersion: false,
    canReviewAndRatify: false,
    canRequestReanalysis: false,
    canConfigureGlobalAi: false,
    requiresSessionAssignment: true,
  },
  STAF_SDM: {
    canViewRuns: true,
    canViewUnredactedQuotes: false,
    canRunSystem1: false,
    canRunSystem2: false,
    canControlRun: false,
    canSetActiveVersion: false,
    canReviewAndRatify: false,
    canRequestReanalysis: false,
    canConfigureGlobalAi: false,
    requiresSessionAssignment: true,
  },
  PIMPINAN: {
    canViewRuns: true,
    canViewUnredactedQuotes: false,
    canRunSystem1: false,
    canRunSystem2: false,
    canControlRun: false,
    canSetActiveVersion: false,
    canReviewAndRatify: true,
    canRequestReanalysis: true,
    canConfigureGlobalAi: false,
    requiresSessionAssignment: false,
  },
  VISITOR: {
    canViewRuns: false,
    canViewUnredactedQuotes: false,
    canRunSystem1: false,
    canRunSystem2: false,
    canControlRun: false,
    canSetActiveVersion: false,
    canReviewAndRatify: false,
    canRequestReanalysis: false,
    canConfigureGlobalAi: false,
    requiresSessionAssignment: false,
  },
};

export function getFgdV2Permissions(role: UserRole): FgdV2RolePermissions {
  return ROLE_MATRIX[role] ?? ROLE_MATRIX.VISITOR;
}

export function isRatificationAuthority(role: UserRole): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN" || role === "PIMPINAN";
}
