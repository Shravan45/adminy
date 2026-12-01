import { z } from "zod";

export const RESOURCE_TYPES = ["ROOM", "CAR", "CATERING", "EQUIPMENT", "DESK", "OTHER"] as const;
export const ROLES = ["ADMIN", "USER"] as const;
export const BOOKING_STATUSES = ["PENDING", "CONFIRMED", "REJECTED", "CANCELLED"] as const;

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
const instant = z.string().datetime({ offset: true }).transform((s) => new Date(s));
const minutesOfDay = z.number().int().min(0).max(1440);

// ---------- Auth ----------
export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// ---------- Users ----------
export const createUserSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(ROLES).default("USER"),
  department: z.string().trim().max(100).nullish(),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  role: z.enum(ROLES).optional(),
  department: z.string().trim().max(100).nullish(),
  active: z.boolean().optional(),
  password: z.string().min(8).optional(),
});

// ---------- Resources ----------
const resourceFields = {
  name: z.string().trim().min(1).max(100),
  type: z.enum(RESOURCE_TYPES),
  description: z.string().trim().max(1000).nullish(),
  location: z.string().trim().max(200).nullish(),
  capacity: z.number().int().positive().nullish(),
  amenities: z.array(z.string().trim().min(1).max(50)).max(30),
  openFrom: minutesOfDay,
  openUntil: minutesOfDay,
  openDays: z.array(z.number().int().min(0).max(6)).max(7),
  minDurationMins: z.number().int().min(5).max(60 * 24 * 14),
  maxDurationMins: z.number().int().min(5).max(60 * 24 * 14),
  minNoticeMins: z.number().int().min(0).max(60 * 24 * 30),
  maxAdvanceDays: z.number().int().min(1).max(365),
  bufferMins: z.number().int().min(0).max(24 * 60),
  concurrency: z.number().int().min(1).max(1000),
  requiresApproval: z.boolean(),
  allowedDepartments: z.array(z.string().trim().min(1).max(100)).max(50),
};

type Ranges = { openFrom?: number; openUntil?: number; minDurationMins?: number; maxDurationMins?: number };

const hoursInOrder = (r: Ranges) => r.openFrom === undefined || r.openUntil === undefined || r.openFrom < r.openUntil;
const hoursError = { message: "Opening time must be before closing time", path: ["openUntil"] };
const durationsInOrder = (r: Ranges) =>
  r.minDurationMins === undefined || r.maxDurationMins === undefined || r.minDurationMins <= r.maxDurationMins;
const durationsError = { message: "Minimum duration must not exceed maximum", path: ["maxDurationMins"] };

export const createResourceSchema = z
  .object({
    ...resourceFields,
    amenities: resourceFields.amenities.default([]),
    openFrom: resourceFields.openFrom.default(8 * 60),
    openUntil: resourceFields.openUntil.default(18 * 60),
    openDays: resourceFields.openDays.default([1, 2, 3, 4, 5]),
    minDurationMins: resourceFields.minDurationMins.default(15),
    maxDurationMins: resourceFields.maxDurationMins.default(240),
    minNoticeMins: resourceFields.minNoticeMins.default(0),
    maxAdvanceDays: resourceFields.maxAdvanceDays.default(60),
    bufferMins: resourceFields.bufferMins.default(0),
    concurrency: resourceFields.concurrency.default(1),
    requiresApproval: resourceFields.requiresApproval.default(false),
    allowedDepartments: resourceFields.allowedDepartments.default([]),
  })
  .refine(hoursInOrder, hoursError)
  .refine(durationsInOrder, durationsError);

export const updateResourceSchema = z
  .object({ ...resourceFields, active: z.boolean() })
  .partial()
  .refine(hoursInOrder, hoursError)
  .refine(durationsInOrder, durationsError);

export const listResourcesQuery = z.object({
  type: z.enum(RESOURCE_TYPES).optional(),
  minCapacity: z.coerce.number().int().positive().optional(),
  includeInactive: z.enum(["true", "false"]).optional(),
});

// ---------- Bookings ----------
export const createBookingSchema = z.object({
  resourceId: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(2000).nullish(),
  attendees: z.number().int().positive().nullish(),
  startsAt: instant,
  endsAt: instant,
});

export const updateBookingSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  notes: z.string().trim().max(2000).nullish(),
  attendees: z.number().int().positive().nullish(),
  startsAt: instant.optional(),
  endsAt: instant.optional(),
});

export const decisionSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export const listBookingsQuery = z.object({
  scope: z.enum(["mine", "all"]).default("mine"),
  status: z.enum(BOOKING_STATUSES).optional(),
  resourceId: z.string().optional(),
  userId: z.string().optional(),
  from: instant.optional(),
  to: instant.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const availabilityQuery = z.object({
  date: dateString,
  type: z.enum(RESOURCE_TYPES).optional(),
  minCapacity: z.coerce.number().int().positive().optional(),
});

// ---------- Settings / analytics / assistant ----------
export const settingsSchema = z
  .object({
    orgName: z.string().trim().min(1).max(100),
    timezone: z.string().refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Unknown timezone"),
    maxActiveBookingsPerUser: z.number().int().min(1).max(1000),
    maxHoursPerUserPerWeek: z.number().int().min(1).max(168),
  })
  .partial();

export const analyticsQuery = z.object({ from: dateString, to: dateString });

export const assistantSchema = z.object({ message: z.string().trim().min(1).max(1000) });
