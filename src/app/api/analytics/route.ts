import { prisma } from "@/lib/server/db";
import { ApiError, ok, parseQuery, route } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/auth";
import { getSettings } from "@/lib/server/bookings";
import { analyticsQuery } from "@/lib/validation";
import { computeAnalytics } from "@/lib/analytics";
import { addDays, eachDay, zonedToUtc } from "@/lib/time";

/** GET /api/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD — utilisation & usage (admins). */
export const GET = route(async (req) => {
  await requireAdmin();
  const { from, to } = parseQuery(req, analyticsQuery);
  if (from > to) throw new ApiError(400, "VALIDATION_ERROR", "`from` must be on or before `to`.");
  if (eachDay(from, to).length > 366) throw new ApiError(400, "VALIDATION_ERROR", "Range is limited to one year.");

  const { timezone } = await getSettings();
  const [resources, bookings] = await Promise.all([
    prisma.resource.findMany(),
    prisma.booking.findMany({
      where: {
        startsAt: { lt: zonedToUtc(addDays(to, 1), 0, timezone) },
        endsAt: { gt: zonedToUtc(from, 0, timezone) },
      },
      include: { user: { select: { name: true } } },
    }),
  ]);

  return ok(
    computeAnalytics({
      from,
      to,
      tz: timezone,
      now: new Date(),
      // Archived resources only show if they had bookings in the range.
      resources: resources.filter((r) => r.active || bookings.some((b) => b.resourceId === r.id)),
      bookings: bookings.map((b) => ({ ...b, userName: b.user.name })),
    }),
  );
});
