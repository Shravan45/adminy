import { prisma } from "@/lib/server/db";
import { notFound, ok, parseBody, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { bookingInclude, updateBooking } from "@/lib/server/bookings";
import { updateBookingSchema } from "@/lib/validation";

type Ctx = RouteContext<"/api/bookings/[id]">;

export const GET = route<Ctx>(async (_req, ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });
  if (!booking || (booking.userId !== user.id && user.role !== "ADMIN")) throw notFound("Booking");
  return ok(booking);
});

/** Edit details or reschedule. Re-runs every booking rule. */
export const PATCH = route<Ctx>(async (req, ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  return ok(await updateBooking(user, id, await parseBody(req, updateBookingSchema)));
});
