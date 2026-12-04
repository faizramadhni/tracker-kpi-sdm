import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  const limit = Math.min(Number(searchParams.get("limit") || 100), 500);
  const entityType = searchParams.get("entity_type") || "";

  const db = getDb();
  let rows;
  if (entityType) {
    rows = db
      .prepare(
        "SELECT * FROM audit_logs WHERE entity_type = ? ORDER BY id DESC LIMIT ?"
      )
      .all(entityType, limit);
  } else {
    rows = db
      .prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?")
      .all(limit);
  }

  return NextResponse.json({ logs: rows });
}
