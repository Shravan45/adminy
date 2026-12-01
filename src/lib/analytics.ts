// Utilisation analytics — pure computation over bookings, so it is easy to test.
import { eachDay, localParts, weekdayOf, zonedToUtc, addDays } from "./time";

type ResourceLike = {
  id: string;
  name: string;
  type: string;
  active: boolean;
  openFrom: number;
  openUntil: number;
  openDays: number[];
  concurrency: number;
};

type BookingLike = {
  resourceId: string;
  userId: string;
  userName: string;
  status: "PENDING" | "CONFIRMED" | "REJECTED" | "CANCELLED";
  startsAt: Date;
  endsAt: Date;
  createdAt: Date;
  checkedInAt: Date | null;
};

export function computeAnalytics(args: {
  from: string; // YYYY-MM-DD inclusive
  to: string; // YYYY-MM-DD inclusive
  tz: string;
  now: Date;
  resources: ResourceLike[];
  bookings: BookingLike[];
}) {
  const { from, to, tz, now, resources, bookings } = args;
  const rangeStart = zonedToUtc(from, 0, tz).getTime();
  const rangeEnd = zonedToUtc(addDays(to, 1), 0, tz).getTime();
  const days = eachDay(from, to);
  const clip = (b: BookingLike) =>
    Math.max(0, Math.min(b.endsAt.getTime(), rangeEnd) - Math.max(b.startsAt.getTime(), rangeStart)) / 60000;

  const confirmed = bookings.filter((b) => b.status === "CONFIRMED");

  const perResource = resources.map((r) => {
    const openMinutesPerDay = Math.max(0, Math.min(r.openUntil, 1440) - r.openFrom);
    const availableMinutes =
      days.filter((d) => r.openDays.includes(weekdayOf(d))).length * openMinutesPerDay * r.concurrency;
    const mine = bookings.filter((b) => b.resourceId === r.id);
    const bookedMinutes = mine.filter((b) => b.status === "CONFIRMED").reduce((s, b) => s + clip(b), 0);
    const finished = mine.filter((b) => b.status === "CONFIRMED" && b.endsAt < now);
    return {
      id: r.id,
      name: r.name,
      type: r.type,
      active: r.active,
      bookings: mine.filter((b) => b.status === "CONFIRMED" || b.status === "PENDING").length,
      cancelled: mine.filter((b) => b.status === "CANCELLED").length,
      noShows: finished.filter((b) => !b.checkedInAt).length,
      finished: finished.length,
      bookedHours: round(bookedMinutes / 60),
      availableHours: round(availableMinutes / 60),
      utilisation: availableMinutes > 0 ? round(Math.min(1, bookedMinutes / availableMinutes), 3) : 0,
    };
  });

  const byType = Object.values(
    perResource.reduce<Record<string, { type: string; bookedHours: number; availableHours: number; bookings: number }>>(
      (acc, r) => {
        const t = (acc[r.type] ??= { type: r.type, bookedHours: 0, availableHours: 0, bookings: 0 });
        t.bookedHours += r.bookedHours;
        t.availableHours += r.availableHours;
        t.bookings += r.bookings;
        return acc;
      },
      {},
    ),
  ).map((t) => ({
    ...t,
    bookedHours: round(t.bookedHours),
    availableHours: round(t.availableHours),
    utilisation: t.availableHours > 0 ? round(Math.min(1, t.bookedHours / t.availableHours), 3) : 0,
  }));

  // Booked minutes per weekday x hour — shows peak times (e.g. "Tue 10:00 is always full").
  const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  for (const b of confirmed) {
    for (let t = Math.max(b.startsAt.getTime(), rangeStart); t < Math.min(b.endsAt.getTime(), rangeEnd); t += 15 * 60000) {
      const p = localParts(new Date(t), tz);
      heatmap[p.weekday][Math.floor(p.minutes / 60)] += 15;
    }
  }

  const daily = days.map((d) => {
    const s = zonedToUtc(d, 0, tz).getTime();
    const e = zonedToUtc(addDays(d, 1), 0, tz).getTime();
    const mins = confirmed.reduce(
      (sum, b) => sum + Math.max(0, Math.min(b.endsAt.getTime(), e) - Math.max(b.startsAt.getTime(), s)) / 60000,
      0,
    );
    return { date: d, bookedHours: round(mins / 60) };
  });

  const users = new Map<string, { userId: string; name: string; bookings: number; hours: number }>();
  for (const b of confirmed) {
    const u = users.get(b.userId) ?? { userId: b.userId, name: b.userName, bookings: 0, hours: 0 };
    u.bookings += 1;
    u.hours += clip(b) / 60;
    users.set(b.userId, u);
  }
  const topUsers = [...users.values()]
    .sort((a, b) => b.hours - a.hours)
    .slice(0, 5)
    .map((u) => ({ ...u, hours: round(u.hours) }));

  const finished = perResource.reduce((s, r) => s + r.finished, 0);
  const noShows = perResource.reduce((s, r) => s + r.noShows, 0);
  const totalBooked = perResource.reduce((s, r) => s + r.bookedHours, 0);
  const totalAvailable = perResource.reduce((s, r) => s + r.availableHours, 0);
  const all = bookings.length;

  return {
    range: { from, to, timezone: tz },
    totals: {
      bookings: confirmed.length,
      pending: bookings.filter((b) => b.status === "PENDING").length,
      bookedHours: round(totalBooked),
      utilisation: totalAvailable > 0 ? round(totalBooked / totalAvailable, 3) : 0,
      cancellationRate: all > 0 ? round(bookings.filter((b) => b.status === "CANCELLED").length / all, 3) : 0,
      noShowRate: finished > 0 ? round(noShows / finished, 3) : 0,
      avgLeadTimeHours: confirmed.length
        ? round(confirmed.reduce((s, b) => s + (b.startsAt.getTime() - b.createdAt.getTime()), 0) / confirmed.length / 3600000)
        : 0,
    },
    perResource: perResource.sort((a, b) => b.utilisation - a.utilisation),
    byType,
    heatmap,
    daily,
    topUsers,
  };
}

const round = (n: number, dp = 1) => Math.round(n * 10 ** dp) / 10 ** dp;
