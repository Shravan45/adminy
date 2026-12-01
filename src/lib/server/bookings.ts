import type { Booking, Prisma, Resource } from "@prisma/client";
import { prisma } from "./db";
import { ApiError, notFound } from "./api";
import { audit, notify } from "./events";
import type { CurrentUser } from "./auth";
import { checkBooking, type Interval, type Violation } from "../rules";
import { addDays, formatDateTime, localParts, zonedToUtc } from "../time";

type Tx = Prisma.TransactionClient;

export const ACTIVE_STATUSES = ["PENDING", "CONFIRMED"] as const;

/** Check-in opens this many minutes before the start. */
export const CHECKIN_EARLY_MINS = 10;

export async function getSettings(tx: Tx | typeof prisma = prisma) {
  return (
    (await tx.settings.findUnique({ where: { id: 1 } })) ??
    (await tx.settings.create({ data: { id: 1 } }))
  );
}

/** Monday 00:00 → next Monday 00:00 (org timezone) around `d`. */
export function weekRange(d: Date, tz: string) {
  const { date, weekday } = localParts(d, tz);
  const monday = addDays(date, -((weekday + 6) % 7));
  return { start: zonedToUtc(monday, 0, tz), end: zonedToUtc(addDays(monday, 7), 0, tz) };
}

/**
 * Run the rule engine for a proposed booking. Loads everything the rules need:
 * neighbouring bookings on the resource and the user's quota usage.
 */
export async function evaluateBooking(
  tx: Tx | typeof prisma,
  args: {
    resource: Resource;
    user: Pick<CurrentUser, "id" | "role" | "department">;
    interval: Interval;
    attendees?: number | null;
    excludeBookingId?: string;
    now?: Date;
  },
): Promise<Violation[]> {
  const { resource, user, interval } = args;
  const now = args.now ?? new Date();
  const settings = await getSettings(tx);
  const pad = resource.bufferMins * 60000;
  const exclude = args.excludeBookingId ? { id: { not: args.excludeBookingId } } : {};
  const week = weekRange(interval.startsAt, settings.timezone);

  const [existing, userActiveCount, userWeek] = await Promise.all([
    tx.booking.findMany({
      where: {
        resourceId: resource.id,
        status: { in: [...ACTIVE_STATUSES] },
        startsAt: { lt: new Date(interval.endsAt.getTime() + pad) },
        endsAt: { gt: new Date(interval.startsAt.getTime() - pad) },
        ...exclude,
      },
      select: { startsAt: true, endsAt: true },
    }),
    tx.booking.count({
      where: { userId: user.id, status: { in: [...ACTIVE_STATUSES] }, endsAt: { gt: now }, ...exclude },
    }),
    tx.booking.findMany({
      where: {
        userId: user.id,
        status: { in: [...ACTIVE_STATUSES] },
        startsAt: { lt: week.end },
        endsAt: { gt: week.start },
        ...exclude,
      },
      select: { startsAt: true, endsAt: true },
    }),
  ]);

  const userWeekMinutes = userWeek.reduce((sum, b) => {
    const s = Math.max(b.startsAt.getTime(), week.start.getTime());
    const e = Math.min(b.endsAt.getTime(), week.end.getTime());
    return sum + Math.max(0, e - s) / 60000;
  }, 0);

  return checkBooking(
    { ...interval, attendees: args.attendees },
    {
      resource,
      org: settings,
      user: { role: user.role, department: user.department },
      now,
      existing,
      userActiveCount,
      userWeekMinutes,
    },
  );
}

function throwViolations(violations: Violation[]) {
  if (violations.length === 0) return;
  const conflict = violations.some((v) => v.code === "CONFLICT");
  throw new ApiError(
    conflict ? 409 : 422,
    conflict ? "CONFLICT" : "BOOKING_RULES_VIOLATED",
    violations.map((v) => v.message).join(" "),
    { violations },
  );
}

/**
 * Serialise all booking writes for a resource by taking a row lock on it.
 * Two concurrent requests for the same slot queue here; the second one sees
 * the first booking and gets a 409 instead of creating a double booking.
 */
async function lockResource(tx: Tx, resourceId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Resource" WHERE id = ${resourceId} FOR UPDATE`;
  if (rows.length === 0) throw notFound("Resource");
  return tx.resource.findUniqueOrThrow({ where: { id: resourceId } });
}

export const bookingInclude = {
  resource: { select: { id: true, name: true, type: true, location: true } },
  user: { select: { id: true, name: true, email: true, department: true } },
} satisfies Prisma.BookingInclude;

export async function createBooking(
  user: CurrentUser,
  input: { resourceId: string; title: string; notes?: string | null; attendees?: number | null; startsAt: Date; endsAt: Date },
) {
  return prisma.$transaction(async (tx) => {
    const resource = await lockResource(tx, input.resourceId);
    throwViolations(
      await evaluateBooking(tx, {
        resource,
        user,
        interval: { startsAt: input.startsAt, endsAt: input.endsAt },
        attendees: input.attendees,
      }),
    );
    const needsApproval = resource.requiresApproval && user.role !== "ADMIN";
    const booking = await tx.booking.create({
      data: { ...input, userId: user.id, status: needsApproval ? "PENDING" : "CONFIRMED" },
      include: bookingInclude,
    });
    await audit(tx, user.id, "booking.created", "Booking", booking.id, { status: booking.status });
    return booking;
  });
}

