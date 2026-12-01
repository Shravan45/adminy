import type { Prisma } from "@prisma/client";
import { prisma } from "./db";

type Tx = Prisma.TransactionClient | typeof prisma;

export function audit(
  tx: Tx,
  actorId: string | null,
  action: string,
  entity: string,
  entityId: string,
  details?: Prisma.InputJsonValue,
) {
  return tx.auditEvent.create({ data: { actorId, action, entity, entityId, details } });
}

/**
 * Notify a user. Stored in-app; in production this is where an email / Slack
 * integration would be called (mocked here by logging).
 */
export async function notify(tx: Tx, userId: string, message: string) {
  console.info(`[notify] -> ${userId}: ${message}`);
  await tx.notification.create({ data: { userId, message } });
}
