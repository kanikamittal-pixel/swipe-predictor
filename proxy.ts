import { NextResponse, type NextRequest } from "next/server";
import { authEnabled, SESSION_COOKIE, sessionToken } from "@/lib/auth";

export async function proxy(req: NextRequest) {
  if (!authEnabled()) return NextResponse.next();
  if (req.cookies.get(SESSION_COOKIE)?.value === (await sessionToken())) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) return Response.json({ error: "login required" }, { status: 401 });
  const url = new URL("/login", req.url);
  url.searchParams.set("next", req.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  // Story page stays public; the cron route checks CRON_SECRET itself; /api/login is the way in.
  matcher: ["/dashboard/:path*", "/api/((?!login|cron).*)"],
};
