import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/server/session";

// Optimistic page guard: send signed-out visitors to /login and non-admins away
// from /admin. API routes do their own (authoritative) checks and return 401/403.
export async function proxy(req: NextRequest) {
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  const { pathname } = req.nextUrl;

  // Always let /login through: a token can be validly signed but belong to a user
  // that no longer exists (deleted, reseeded). Bouncing it to "/" would loop.
  if (pathname === "/login") return NextResponse.next();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (pathname.startsWith("/admin") && session.role !== "ADMIN") {
    return NextResponse.redirect(new URL("/", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
