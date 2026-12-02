import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/server/session";

/** GET: clear a stale/invalid session and go to the login page (used by the app layout). */
export async function GET(req: Request) {
  const res = NextResponse.redirect(new URL("/login", req.url));
  res.cookies.delete(SESSION_COOKIE);
  return res;
}

export async function POST() {
  const res = new NextResponse(null, { status: 204 });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
