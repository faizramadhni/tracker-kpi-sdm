import { NextResponse } from "next/server";
import { clearSessionCookie, getCurrentUser } from "@/lib/auth";
import { logAudit } from "@/lib/db";

export async function POST() {
  const user = await getCurrentUser();
  if (user) {
    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "LOGIN",
      entityType: "AUTH",
      entityId: user.userId,
      summary: `Pengguna ${user.username} keluar dari sistem`,
    });
  }
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
