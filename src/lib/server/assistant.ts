// Natural-language booking assistant.
//
// Design: the LLM only *interprets* the request into structured criteria.
// Finding slots is done deterministically by the same rule engine used for
// real bookings, so the assistant can never suggest something that would be
// rejected, and the user always confirms before anything is booked.

import OpenAI from "openai";
import { z } from "zod";
import type { Resource } from "@prisma/client";
import { prisma } from "./db";
import { ApiError } from "./api";
import type { CurrentUser } from "./auth";
import { ACTIVE_STATUSES, getSettings, weekRange } from "./bookings";
import { checkBooking } from "../rules";
import { addDays, DAY_NAMES, formatHm, localParts, parseHm, zonedToUtc } from "../time";
import { RESOURCE_TYPES } from "../validation";

const intentSchema = z.object({
  understood: z.boolean(),
  clarification: z.string().nullable(),
  resourceType: z.enum(RESOURCE_TYPES).nullable(),
  resourceName: z.string().nullable(),
  attendees: z.number().int().positive().nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  durationMins: z.number().int().positive().nullable(),
  timeIsFlexible: z.boolean(),
  title: z.string().nullable(),
  amenities: z.array(z.string()),
});
export type Intent = z.infer<typeof intentSchema>;

const jsonSchema = {
  type: "object",
  additionalProperties: false,
  required: Object.keys(intentSchema.shape),
  properties: {
    understood: { type: "boolean", description: "false if this is not a booking request or is too vague to act on" },
    clarification: { type: ["string", "null"], description: "If understood=false, a short question to ask the user" },
    resourceType: { type: ["string", "null"], enum: [...RESOURCE_TYPES, null] },
    resourceName: { type: ["string", "null"], description: "Exact resource name if the user named a specific one" },
    attendees: { type: ["integer", "null"] },
    date: { type: ["string", "null"], description: "YYYY-MM-DD" },
    startTime: { type: ["string", "null"], description: "24h HH:MM, e.g. 14:00" },
    durationMins: { type: ["integer", "null"] },
    timeIsFlexible: {
      type: "boolean",
      description: "true if no exact time was given (e.g. 'tomorrow afternoon', 'sometime Friday')",
    },
    title: { type: ["string", "null"], description: "Short meeting/booking title inferred from the request" },
    amenities: { type: "array", items: { type: "string" }, description: "Required features, e.g. 'video', 'whiteboard', 'EV'" },
  },
} as const;

async function interpret(message: string, resources: Resource[], tz: string, now: Date): Promise<Intent> {
  if (!process.env.OPENAI_API_KEY) throw new ApiError(503, "ASSISTANT_UNAVAILABLE", "The assistant is not configured.");
  const client = new OpenAI();
  const today = localParts(now, tz);
  const catalogue = resources
    .map((r) => `- ${r.name} [${r.type}] capacity=${r.capacity ?? "n/a"} amenities=${r.amenities.join(", ") || "none"}`)
    .join("\n");

  const completion = await client.chat.completions.create({
    model: process.env.OPENAI_MODEL || "gpt-6-luna",
    messages: [
      {
        role: "system",
        content: [
          "You turn employee requests into structured booking criteria for an internal resource booking tool.",
          `Now: ${DAY_NAMES[today.weekday]} ${today.date} ${formatHm(today.minutes)} (${tz}). Resolve relative dates against this.`,
          "Vague times: morning=09:00, lunch=12:00, afternoon=14:00, end of day=16:00 (and set timeIsFlexible=true).",
          "If no duration is given use 60 minutes for rooms, 30 for desks/equipment, 240 for cars, 60 for catering.",
          "Lunch/food/coffee requests are CATERING. Driving/visiting a client site is CAR.",
          "Bookable resources:",
          catalogue,
        ].join("\n"),
      },
      { role: "user", content: message },
    ],
    response_format: { type: "json_schema", json_schema: { name: "booking_intent", strict: true, schema: jsonSchema } },
  });

  const parsed = intentSchema.safeParse(JSON.parse(completion.choices[0]?.message.content ?? "{}"));
  if (!parsed.success) {
    return { ...emptyIntent, clarification: "Sorry, I couldn't understand that. Could you rephrase?" };
  }
  return parsed.data;
}

const emptyIntent: Intent = {
  understood: false,
  clarification: null,
  resourceType: null,
  resourceName: null,
  attendees: null,
  date: null,
  startTime: null,
  durationMins: null,
  timeIsFlexible: false,
  title: null,
  amenities: [],
};

export type Suggestion = {
  resourceId: string;
  resourceName: string;
  resourceType: string;
  location: string | null;
  capacity: number | null;
  requiresApproval: boolean;
  startsAt: string;
  endsAt: string;
  exactMatch: boolean;
};

