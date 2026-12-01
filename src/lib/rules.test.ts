import { describe, expect, it } from "vitest";
import { checkBooking, hasConflict, maxOverlap, type ResourcePolicy, type RuleContext } from "./rules";
import { localParts, zonedToUtc } from "./time";

const TZ = "Europe/London";
// Monday 7 Dec 2026, 09:00 London (GMT, so UTC == local)
const NOW = new Date("2026-12-07T09:00:00Z");
const at = (iso: string) => new Date(iso);

const room: ResourcePolicy = {
  name: "Room A",
  active: true,
  capacity: 6,
  openFrom: 8 * 60,
  openUntil: 18 * 60,
  openDays: [1, 2, 3, 4, 5],
  minDurationMins: 15,
  maxDurationMins: 240,
  minNoticeMins: 0,
  maxAdvanceDays: 30,
  bufferMins: 0,
  concurrency: 1,
  allowedDepartments: [],
};

function ctx(overrides: Partial<RuleContext> = {}, resource: Partial<ResourcePolicy> = {}): RuleContext {
  return {
    resource: { ...room, ...resource },
    org: { timezone: TZ, maxActiveBookingsPerUser: 5, maxHoursPerUserPerWeek: 10 },
    user: { role: "USER", department: "Engineering" },
    now: NOW,
    existing: [],
    userActiveCount: 0,
    userWeekMinutes: 0,
    ...overrides,
  };
}

const codes = (req: Parameters<typeof checkBooking>[0], c: RuleContext) => checkBooking(req, c).map((v) => v.code);

describe("checkBooking", () => {
  const slot = { startsAt: at("2026-12-07T10:00:00Z"), endsAt: at("2026-12-07T11:00:00Z") };

  it("accepts a valid booking", () => {
    expect(codes(slot, ctx())).toEqual([]);
  });

  it("rejects end before start", () => {
    expect(codes({ startsAt: slot.endsAt, endsAt: slot.startsAt }, ctx())).toEqual(["INVALID_RANGE"]);
  });

  it("rejects past bookings", () => {
    expect(codes({ startsAt: at("2026-12-07T08:00:00Z"), endsAt: at("2026-12-07T08:30:00Z") }, ctx())).toContain("IN_PAST");
  });

  it("enforces notice period", () => {
    expect(codes(slot, ctx({}, { minNoticeMins: 24 * 60 }))).toContain("NOTICE");
  });

  it("enforces booking window", () => {
    const far = { startsAt: at("2027-02-01T10:00:00Z"), endsAt: at("2027-02-01T11:00:00Z") };
    expect(codes(far, ctx())).toContain("TOO_FAR_AHEAD");
  });

  it("enforces min and max duration", () => {
    expect(codes({ startsAt: slot.startsAt, endsAt: at("2026-12-07T10:10:00Z") }, ctx())).toContain("TOO_SHORT");
    expect(codes({ startsAt: slot.startsAt, endsAt: at("2026-12-07T15:00:00Z") }, ctx())).toContain("TOO_LONG");
  });

  it("enforces opening hours and days", () => {
    expect(codes({ startsAt: at("2026-12-07T17:30:00Z"), endsAt: at("2026-12-07T18:30:00Z") }, ctx())).toContain(
      "OUTSIDE_HOURS",
    );
    // Saturday
    expect(codes({ startsAt: at("2026-12-12T10:00:00Z"), endsAt: at("2026-12-12T11:00:00Z") }, ctx())).toContain(
      "CLOSED_DAY",
    );
  });

  it("allows ending exactly at closing time", () => {
    expect(codes({ startsAt: at("2026-12-07T17:00:00Z"), endsAt: at("2026-12-07T18:00:00Z") }, ctx())).toEqual([]);
  });

  it("allows multi-day bookings on 24h resources", () => {
    const car = { openFrom: 0, openUntil: 1440, openDays: [0, 1, 2, 3, 4, 5, 6], maxDurationMins: 3 * 1440 };
    const trip = { startsAt: at("2026-12-07T10:00:00Z"), endsAt: at("2026-12-09T10:00:00Z") };
    expect(codes(trip, ctx({ org: { timezone: TZ, maxActiveBookingsPerUser: 5, maxHoursPerUserPerWeek: 100 } }, car))).toEqual([]);
  });

  it("checks capacity against attendees", () => {
    expect(codes({ ...slot, attendees: 8 }, ctx())).toContain("OVER_CAPACITY");
  });

  it("restricts by department, but not for admins", () => {
    expect(codes(slot, ctx({}, { allowedDepartments: ["Sales"] }))).toContain("DEPARTMENT");
    expect(codes(slot, ctx({ user: { role: "ADMIN", department: null } }, { allowedDepartments: ["Sales"] }))).toEqual([]);
  });

  it("enforces per-user quotas for non-admins", () => {
    expect(codes(slot, ctx({ userActiveCount: 5 }))).toContain("USER_ACTIVE_LIMIT");
    expect(codes(slot, ctx({ userWeekMinutes: 9.5 * 60 }))).toContain("USER_WEEKLY_HOURS");
    expect(codes(slot, ctx({ userActiveCount: 5, user: { role: "ADMIN", department: null } }))).toEqual([]);
  });

  it("detects double bookings", () => {
    const existing = [{ startsAt: at("2026-12-07T10:30:00Z"), endsAt: at("2026-12-07T11:30:00Z") }];
    expect(codes(slot, ctx({ existing }))).toContain("CONFLICT");
  });
});

