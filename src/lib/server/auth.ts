import { cookies } from "next/headers";
import { cache } from "react";
import { prisma } from "./db";
import { ApiError } from "./api";
import { SESSION_COOKIE, verifySession } from "./session";

/**
 * Current user, loaded from the DB on every request so that deactivation and
 * role changes take effect immediately (the JWT only carries the user id).
 */
export const getCurrentUser = cache(async () => {
  const store = await cookies();
  const session = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.sub },
    select: { id: true, name: true, email: true, role: true, department: true, active: true },
  });
  return user?.active ? user : null;
});

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in.");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "ADMIN") throw new ApiError(403, "FORBIDDEN", "Admins only.");
  return user;
}
