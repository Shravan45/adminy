import bcrypt from "bcryptjs";
import { prisma } from "@/lib/server/db";
import { ok, parseBody, route } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/events";
import { createUserSchema } from "@/lib/validation";
import { userSelect } from "@/lib/server/users";

export const GET = route(async () => {
  await requireAdmin();
  const users = await prisma.user.findMany({
    select: { ...userSelect, _count: { select: { bookings: true } } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  return ok(users);
});

export const POST = route(async (req) => {
  const admin = await requireAdmin();
  const { password, ...data } = await parseBody(req, createUserSchema);
  const user = await prisma.user.create({
    data: { ...data, passwordHash: await bcrypt.hash(password, 10) },
    select: userSelect,
  });
  await audit(prisma, admin.id, "user.created", "User", user.id, { email: user.email, role: user.role });
  return ok(user, 201);
});
