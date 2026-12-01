import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/server/db";
import { ApiError, ok, parseBody, parseQuery, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { bookingInclude, createBooking } from "@/lib/server/bookings";
import { createBookingSchema, listBookingsQuery } from "@/lib/validation";

/** GET /api/bookings?scope=mine|all&status=&resourceId=&userId=&from=&to= */
export const GET = route(async (req) => {
  const user = await requireUser();
  const q = parseQuery(req, listBookingsQuery);
  if (q.scope === "all" && user.role !== "ADMIN") throw new ApiError(403, "FORBIDDEN", "Admins only.");

  const where: Prisma.BookingWhereInput = {
    userId: q.scope === "mine" ? user.id : q.userId,
    status: q.status,
    resourceId: q.resourceId,
    endsAt: q.from ? { gt: q.from } : undefined,
    startsAt: q.to ? { lt: q.to } : undefined,
  };
  const bookings = await prisma.booking.findMany({
    where,
    include: bookingInclude,
    orderBy: { startsAt: q.from ? "asc" : "desc" },
    take: q.limit,
  });
  return ok(bookings);
});

/** POST /api/bookings — 201 created | 409 conflict | 422 rule violation */
export const POST = route(async (req) => {
  const user = await requireUser();
  const input = await parseBody(req, createBookingSchema);
  return ok(await createBooking(user, input), 201);
});
