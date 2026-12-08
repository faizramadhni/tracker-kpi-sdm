import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, VIEW_AS_COOKIE_NAME } from "@/lib/auth";
import { verifySessionToken } from "@/lib/auth-utils";
import { UserRole } from "@/lib/db";

const ALLOWED_VIEW_ROLES: UserRole[] = [
  "SUPER_ADMIN",
  "ADMIN",
  "KOORDINATOR",
  "STAF_SDM",
  "PIMPINAN",
  "VISITOR",
];

export async function POST(req: NextRequest) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const realSession = token ? verifySessionToken(token) : null;

  if (!realSession || realSession.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "Hanya Super Admin yang dapat mengubah mode tampilan." },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const targetRole = String(body.role || "SUPER_ADMIN") as UserRole;

    if (!ALLOWED_VIEW_ROLES.includes(targetRole)) {
      return NextResponse.json(
        { error: "Peran tampilan tidak valid." },
        { status: 400 }
      );
    }

    if (targetRole === "SUPER_ADMIN") {
      cookieStore.delete(VIEW_AS_COOKIE_NAME);
    } else {
      cookieStore.set(VIEW_AS_COOKIE_NAME, targetRole, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 12,
      });
    }

    return NextResponse.json({ ok: true, activeRole: targetRole });
  } catch {
    return NextResponse.json(
      { error: "Gagal mengubah mode tampilan." },
      { status: 400 }
    );
  }
}
