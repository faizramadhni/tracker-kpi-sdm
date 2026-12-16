import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  SessionPayload,
  signSessionToken,
  verifySessionToken,
} from "./auth-utils";
import { UserRole } from "./db";

export const SESSION_COOKIE_NAME = "kpi_sdm_session";
export const VIEW_AS_COOKIE_NAME = "kpi_sdm_view_as";

const VALID_ROLES: UserRole[] = [
  "SUPER_ADMIN",
  "ADMIN",
  "KOORDINATOR",
  "STAF_SDM",
  "PIMPINAN",
  "VISITOR",
];

export async function getCurrentUser(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const session = verifySessionToken(token);
  if (!session) return null;

  if (session.role === "SUPER_ADMIN") {
    const viewAs = cookieStore.get(VIEW_AS_COOKIE_NAME)?.value as
      | UserRole
      | undefined;
    if (viewAs && VALID_ROLES.includes(viewAs) && viewAs !== "SUPER_ADMIN") {
      return {
        ...session,
        role: viewAs,
        actualRole: "SUPER_ADMIN",
      };
    }
    return { ...session, actualRole: "SUPER_ADMIN" };
  }

  return session;
}

export async function setSessionCookie(payload: Omit<SessionPayload, "exp">) {
  const token = signSessionToken(payload);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(VIEW_AS_COOKIE_NAME);
}

export async function requireApiUser(allowedRoles?: UserRole[]) {
  const user = await getCurrentUser();
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Sesi tidak valid atau telah berakhir. Silakan masuk kembali." },
        { status: 401 }
      ),
    };
  }
  if (allowedRoles) {
    const effectiveRoles = allowedRoles.includes("ADMIN")
      ? [...allowedRoles, "SUPER_ADMIN"]
      : allowedRoles;
    if (!effectiveRoles.includes(user.role)) {
      return {
        user: null,
        errorResponse: NextResponse.json(
          { error: "Akses ditolak. Peran Anda tidak memiliki izin untuk tindakan ini." },
          { status: 403 }
        ),
      };
    }
  }
  return { user, errorResponse: null };
}

export function isSdmRole(role: UserRole): boolean {
  return (
    role === "SUPER_ADMIN" ||
    role === "ADMIN" ||
    role === "KOORDINATOR" ||
    role === "STAF_SDM"
  );
}

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Super Admin (Developer / SDM)",
  ADMIN: "Admin (Kepala Bidang / Kabag SDM)",
  KOORDINATOR: "Koordinator (Kabag SDM)",
  STAF_SDM: "Staf SDM",
  PIMPINAN: "Pimpinan (Hanya Lihat Agregat)",
  VISITOR: "Visitor (Hanya Lihat Agregat)",
};
