import { prisma } from "@/lib/server/db";
import { ok, parseBody, parseQuery, route } from "@/lib/server/api";
import { requireAdmin, requireUser } from "@/lib/server/auth";
import { audit } from "@/lib/server/events";
import { createResourceSchema, listResourcesQuery } from "@/lib/validation";

export const GET = route(async (req) => {
  const user = await requireUser();
  const q = parseQuery(req, listResourcesQuery);
  const resources = await prisma.resource.findMany({
    where: {
      type: q.type,
      capacity: q.minCapacity ? { gte: q.minCapacity } : undefined,
      // Only admins can see archived resources.
      active: q.includeInactive === "true" && user.role === "ADMIN" ? undefined : true,
    },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });
  return ok(resources);
});

export const POST = route(async (req) => {
  const admin = await requireAdmin();
  const data = await parseBody(req, createResourceSchema);
  const resource = await prisma.resource.create({ data });
  await audit(prisma, admin.id, "resource.created", "Resource", resource.id, { name: resource.name });
  return ok(resource, 201);
});
