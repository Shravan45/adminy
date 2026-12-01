import { ok, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";

export const GET = route(async () => ok(await requireUser()));
