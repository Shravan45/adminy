import { prisma } from "@/lib/server/db";
import { ok, parseQuery, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { ACTIVE_STATUSES, getSettings } from "@/lib/server/bookings";
import { availabilityQuery } from "@/lib/validation";
import { addDays, zonedToUtc } from "@/lib/time";

/**
 * GET /api/availability?date=YYYY-MM-DD&type=ROOM&minCapacity=4
 * Resources plus their busy blocks for one day (org timezone) — powers the booking grid.
 */
export const GET = route(async (req) => {
  const user = await requireUser();
  const q = parseQuery(req, availabilityQuery);
  const { timezone } = await getSettings();
  const dayStart = zonedToUtc(q.date, 0, timezone);
  const dayEnd = zonedToUtc(addDays(q.date, 1), 0, timezone);

  const resources = await prisma.resource.findMany({
    where: { active: true, type: q.type, capacity: q.minCapacity ? { gte: q.minCapacity } : undefined },
    orderBy: [{ type: "asc" }, { name: "asc" }],
    include: {
      bookings: {
        where: { status: { in: [...ACTIVE_STATUSES] }, startsAt: { lt: dayEnd }, endsAt: { gt: dayStart } },
        orderBy: { startsAt: "asc" },
        select: {
          id: true,
          title: true,
          startsAt: true,
          endsAt: true,
          status: true,
          userId: true,
          user: { select: { name: true } },
        },
      },
    },
  });

  return ok({
    date: q.date,
    timezone,
    resources: resources.map(({ bookings, ...r }) => ({
      ...r,
      busy: bookings.map((b) => {
        // Colleagues see who has a resource, but not the meeting title.
        const visible = user.role === "ADMIN" || b.userId === user.id;
        return {
          id: visible ? b.id : null,
          title: visible ? b.title : "Booked",
          bookedBy: b.user.name,
          mine: b.userId === user.id,
          status: b.status,
          startsAt: b.startsAt,
          endsAt: b.endsAt,
        };
      }),
    })),
  });
});
