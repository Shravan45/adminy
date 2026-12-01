import { ok, route } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/auth";
import { decideBooking } from "@/lib/server/bookings";
import { decisionSchema } from "@/lib/validation";

export const POST = route<RouteContext<"/api/bookings/[id]/approve">>(async (req, ctx) => {
  const admin = await requireAdmin();
  const body = await req.json().catch(() => ({})); // body is optional
  const { note } = decisionSchema.parse(body);
  return ok(await decideBooking(admin, (await ctx.params).id, "CONFIRMED", note));
});
