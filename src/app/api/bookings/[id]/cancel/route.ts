import { ok, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { cancelBooking } from "@/lib/server/bookings";

export const POST = route<RouteContext<"/api/bookings/[id]/cancel">>(async (_req, ctx) => {
  const user = await requireUser();
  return ok(await cancelBooking(user, (await ctx.params).id));
});
