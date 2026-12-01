import { ok, parseBody, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { runAssistant } from "@/lib/server/assistant";
import { assistantSchema } from "@/lib/validation";

/** POST /api/assistant { message } -> { reply, intent, suggestions[] }. Never books by itself. */
export const POST = route(async (req) => {
  const user = await requireUser();
  const { message } = await parseBody(req, assistantSchema);
  return ok(await runAssistant(user, message));
});
