# Adminy — book rooms, cars, catering and more

A web app where employees book shared company resources and admins control the
rules, see utilisation and keep an audit trail.

**Live app:** _see submission email_ · **Demo logins:** `admin@adminy.dev` / `sam@adminy.dev`, password `password123`
(or use the one-click buttons on the login page).

---

## What it does, and why each piece matters

### For employees
| Feature | Why it matters |
|---|---|
| **Day grid of every resource** — click any free slot to book | Finding a free room is the #1 task; one screen answers "what's free and when?" without trial and error. |
| **Quick book (AI)** — *"room for 6 tomorrow at 2pm, needs video"* | Fastest path for the common case. Suggests the *smallest* room that fits so big rooms stay free for big meetings. |
| **Clear rule errors** — e.g. *"Lunch platter must be booked at least 1 day in advance"* | Users learn the rules from the product instead of from a policy PDF; fewer support requests. |
| **Reschedule, cancel, check-in** | Cancelling frees resources for others; check-in lets the company measure no-shows ("ghost meetings"). |
| **Light / dark mode** — follows the OS by default, toggle in the header | Comfortable all day; implemented by re-mapping Tailwind's colour variables in one CSS block (`globals.css`), so components need no `dark:` variants. |
| **Approval requests & notifications** | Sensitive resources (Boardroom, podcast kit) can be requested; users are told when decided or when an admin cancels. |

### For admins
| Feature | Why it matters |
|---|---|
| **Resources with per-resource constraints** — hours, days, min/max length, notice period, booking horizon, buffer/turnaround, capacity, concurrency, approval, department restriction | Different resources have genuinely different rules (a car needs handover time and can be booked for 3 days; catering needs 24h notice). Type presets fill sensible defaults. |
| **Organisation policies** — max upcoming bookings per person, max hours per week | Fair use: stops a few people hoarding resources. Admins are exempt. |
| **Approval queue** | Human-in-the-loop for expensive or client-facing resources. |
| **Utilisation dashboard** — utilisation per resource/type, no-show rate, cancellation rate, lead time, peak-time heatmap, top bookers | Answers real facilities questions: *Do we need more small rooms? Is the Boardroom under-used? Are people booking and not showing?* |
| **Usage history with filters + CSV export** | Finance/ops can take the data elsewhere (cost allocation, reports). |
| **Users** — add, change role/department, reset password, deactivate | Deactivate instead of delete keeps history and analytics intact. |
| **Archive resources** | Retiring a room cancels its upcoming bookings and notifies the owners, rather than leaving orphaned bookings. |
| **Audit log** | Accountability: who changed which rule, who approved what. |

---

## Tech stack

- **Next.js 16 (App Router) + TypeScript** — UI and REST API in one codebase, one deploy.
- **PostgreSQL (Neon) + Prisma** — relational data, typed queries, migrations.
- **Zod** — request validation; schemas double as API documentation.
- **Tailwind CSS** — no component library; every UI primitive is in `src/components/ui.tsx`.
- **OpenAI** (`gpt-6-luna`) — natural-language booking.
- **Vitest** — unit tests for the rule engine.

Deliberately boring and small, so every line is easy to read and change.

---

## Architecture

```
src/
  lib/
    rules.ts            ← booking rule engine (pure functions, no DB) + rules.test.ts
    time.ts             ← timezone helpers (org timezone, DST-safe)
    analytics.ts        ← utilisation maths (pure)
    validation.ts       ← zod schemas for every request
    client.ts           ← fetch wrapper + useApi hook for the UI
    server/
      bookings.ts       ← create/update/cancel/approve/check-in (transactions + locking)
      assistant.ts      ← AI interpretation → rule-engine-checked suggestions
      auth.ts session.ts← JWT cookie sessions, requireUser / requireAdmin
      api.ts            ← route() wrapper, error envelope, body/query parsing
      events.ts         ← audit log + notifications (mock for email/Slack)
  app/
    api/…               ← REST endpoints (thin: auth → validate → service)
    (app)/…             ← signed-in pages
    login/
  proxy.ts              ← redirects signed-out users (API routes do their own auth)
prisma/
  schema.prisma, migrations/, seed.ts
```

