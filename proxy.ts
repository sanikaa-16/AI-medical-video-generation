import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

/**
 * A single shared password (HTTP Basic auth) for the staff area. This is a
 * minimum safeguard for an MVP, not user authentication: use HTTPS, and add real
 * per-user sign-in and audit logs before handling real patients.
 * Patient share links (/share, /api/share) are protected by their secret token.
 */
function matches(header: string | null, password: string): boolean {
  if (!header?.startsWith("Basic ")) return false;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const supplied = Buffer.from(decoded.slice(decoded.indexOf(":") + 1));
  const expected = Buffer.from(password);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function proxy(request: NextRequest) {
  const password = process.env.CLINIC_ACCESS_PASSWORD?.trim();
  if (!password) {
    const realMode = process.env.DEMO_MODE?.trim().toLowerCase() === "false";
    if (realMode) {
      return new NextResponse("Set CLINIC_ACCESS_PASSWORD before using real generation (DEMO_MODE=false).", {
        status: 503,
      });
    }
    return NextResponse.next();
  }
  if (matches(request.headers.get("authorization"), password)) return NextResponse.next();
  return new NextResponse("Sign-in required.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Clinic staff", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/((?!share/|api/share/|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
