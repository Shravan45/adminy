import { prisma } from "@/lib/server/db";
import { ok, parseBody, route } from "@/lib/server/api";
import { requireAdmin, requireUser } from "@/lib/server/auth";
import { audit } from "@/lib/server/events";
import { getSettings } from "@/lib/server/bookings";
import { settingsSchema } from "@/lib/validation";

export const GET = route(async () => {
  await requireUser();
  return ok(await getSettings());
});

export const PATCH = route(async (req) => {
  const admin = await requireAdmin();
  const data = await parseBody(req, settingsSchema);
  await getSettings(); // ensure the row exists
  const settings = await prisma.settings.update({ where: { id: 1 }, data });
  await audit(prisma, admin.id, "settings.updated", "Settings", "1", data);
  return ok(settings);
});
