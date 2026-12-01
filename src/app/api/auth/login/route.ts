import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/server/db";
import { ApiError, parseBody, route } from "@/lib/server/api";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/server/session";
import { loginSchema } from "@/lib/validation";

export const POST = route(async (req) => {
  const { email, password } = await parseBody(req, loginSchema);
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  const valid = user && user.active && (await bcrypt.compare(password, user.passwordHash));
  if (!valid) throw new ApiError(401, "INVALID_CREDENTIALS", "Incorrect email or password.");

  const res = NextResponse.json({ id: user.id, name: user.name, email: user.email, role: user.role });
  res.cookies.set(SESSION_COOKIE, await signSession({ sub: user.id, role: user.role }), sessionCookieOptions);
  return res;
});