**Request flow:** route handler → `requireUser()` → zod parse → service in `lib/server` → Prisma.
All errors become `{ "error": { "code", "message", "details" } }` with a meaningful status code.

---

## Data model

```
User ──< Booking >── Resource
 │         │
 │         └─ decidedBy → User (approvals)
 ├──< Notification
 └──< AuditEvent
Settings (single row: timezone + org-wide quotas)
```

- **Resource** holds its own constraints as columns (`openFrom`, `openUntil`, `openDays`, `minDurationMins`,
  `maxDurationMins`, `minNoticeMins`, `maxAdvanceDays`, `bufferMins`, `concurrency`, `requiresApproval`,
  `allowedDepartments`). Columns rather than a generic rules table: they're type-checked, queryable and
  obvious to read. A rules table would be the next step if admins needed arbitrary rule composition.
- **Booking.status**: `PENDING | CONFIRMED | REJECTED | CANCELLED`. Pending and confirmed both *hold* the slot,
  so two people can't both request the same Boardroom slot. Bookings are never deleted — history and
  analytics depend on them.
- **Times** are stored as UTC instants. Opening hours and "days" are interpreted in the organisation timezone
  (`Settings.timezone`, default Europe/London), so a room that opens at 08:00 opens at 08:00 local time all
  year, across DST changes.
- **Database CHECK constraints** (`endsAt > startsAt`, valid hours, `concurrency >= 1`, …) are a safety net
  beneath the application rules.

---

## Booking rules & preventing double bookings

All rules live in one pure function, `checkBooking()` in [`src/lib/rules.ts`](src/lib/rules.ts). It returns a list of
violations with machine-readable codes and human-readable messages. The same function powers creating,
rescheduling and the AI assistant, so they can never disagree.

| Code | Rule |
|---|---|
| `INVALID_RANGE` | end after start |
| `IN_PAST`, `NOTICE`, `TOO_FAR_AHEAD` | timing window |
| `TOO_SHORT`, `TOO_LONG` | duration |
| `CLOSED_DAY`, `OUTSIDE_HOURS` | opening hours (24h resources may span days) |
| `OVER_CAPACITY` | attendees ≤ capacity |
| `DEPARTMENT` | restricted resources (admins exempt) |
| `USER_ACTIVE_LIMIT`, `USER_WEEKLY_HOURS` | fair-use quotas (admins exempt) |
| `CONFLICT` | overlap, including buffer time, respecting `concurrency` |

**Conflict detection** pads each booking with the resource's buffer and runs a sweep-line over overlapping
bookings, so a resource with `concurrency = 3` (e.g. a catering service that can handle three orders at once)
accepts a fourth booking only if at no instant would more than three overlap. Back-to-back bookings are
allowed (intervals are half-open).

**Race conditions:** checking-then-inserting is not safe on its own — two requests can both see a free slot.
Every booking write runs in a transaction that first takes a row lock on the resource
(`SELECT … FROM "Resource" WHERE id = $1 FOR UPDATE`). Concurrent writes for the same resource queue up; the
second one sees the first booking and gets **409 Conflict**. Writes for *different* resources don't block each
other. Tested by firing 8 simultaneous identical requests: exactly one `201`, seven `409`.

> Why not a Postgres exclusion constraint (`EXCLUDE USING gist (resource WITH =, tstzrange WITH &&)`)? It's
> great for "max one at a time", but can't express buffers that admins change or `concurrency > 1`. The row
> lock handles all cases with one mechanism.

**Rule changes** apply to new bookings and edits; existing bookings are honoured.

---

## REST API

All endpoints are JSON, authenticated with an httpOnly session cookie. Admin-only endpoints return 403 for users.

