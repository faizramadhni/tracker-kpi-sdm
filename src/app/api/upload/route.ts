import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import fs from "node:fs";
import path from "node:path";

const UPLOAD_DIR = path.join(process.cwd(), "data", "uploads");

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireApiUser([
    "ADMIN",
    "KOORDINATOR",
    "STAF_SDM",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json(
        { error: "Berkas tidak ditemukan." },
        { status: 400 }
      );
    }

    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }

    const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const destPath = path.join(UPLOAD_DIR, safeName);
    const arrayBuffer = await file.arrayBuffer();
    fs.writeFileSync(destPath, Buffer.from(arrayBuffer));

    return NextResponse.json({
      ok: true,
      filePath: `/api/upload?file=${encodeURIComponent(safeName)}`,
      fileName: file.name,
    });
  } catch (err) {
    console.error("Upload error:", err);
    return NextResponse.json(
      { error: "Gagal mengunggah berkas." },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  const fileName = searchParams.get("file") || "";
  const baseName = path.basename(fileName);
  const fullPath = path.join(UPLOAD_DIR, baseName);

  if (!baseName || !fs.existsSync(fullPath)) {
    return NextResponse.json(
      { error: "Berkas tidak ditemukan." },
      { status: 404 }
    );
  }

  const ext = path.extname(baseName).toLowerCase();
  const mimeMap: Record<string, string> = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".txt": "text/plain; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
  };
  const contentType = mimeMap[ext] || "application/octet-stream";

  const buffer = fs.readFileSync(fullPath);
  return new NextResponse(buffer, {
    headers: {
      "Content-Disposition": `inline; filename="${baseName}"`,
      "Content-Type": contentType,
    },
  });
}