export async function runAssistant(user: CurrentUser, message: string) {
  const now = new Date();
  const settings = await getSettings();
  const tz = settings.timezone;
  const resources = await prisma.resource.findMany({ where: { active: true } });
  const intent = await interpret(message, resources, tz, now);

  if (!intent.understood || !intent.date) {
    return {
      intent,
      reply: intent.clarification ?? "Which day and time would you like, and what do you need to book?",
      suggestions: [] as Suggestion[],
    };
  }

  // 1. Candidate resources matching the criteria.
  const wanted = intent.amenities.map((a) => a.toLowerCase());
  let candidates = resources.filter(
    (r) =>
      (!intent.resourceType || r.type === intent.resourceType) &&
      (intent.attendees == null || r.capacity == null || r.capacity >= intent.attendees) &&
      wanted.every((w) => r.amenities.some((a) => a.toLowerCase().includes(w) || w.includes(a.toLowerCase()))),
  );
  if (intent.resourceName) {
    const named = candidates.filter((r) => r.name.toLowerCase().includes(intent.resourceName!.toLowerCase()));
    if (named.length) candidates = named;
  }
  // Prefer the smallest resource that fits — don't give the 20-seat boardroom to a 1:1.
  candidates.sort((a, b) => (a.capacity ?? 0) - (b.capacity ?? 0));

  // 2. Candidate start times: requested time first, then nearby alternatives.
  const duration = intent.durationMins ?? 60;
  const requested = intent.startTime ? parseHm(intent.startTime) : 9 * 60;
  const offsets = intent.timeIsFlexible
    ? Array.from({ length: 33 }, (_, i) => (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 30) // whole day
    : [0, 30, -30, 60, -60, 90, -90, 120, -120];
  const starts = offsets.map((o) => requested + o).filter((m) => m >= 0 && m + Math.min(duration, 1440) <= 1440 * 2);

  // 3. Load the data the rule engine needs once, then evaluate in memory.
  const dayStart = zonedToUtc(intent.date, 0, tz);
  const dayEnd = zonedToUtc(addDays(intent.date, 2), 0, tz);
  const week = weekRange(dayStart, tz);
  const [busy, userActiveCount, userWeek] = await Promise.all([
    prisma.booking.findMany({
      where: {
        resourceId: { in: candidates.map((c) => c.id) },
        status: { in: [...ACTIVE_STATUSES] },
        startsAt: { lt: dayEnd },
        endsAt: { gt: new Date(dayStart.getTime() - 86400000) },
      },
      select: { resourceId: true, startsAt: true, endsAt: true },
    }),
    prisma.booking.count({ where: { userId: user.id, status: { in: [...ACTIVE_STATUSES] }, endsAt: { gt: now } } }),
    prisma.booking.findMany({
      where: { userId: user.id, status: { in: [...ACTIVE_STATUSES] }, startsAt: { lt: week.end }, endsAt: { gt: week.start } },
      select: { startsAt: true, endsAt: true },
    }),
  ]);
  const userWeekMinutes = userWeek.reduce((s, b) => s + (b.endsAt.getTime() - b.startsAt.getTime()) / 60000, 0);

  const suggestions: Suggestion[] = [];
  let lastReason: string | null = null;
  for (const r of candidates) {
    for (const start of starts) {
      const startsAt = zonedToUtc(intent.date, start, tz);
      const endsAt = new Date(startsAt.getTime() + duration * 60000);
      const violations = checkBooking(
        { startsAt, endsAt, attendees: intent.attendees },
        {
          resource: r,
          org: settings,
          user,
          now,
          existing: busy.filter((b) => b.resourceId === r.id),
          userActiveCount,
          userWeekMinutes,
        },
      );
      if (violations.length === 0) {
        suggestions.push({
          resourceId: r.id,
          resourceName: r.name,
          resourceType: r.type,
          location: r.location,
          capacity: r.capacity,
          requiresApproval: r.requiresApproval && user.role !== "ADMIN",
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          exactMatch: start === requested,
        });
        break; // best slot for this resource found
      }
      if (start === requested) lastReason = violations[0].message;
    }
  }
  suggestions.sort((a, b) => Number(b.exactMatch) - Number(a.exactMatch));
  const top = suggestions.slice(0, 4);

  let reply: string;
  if (candidates.length === 0) {
    reply = "I couldn't find any resource matching those requirements. Try fewer requirements or a different type.";
  } else if (top.length === 0) {
    reply = `Nothing suitable is free on ${intent.date}${lastReason ? ` — ${lastReason}` : ""}. Try another day?`;
  } else if (top[0].exactMatch) {
    reply = `Here's what's free${intent.timeIsFlexible ? "" : ` at ${intent.startTime}`}. Pick one to book it.`;
  } else {
    reply = "Nothing is free at exactly that time, but these are close. Pick one to book it.";
  }

  return { intent, reply, suggestions: top };
}