| Method & path | Who | Description |
|---|---|---|
| `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/me` | all | Session |
| `GET /api/resources?type=&minCapacity=&includeInactive=` | all | List resources |
| `POST /api/resources` | admin | Create resource (+ constraints) |
| `GET /api/resources/:id` · `PATCH /api/resources/:id` | all · admin | Read / update |
| `DELETE /api/resources/:id` | admin | Archive (soft delete), cancels upcoming bookings, notifies owners |
| `GET /api/availability?date=YYYY-MM-DD&type=&minCapacity=` | all | Resources + busy blocks for one day (others' titles hidden) |
| `GET /api/bookings?scope=mine\|all&status=&resourceId=&userId=&from=&to=&limit=` | all (`all` = admin) | List / history |
| `POST /api/bookings` | all | Create → `201`, `409` conflict, `422` rule violation |
| `GET /api/bookings/:id` · `PATCH /api/bookings/:id` | owner/admin | Read / edit / reschedule (re-runs all rules) |
| `POST /api/bookings/:id/cancel` | owner/admin | Cancel |
| `POST /api/bookings/:id/check-in` | owner | Check in (from 10 min before start) |
| `POST /api/bookings/:id/approve` · `/reject` `{ note? }` | admin | Decide pending request, notifies requester |
| `GET /api/users` · `POST /api/users` · `PATCH /api/users/:id` | admin | Manage users (deactivate via `active: false`) |
| `GET /api/settings` · `PATCH /api/settings` | all · admin | Org timezone and quotas |
| `GET /api/analytics?from=&to=` | admin | Utilisation, rates, heatmap, daily series, top users |
| `GET /api/audit` | admin | Last 100 audit events |
| `GET /api/notifications` · `POST /api/notifications` | all | List / mark all read |
| `POST /api/assistant { message }` | all | Natural-language → suggested bookable slots (never books) |

State transitions are actions (`/cancel`, `/approve`) rather than `PATCH { status }`, so each transition has
its own permission check and side effects (notifications, audit) and invalid transitions return `409`.

Example rule violation:

```http
POST /api/bookings
{ "resourceId": "…", "title": "Late sync", "startsAt": "2026-12-07T17:30:00Z", "endsAt": "2026-12-07T18:30:00Z" }

422 Unprocessable Entity
{ "error": { "code": "BOOKING_RULES_VIOLATED",
             "message": "Thames is available 08:00–18:00 (Europe/London).",
             "details": { "violations": [{ "code": "OUTSIDE_HOURS", "message": "…" }] } } }
```

---

## AI booking assistant

The model is used for what it's good at — **understanding language** — and nothing else:

1. `gpt-6-luna` turns the message into structured criteria (type, attendees, date, time, duration, amenities)
   using a strict JSON schema. It's given today's date, the org timezone and the resource catalogue.
2. Deterministic code finds candidate resources and tries the requested time, then nearby times, running each
   through the **same rule engine** as real bookings.
3. The user sees up to 4 suggestions and confirms in the normal booking form.

So the assistant can't hallucinate availability, can't bypass rules, and never books on its own.

---

## Running locally

Requirements: Node 20+, PostgreSQL (or Docker).

```bash
npm install
docker run -d --name adminy-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=adminy -p 5433:5432 postgres:17
cp .env.example .env          # then fill in OPENAI_API_KEY and AUTH_SECRET
npx prisma migrate deploy
npx prisma db seed            # demo users, 13 resources, ~6 weeks of bookings
npm run dev                   # http://localhost:3000
npm test                      # rule engine unit tests
```

---

## Trade-offs & what I'd do next

- **Auth** is a minimal email/password + signed JWT cookie. In production: SSO (Google/Microsoft) and a
  password-reset flow.
- **Notifications** are in-app only; `notify()` in `lib/server/events.ts` is the single place to plug in email/Slack.
- **Calendar sync** (Google/Outlook invites for room bookings) is the most valuable next integration.
- **Recurring bookings** (weekly 1:1s) — would reuse `checkBooking()` per occurrence and report conflicts per date.
- **Auto-release** of unchecked-in rooms 15 minutes after start, using the check-in data already collected.
- **Waitlist** for fully booked slots, notified on cancellation.
- **Analytics** are computed in application code, which is fine at this scale; at higher volume I'd move the
  aggregation into SQL or a nightly rollup table.
- **Integration tests** for the API (the race test above is currently a script) against a disposable Postgres.
