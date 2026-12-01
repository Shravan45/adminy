import bcrypt from "bcryptjs";
import { prisma } from "@/lib/server/db";
import { ApiError, notFound, ok, parseBody, route } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/events";
import { updateUserSchema } from "@/lib/validation";
import { userSelect } from "@/lib/server/users";

export const PATCH = route<RouteContext<"/api/users/[id]">>(async (req, ctx) => {
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const { password, ...data } = await parseBody(req, updateUserSchema);
  if (id === admin.id && (data.active === false || data.role === "USER")) {
    throw new ApiError(409, "SELF_LOCKOUT", "You can't deactivate or demote your own account.");
  }
  if (!(await prisma.user.findUnique({ where: { id } }))) throw notFound("User");
  const user = await prisma.user.update({
    where: { id },
    data: { ...data, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) },
    select: userSelect,
  });
  await audit(prisma, admin.id, "user.updated", "User", id, { ...data, passwordReset: !!password });
  return ok(user);
});
