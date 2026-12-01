// Booking rule engine — pure functions, no database access.
//
// Every constraint lives here so it can be unit-tested in isolation and so the
// same checks power: creating bookings, rescheduling, the availability grid
// and the AI assistant's suggestions. To add a new rule, add a check below
// and a test in rules.test.ts.

import { localParts, addDays, DAY_NAMES, formatHm } from "./time";

export type ResourcePolicy = {
  name: string;
  active: boolean;
  capacity: number | null;
  openFrom: number;
  openUntil: number;
  openDays: number[];
  minDurationMins: number;
  maxDurationMins: number;
  minNoticeMins: number;
  maxAdvanceDays: number;
  bufferMins: number;
  concurrency: number;
  allowedDepartments: string[];
};

export type OrgPolicy = {
  timezone: string;
  maxActiveBookingsPerUser: number;
  maxHoursPerUserPerWeek: number;
};

export type Interval = { startsAt: Date; endsAt: Date };

export type RuleContext = {
  resource: ResourcePolicy;
  org: OrgPolicy;
  user: { role: "ADMIN" | "USER"; department: string | null };
  now: Date;
  /** Active (pending/confirmed) bookings on this resource near the requested slot, excluding the one being edited. */
  existing: Interval[];
  /** User's upcoming active bookings, excluding the one being edited. */
  userActiveCount: number;
  /** Minutes the user already has booked in the ISO week of the request, excluding the one being edited. */
  userWeekMinutes: number;
};

export type ViolationCode =
  | "INVALID_RANGE"
  | "RESOURCE_INACTIVE"
  | "IN_PAST"
  | "TOO_SHORT"
  | "TOO_LONG"
  | "NOTICE"
  | "TOO_FAR_AHEAD"
  | "CLOSED_DAY"
  | "OUTSIDE_HOURS"
  | "OVER_CAPACITY"
  | "DEPARTMENT"
  | "USER_ACTIVE_LIMIT"
  | "USER_WEEKLY_HOURS"
  | "CONFLICT";

export type Violation = { code: ViolationCode; message: string };

const minutesBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60000;

/** Max number of intervals overlapping at any instant (sweep line). */
export function maxOverlap(intervals: Interval[]): number {
  const events: [number, number][] = [];
  for (const i of intervals) {
    events.push([i.startsAt.getTime(), 1], [i.endsAt.getTime(), -1]);
  }
  // Ends sort before starts at the same instant: back-to-back is not an overlap.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0;
  let max = 0;
  for (const [, delta] of events) {
    cur += delta;
    max = Math.max(max, cur);
  }
  return max;
}

/**
 * Would adding `request` exceed the resource's concurrency, once each booking
 * is padded with the buffer time?
 */
export function hasConflict(request: Interval, existing: Interval[], bufferMins: number, concurrency: number) {
  const pad = bufferMins * 60000;
  const padded = (i: Interval): Interval => ({ startsAt: i.startsAt, endsAt: new Date(i.endsAt.getTime() + pad) });
  const req = padded(request);
  const overlapping = existing.map(padded).filter((e) => e.startsAt < req.endsAt && e.endsAt > req.startsAt);
  if (overlapping.length < concurrency) return false;
  // Only the window covered by the request matters.
  const clipped = overlapping.map((e) => ({
    startsAt: new Date(Math.max(e.startsAt.getTime(), req.startsAt.getTime())),
    endsAt: new Date(Math.min(e.endsAt.getTime(), req.endsAt.getTime())),
  }));
  return maxOverlap(clipped) + 1 > concurrency;
}

