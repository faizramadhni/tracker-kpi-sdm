import { NextRequest, NextResponse } from "next/server";
import { verifyCsrfOrigin } from "@/lib/security";

export function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  if (pathname.startsWith("/api/")) {
    const ok = verifyCsrfOrigin({
      method: req.method,
      origin: req.headers.get("origin"),
      referer: req.headers.get("referer"),
      host: req.headers.get("host"),
    });
    if (!ok) {
      return NextResponse.json(
        { error: "Permintaan ditolak oleh pemeriksaan keamanan CSRF (Origin tidak cocok)." },
        { status: 403 }
      );
    }
  }

  const res = NextResponse.next();
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