async function loadOwnedBooking(tx: Tx, user: CurrentUser, id: string) {
  const booking = await tx.booking.findUnique({ where: { id } });
  // Hide existence of other people's bookings from non-admins.
  if (!booking || (booking.userId !== user.id && user.role !== "ADMIN")) throw notFound("Booking");
  return booking;
}

const isActive = (b: Booking) => (ACTIVE_STATUSES as readonly string[]).includes(b.status);

export async function updateBooking(
  user: CurrentUser,
  id: string,
  input: { title?: string; notes?: string | null; attendees?: number | null; startsAt?: Date; endsAt?: Date },
) {
  return prisma.$transaction(async (tx) => {
    const current = await loadOwnedBooking(tx, user, id);
    if (!isActive(current)) throw new ApiError(409, "INVALID_STATE", `A ${current.status.toLowerCase()} booking cannot be changed.`);
    if (current.startsAt <= new Date()) throw new ApiError(409, "INVALID_STATE", "Bookings that have started cannot be changed.");

    const resource = await lockResource(tx, current.resourceId);
    const startsAt = input.startsAt ?? current.startsAt;
    const endsAt = input.endsAt ?? current.endsAt;
    const timesChanged = startsAt.getTime() !== current.startsAt.getTime() || endsAt.getTime() !== current.endsAt.getTime();
    const attendees = input.attendees === undefined ? current.attendees : input.attendees;

    const owner = await tx.user.findUniqueOrThrow({ where: { id: current.userId } });
    throwViolations(
      await evaluateBooking(tx, {
        resource,
        user: owner, // quotas & department rules apply to the booking's owner
        interval: { startsAt, endsAt },
        attendees,
        excludeBookingId: id,
      }),
    );

    // Moving an approved booking on an approval-gated resource needs re-approval.
    const status =
      timesChanged && resource.requiresApproval && user.role !== "ADMIN" ? "PENDING" : current.status;

    const booking = await tx.booking.update({
      where: { id },
      data: { ...input, status },
      include: bookingInclude,
    });
    await audit(tx, user.id, "booking.updated", "Booking", id, { timesChanged, status });
    return booking;
  });
}

export async function cancelBooking(user: CurrentUser, id: string) {
  return prisma.$transaction(async (tx) => {
    const current = await loadOwnedBooking(tx, user, id);
    if (!isActive(current)) throw new ApiError(409, "INVALID_STATE", `Booking is already ${current.status.toLowerCase()}.`);
    if (current.endsAt <= new Date()) throw new ApiError(409, "INVALID_STATE", "Past bookings cannot be cancelled.");
    const booking = await tx.booking.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date() },
      include: bookingInclude,
    });
    await audit(tx, user.id, "booking.cancelled", "Booking", id);
    if (current.userId !== user.id) {
      const tz = (await getSettings(tx)).timezone;
      await notify(
        tx,
        current.userId,
        `Your booking "${current.title}" (${booking.resource.name}, ${formatDateTime(current.startsAt, tz)}) was cancelled by ${user.name}.`,
      );
    }
    return booking;
  });
}

export async function decideBooking(admin: CurrentUser, id: string, decision: "CONFIRMED" | "REJECTED", note?: string) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.booking.findUnique({ where: { id } });
    if (!current) throw notFound("Booking");
    if (current.status !== "PENDING") throw new ApiError(409, "INVALID_STATE", "Only pending bookings can be approved or rejected.");
    const booking = await tx.booking.update({
      where: { id },
      data: { status: decision, decidedById: admin.id, decidedAt: new Date(), decisionNote: note },
      include: bookingInclude,
    });
    await audit(tx, admin.id, decision === "CONFIRMED" ? "booking.approved" : "booking.rejected", "Booking", id, { note });
    const tz = (await getSettings(tx)).timezone;
    await notify(
      tx,
      current.userId,
      `Your booking "${current.title}" (${booking.resource.name}, ${formatDateTime(current.startsAt, tz)}) was ${
        decision === "CONFIRMED" ? "approved" : "rejected"
      }${note ? `: ${note}` : "."}`,
    );
    return booking;
  });
}

export async function checkInBooking(user: CurrentUser, id: string) {
  return prisma.$transaction(async (tx) => {
    const current = await loadOwnedBooking(tx, user, id);
    const now = Date.now();
    if (current.status !== "CONFIRMED") throw new ApiError(409, "INVALID_STATE", "Only confirmed bookings can be checked in.");
    if (current.checkedInAt) throw new ApiError(409, "INVALID_STATE", "Already checked in.");
    if (now < current.startsAt.getTime() - CHECKIN_EARLY_MINS * 60000 || now > current.endsAt.getTime()) {
      throw new ApiError(409, "INVALID_STATE", `Check-in opens ${CHECKIN_EARLY_MINS} minutes before the start time.`);
    }
    return tx.booking.update({ where: { id }, data: { checkedInAt: new Date() }, include: bookingInclude });
  });
}