export function checkBooking(
  request: Interval & { attendees?: number | null },
  ctx: RuleContext,
): Violation[] {
  const { resource: r, org, user, now } = ctx;
  const v: Violation[] = [];
  const isAdmin = user.role === "ADMIN";
  const duration = minutesBetween(request.startsAt, request.endsAt);

  if (!(duration > 0)) {
    return [{ code: "INVALID_RANGE", message: "End time must be after start time." }];
  }
  if (!r.active) v.push({ code: "RESOURCE_INACTIVE", message: `${r.name} is no longer available for booking.` });

  // --- Timing rules ---
  if (request.startsAt < now) {
    v.push({ code: "IN_PAST", message: "Bookings cannot start in the past." });
  } else if (minutesBetween(now, request.startsAt) < r.minNoticeMins) {
    v.push({ code: "NOTICE", message: `${r.name} must be booked at least ${humanMins(r.minNoticeMins)} in advance.` });
  }
  if (minutesBetween(now, request.startsAt) > r.maxAdvanceDays * 1440) {
    v.push({ code: "TOO_FAR_AHEAD", message: `${r.name} can only be booked up to ${r.maxAdvanceDays} days ahead.` });
  }
  if (duration < r.minDurationMins) {
    v.push({ code: "TOO_SHORT", message: `Minimum booking length is ${humanMins(r.minDurationMins)}.` });
  }
  if (duration > r.maxDurationMins) {
    v.push({ code: "TOO_LONG", message: `Maximum booking length is ${humanMins(r.maxDurationMins)}.` });
  }

  // --- Opening hours (org timezone) ---
  const start = localParts(request.startsAt, org.timezone);
  const end = localParts(request.endsAt, org.timezone);
  // A 24h resource (e.g. a pool car) may span several days; others must start and end on the same local day.
  const allDay = r.openFrom === 0 && r.openUntil >= 1440;
  const endsAtMidnight = end.minutes === 0 && end.date === addDays(start.date, 1);
  const endMinutes = end.date === start.date ? end.minutes : endsAtMidnight ? 1440 : Infinity;
  const endDayClosed = !endsAtMidnight && end.date !== start.date && !r.openDays.includes(end.weekday);

  if (!r.openDays.includes(start.weekday) || (allDay && endDayClosed)) {
    const days = r.openDays.map((d) => DAY_NAMES[d]).join(", ") || "no days";
    v.push({ code: "CLOSED_DAY", message: `${r.name} can only be booked on ${days}.` });
  } else if (!allDay && (start.minutes < r.openFrom || endMinutes > r.openUntil)) {
    v.push({
      code: "OUTSIDE_HOURS",
      message: `${r.name} is available ${formatHm(r.openFrom)}–${formatHm(r.openUntil)} (${org.timezone}).`,
    });
  }

  // --- Who / how many ---
  if (r.capacity != null && request.attendees != null && request.attendees > r.capacity) {
    v.push({ code: "OVER_CAPACITY", message: `${r.name} holds at most ${r.capacity}.` });
  }
  if (!isAdmin && r.allowedDepartments.length > 0 && !r.allowedDepartments.includes(user.department ?? "")) {
    v.push({
      code: "DEPARTMENT",
      message: `${r.name} is reserved for ${r.allowedDepartments.join(", ")}.`,
    });
  }

  // --- Fair-use quotas (admins exempt) ---
  if (!isAdmin) {
    if (ctx.userActiveCount + 1 > org.maxActiveBookingsPerUser) {
      v.push({
        code: "USER_ACTIVE_LIMIT",
        message: `You already have ${ctx.userActiveCount} upcoming bookings (limit ${org.maxActiveBookingsPerUser}).`,
      });
    }
    if (ctx.userWeekMinutes + duration > org.maxHoursPerUserPerWeek * 60) {
      v.push({
        code: "USER_WEEKLY_HOURS",
        message: `This would take you over the ${org.maxHoursPerUserPerWeek}h weekly booking limit.`,
      });
    }
  }

  // --- Double booking ---
  if (hasConflict(request, ctx.existing, r.bufferMins, r.concurrency)) {
    v.push({
      code: "CONFLICT",
      message:
        r.bufferMins > 0
          ? `${r.name} is already booked at that time (including ${r.bufferMins} min turnaround).`
          : `${r.name} is already booked at that time.`,
    });
  }

  return v;
}

export function humanMins(m: number) {
  if (m % 1440 === 0 && m >= 1440) return `${m / 1440} day${m === 1440 ? "" : "s"}`;
  if (m % 60 === 0 && m >= 60) return `${m / 60} hour${m === 60 ? "" : "s"}`;
  return `${m} min`;
}
