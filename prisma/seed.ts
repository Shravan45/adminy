// Demo data: users, a realistic resource catalogue, and ~6 weeks of bookings
// (30 days of history for analytics + 2 weeks upcoming). Safe to re-run: wipes first.
//
//   npx prisma db seed
import { PrismaClient, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { addDays, localParts, weekdayOf, zonedToUtc } from "../src/lib/time";

const prisma = new PrismaClient();
const TZ = "Europe/London";

// Deterministic pseudo-random so every seed looks the same.
let s = 42;
const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];

async function main() {
  await prisma.$transaction([
    prisma.auditEvent.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.booking.deleteMany(),
    prisma.resource.deleteMany(),
    prisma.user.deleteMany(),
    prisma.settings.deleteMany(),
  ]);

  await prisma.settings.create({ data: { id: 1, orgName: "Adminy", timezone: TZ, maxActiveBookingsPerUser: 10, maxHoursPerUserPerWeek: 20 } });

  const passwordHash = await bcrypt.hash("password123", 10);
  const people: Prisma.UserCreateManyInput[] = [
    { name: "Alex Morgan", email: "admin@adminy.dev", role: "ADMIN", department: "Operations" },
    { name: "Sam Taylor", email: "sam@adminy.dev", role: "USER", department: "Engineering" },
    { name: "Priya Shah", email: "priya@adminy.dev", role: "USER", department: "Sales" },
    { name: "Jordan Lee", email: "jordan@adminy.dev", role: "USER", department: "Marketing" },
    { name: "Chen Wei", email: "chen@adminy.dev", role: "USER", department: "Engineering" },
    { name: "Maria Garcia", email: "maria@adminy.dev", role: "USER", department: "Finance" },
    { name: "Tom Becker", email: "tom@adminy.dev", role: "USER", department: "Sales" },
    // Extra colleagues so seeded demand is spread realistically across people.
    ...["Aisha Khan", "Ben Carter", "Chloe Martin", "Daniel Okafor", "Emma Wilson", "Felix Braun", "Grace Liu", "Hassan Ali", "Isla Murphy", "Jack Evans", "Kate Novak", "Liam Roberts", "Mei Tanaka", "Noah Fischer"].map(
      (name, i) => ({
        name,
        email: `${name.split(" ")[0].toLowerCase()}@adminy.dev`,
        role: "USER",
        department: ["Engineering", "Sales", "Marketing", "Finance", "Operations"][i % 5],
      }),
    ),
  ].map((p) => ({ ...p, passwordHash }) as Prisma.UserCreateManyInput);
  await prisma.user.createMany({ data: people });
  const users = await prisma.user.findMany();
  const byEmail = (e: string) => users.find((u) => u.email === e)!;

  const weekdays = [1, 2, 3, 4, 5];
  const everyDay = [0, 1, 2, 3, 4, 5, 6];
  const resources = ([
    { name: "Thames", type: "ROOM", capacity: 4, location: "2nd floor", amenities: ["Video conferencing", "TV screen"], description: "Small meeting room for 1:1s and small calls." },
    { name: "Kensington", type: "ROOM", capacity: 8, location: "2nd floor", amenities: ["Video conferencing", "Whiteboard"] },
    { name: "Hyde Park", type: "ROOM", capacity: 12, location: "3rd floor", amenities: ["Video conferencing", "Whiteboard", "Projector"] },
    { name: "Boardroom", type: "ROOM", capacity: 20, location: "4th floor", amenities: ["Video conferencing", "Projector", "Catering access"], requiresApproval: true, bufferMins: 15, description: "Client-facing. Requests are reviewed by Operations." },
    { name: "Focus Pod", type: "ROOM", capacity: 1, location: "2nd floor", amenities: ["Soundproof"], maxDurationMins: 120 },
    { name: "Tesla Model 3 · LD24 EVA", type: "CAR", capacity: 4, location: "Basement car park, bay 3", amenities: ["Electric", "EV"], openFrom: 0, openUntil: 1440, openDays: everyDay, minDurationMins: 60, maxDurationMins: 4320, bufferMins: 30, minNoticeMins: 120, allowedDepartments: ["Sales"], description: "Reserved for Sales client visits. Return charged above 50%." },
    { name: "Toyota Corolla · LB23 KMT", type: "CAR", capacity: 5, location: "Basement car park, bay 4", amenities: ["Hybrid"], openFrom: 0, openUntil: 1440, openDays: everyDay, minDurationMins: 60, maxDurationMins: 4320, bufferMins: 30, minNoticeMins: 120 },
    { name: "Lunch platter", type: "CATERING", capacity: 30, amenities: ["Vegetarian options", "Vegan options"], openFrom: 660, openUntil: 900, minDurationMins: 30, maxDurationMins: 120, minNoticeMins: 1440, concurrency: 3, description: "Sandwiches, salads and fruit, delivered to your room. Order 24h ahead." },
    { name: "Coffee & pastries", type: "CATERING", capacity: 20, amenities: ["Coffee", "Tea"], openFrom: 480, openUntil: 960, minDurationMins: 30, maxDurationMins: 120, minNoticeMins: 240, concurrency: 2 },
    { name: "Portable projector", type: "EQUIPMENT", location: "IT desk", amenities: ["Projector", "HDMI"], minDurationMins: 30, maxDurationMins: 480, bufferMins: 15 },
    { name: "Podcast kit", type: "EQUIPMENT", location: "Studio cupboard", amenities: ["Microphones", "Recorder"], requiresApproval: true, maxDurationMins: 480 },
    { name: "Hot desk A1", type: "DESK", capacity: 1, location: "1st floor, window", amenities: ["Monitor", "Standing desk"], openFrom: 420, openUntil: 1200, minDurationMins: 60, maxDurationMins: 780 },
    { name: "Hot desk A2", type: "DESK", capacity: 1, location: "1st floor", amenities: ["Monitor"], openFrom: 420, openUntil: 1200, minDurationMins: 60, maxDurationMins: 780 },
  ] as Omit<Prisma.ResourceCreateManyInput, "openDays">[]).map((r) => ({ openDays: weekdays, ...r }));
  await prisma.resource.createMany({ data: resources });
  const all = await prisma.resource.findMany();

  // ---- Bookings ----
  const today = localParts(new Date(), TZ).date;
  const now = Date.now();
  const titles: Record<string, string[]> = {
    ROOM: ["Sprint planning", "1:1", "Design review", "Client call", "Team standup", "Interview", "Quarterly review", "Hiring sync", "Board prep", "Retro"],
    CAR: ["Client visit", "Site survey", "Trade show", "Airport pickup"],
    CATERING: ["Team lunch", "Client workshop", "All-hands", "Offsite prep"],
    EQUIPMENT: ["Workshop", "Podcast recording", "Training session"],
    DESK: ["Focus day", "Visiting from Berlin office", "Desk"],
  };
  const employees = users.filter((u) => u.role === "USER");
  const data: Prisma.BookingCreateManyInput[] = [];
  const upcoming = new Map<string, number>();
  const weekMins = new Map<string, number>();
  const DEMO_EMAILS = ["sam@adminy.dev", "priya@adminy.dev"];

  for (let offset = -30; offset <= 14; offset++) {
    const date = addDays(today, offset);
    const wd = weekdayOf(date);
    const week = addDays(date, -((wd + 6) % 7)); // Monday of this week
    for (const r of all) {
      if (!r.openDays.includes(wd)) continue;
      // Busier mid-week, bigger rooms less used — gives the heatmap some shape.
      const demand = (r.type === "ROOM" ? 0.75 : r.type === "DESK" ? 0.6 : 0.35) * (wd === 2 || wd === 3 ? 1.2 : wd === 5 ? 0.6 : 1) * (r.capacity && r.capacity >= 12 ? 0.6 : 1);
      const isCar = r.openFrom === 0 && r.openUntil >= 1440;
      let t = isCar ? 8 * 60 : r.openFrom;
      const close = isCar ? 18 * 60 : r.openUntil;
      while (t < close) {
        t += Math.floor(rand() * 4) * 30; // gap
        const len = r.type === "DESK" ? pick([240, 480, 540]) : isCar ? pick([180, 240, 360]) : r.type === "CATERING" ? 60 : pick([30, 60, 60, 90, 120]);
        const end = t + Math.min(len, r.maxDurationMins);
        if (end > close) break;
        if (rand() < demand) {
          const startsAt = zonedToUtc(date, t, TZ);
          const endsAt = zonedToUtc(date, end, TZ);
          const past = endsAt.getTime() < now;
          // Respect fair-use quotas for upcoming bookings so demo users can still book.
          const eligible = employees.filter(
            (u) =>
              (!r.allowedDepartments.length || r.allowedDepartments.includes(u.department ?? "")) &&
              (weekMins.get(u.id + week) ?? 0) + (end - t) <= 16 * 60 &&
              (past || (upcoming.get(u.id) ?? 0) < (DEMO_EMAILS.includes(u.email) ? 2 : 6)),
          );
          if (!eligible.length) {
            t = end + r.bufferMins;
            continue;
          }
          const owner = pick(eligible);
          if (!past) upcoming.set(owner.id, (upcoming.get(owner.id) ?? 0) + 1);
          weekMins.set(owner.id + week, (weekMins.get(owner.id + week) ?? 0) + (end - t));
          const roll = rand();
          const status = roll < 0.08 ? "CANCELLED" : r.requiresApproval && !past && roll < 0.35 ? "PENDING" : "CONFIRMED";
          data.push({
            resourceId: r.id,
            userId: owner.id,
            title: pick(titles[r.type] ?? ["Booking"]),
            attendees: r.capacity ? Math.max(1, Math.round(r.capacity * (0.4 + rand() * 0.6))) : null,
            startsAt,
            endsAt,
            status,
            cancelledAt: status === "CANCELLED" ? new Date(startsAt.getTime() - 86400000) : null,
            checkedInAt: status === "CONFIRMED" && past && rand() < 0.85 ? startsAt : null, // ~15% no-shows
            createdAt: new Date(startsAt.getTime() - (1 + rand() * 5) * 86400000),
          });
        }
        t = end + r.bufferMins;
      }
    }
  }
  await prisma.booking.createMany({ data });

  // A couple of guaranteed upcoming bookings for the demo users.
  const sam = byEmail("sam@adminy.dev");
  const thames = all.find((r) => r.name === "Thames")!;
  const nextWorkday = [1, 2, 3].map((i) => addDays(today, i)).find((d) => weekdays.includes(weekdayOf(d)))!;
  await prisma.booking.deleteMany({
    where: { resourceId: thames.id, startsAt: { lt: zonedToUtc(nextWorkday, 17 * 60, TZ) }, endsAt: { gt: zonedToUtc(nextWorkday, 16 * 60, TZ) } },
  });
  await prisma.booking.create({
    data: { resourceId: thames.id, userId: sam.id, title: "Weekly 1:1 with Alex", attendees: 2, startsAt: zonedToUtc(nextWorkday, 16 * 60, TZ), endsAt: zonedToUtc(nextWorkday, 17 * 60, TZ) },
  });
  await prisma.notification.create({ data: { userId: sam.id, message: "Welcome to Adminy! Try Quick book on the home page." } });

  console.log(`Seeded ${users.length} users, ${all.length} resources, ${data.length + 1} bookings.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
