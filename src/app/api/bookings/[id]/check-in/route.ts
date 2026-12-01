import { ok, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { checkInBooking } from "@/lib/server/bookings";

export const POST = route<RouteContext<"/api/bookings/[id]/check-in">>(async (_req, ctx) => {
  const user = await requireUser();
  return ok(await checkInBooking(user, (await ctx.params).id));
});