describe("hasConflict", () => {
  const req = { startsAt: at("2026-12-07T10:00:00Z"), endsAt: at("2026-12-07T11:00:00Z") };

  it("allows back-to-back bookings", () => {
    const before = { startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z") };
    const after = { startsAt: at("2026-12-07T11:00:00Z"), endsAt: at("2026-12-07T12:00:00Z") };
    expect(hasConflict(req, [before, after], 0, 1)).toBe(false);
  });

  it("applies buffer time on both sides", () => {
    const before = { startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z") };
    const after = { startsAt: at("2026-12-07T11:10:00Z"), endsAt: at("2026-12-07T12:00:00Z") };
    expect(hasConflict(req, [before], 15, 1)).toBe(true);
    expect(hasConflict(req, [after], 15, 1)).toBe(true);
    expect(hasConflict(req, [after], 10, 1)).toBe(false);
  });

  it("allows up to `concurrency` simultaneous bookings", () => {
    const a = { startsAt: at("2026-12-07T10:00:00Z"), endsAt: at("2026-12-07T10:30:00Z") };
    const b = { startsAt: at("2026-12-07T10:30:00Z"), endsAt: at("2026-12-07T11:00:00Z") };
    // a and b never overlap each other, so with capacity 2 there's room for one more
    expect(hasConflict(req, [a, b], 0, 2)).toBe(false);
    const c = { startsAt: at("2026-12-07T10:15:00Z"), endsAt: at("2026-12-07T10:45:00Z") };
    expect(hasConflict(req, [a, b, c], 0, 2)).toBe(true);
  });
});

describe("maxOverlap", () => {
  it("counts peak concurrency", () => {
    const i = (s: number, e: number) => ({ startsAt: new Date(s), endsAt: new Date(e) });
    expect(maxOverlap([i(0, 10), i(5, 15), i(10, 20)])).toBe(2);
    expect(maxOverlap([])).toBe(0);
  });
});

describe("time helpers", () => {
  it("converts wall-clock time across DST", () => {
    // London is UTC+1 in summer
    expect(zonedToUtc("2026-07-01", 9 * 60, TZ).toISOString()).toBe("2026-07-01T08:00:00.000Z");
    expect(zonedToUtc("2026-12-01", 9 * 60, TZ).toISOString()).toBe("2026-12-01T09:00:00.000Z");
    expect(zonedToUtc("2026-07-01", 9 * 60, "America/New_York").toISOString()).toBe("2026-07-01T13:00:00.000Z");
  });

  it("reads local parts", () => {
    expect(localParts(new Date("2026-07-01T23:30:00Z"), TZ)).toEqual({ date: "2026-07-02", weekday: 4, minutes: 30 });
  });
});
