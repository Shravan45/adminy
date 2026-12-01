import { prisma } from "@/lib/server/db";
import { ApiError, notFound, ok, parseBody, route } from "@/lib/server/api";
import { requireAdmin, requireUser } from "@/lib/server/auth";
import { audit, notify } from "@/lib/server/events";
import { ACTIVE_STATUSES, getSettings } from "@/lib/server/bookings";
import { updateResourceSchema } from "@/lib/validation";
import { formatDateTime } from "@/lib/time";

type Ctx = RouteContext<"/api/resources/[id]">;

export const GET = route<Ctx>(async (_req, ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const resource = await prisma.resource.findUnique({ where: { id } });
  if (!resource || (!resource.active && user.role !== "ADMIN")) throw notFound("Resource");
  return ok(resource);
});

export const PATCH = route<Ctx>(async (req, ctx) => {
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const data = await parseBody(req, updateResourceSchema);
  const existing = await prisma.resource.findUnique({ where: { id } });
  if (!existing) throw notFound("Resource");
  const merged = { ...existing, ...data };
  if (merged.openFrom >= merged.openUntil) throw new ApiError(400, "VALIDATION_ERROR", "Opening time must be before closing time.");
  if (merged.minDurationMins > merged.maxDurationMins) {
    throw new ApiError(400, "VALIDATION_ERROR", "Minimum duration must not exceed maximum.");
  }
  // Constraint changes apply to new bookings; existing bookings are honoured.
  const resource = await prisma.resource.update({ where: { id }, data });
  await audit(prisma, admin.id, "resource.updated", "Resource", id, data);
  return ok(resource);
});

/**
 * Archive (soft-delete) a resource: it disappears from booking, history and
 * analytics are kept, and upcoming bookings are cancelled with a notification.
 */
export const DELETE = route<Ctx>(async (_req, ctx) => {
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const result = await prisma.$transaction(async (tx) => {
    const resource = await tx.resource.findUnique({ where: { id } });
    if (!resource) throw notFound("Resource");
    await tx.resource.update({ where: { id }, data: { active: false } });
    const upcoming = await tx.booking.findMany({
      where: { resourceId: id, status: { in: [...ACTIVE_STATUSES] }, startsAt: { gt: new Date() } },
    });
    await tx.booking.updateMany({
      where: { id: { in: upcoming.map((b) => b.id) } },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    const tz = (await getSettings(tx)).timezone;
    for (const b of upcoming) {
      await notify(tx, b.userId, `${resource.name} has been retired, so your booking "${b.title}" on ${formatDateTime(b.startsAt, tz)} was cancelled.`);
    }
    await audit(tx, admin.id, "resource.archived", "Resource", id, { cancelledBookings: upcoming.length });
    return { archived: true, cancelledBookings: upcoming.length };
  });
  return ok(result);
});
