import { prisma } from "@/lib/server/db";
import { ok, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";

export const GET = route(async () => {
  const user = await requireUser();
  const notifications = await prisma.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return ok(notifications);
});

/** POST /api/notifications — mark all as read. */
export const POST = route(async () => {
  const user = await requireUser();
  const { count } = await prisma.notification.updateMany({ where: { userId: user.id, read: false }, data: { read: true } });
  return ok({ marked: count });
});
