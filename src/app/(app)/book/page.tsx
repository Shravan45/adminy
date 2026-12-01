"use client";
import { useMemo, useState } from "react";
import { useApi } from "@/lib/client";
import { addDays, formatDate, formatHm, formatTime, localParts, weekdayOf, zonedToUtc } from "@/lib/time";
import { useApp } from "@/components/app-context";
import { BookingModal, type BookableResource, type BookingDraft } from "@/components/booking-form";
import { Button, Card, cx, Empty, Input, PageHeader, Spinner, TYPE_ICONS, TYPE_LABELS } from "@/components/ui";

type Busy = { id: string | null; title: string; bookedBy: string; mine: boolean; status: string; startsAt: string; endsAt: string };
type Row = BookableResource & {
  description: string | null;
  amenities: string[];
  openDays: number[];
  concurrency: number;
  allowedDepartments: string[];
  busy: Busy[];
};
type Availability = { date: string; timezone: string; resources: Row[] };

const TYPES = ["", "ROOM", "CAR", "CATERING", "EQUIPMENT", "DESK"];
const SLOT = 30; // minutes per click target

export default function BookPage() {
  const { settings, user } = useApp();
  const tz = settings.timezone;
  const today = localParts(new Date(), tz).date;
  const [date, setDate] = useState(today);
  const [type, setType] = useState("ROOM");
  const [minCapacity, setMinCapacity] = useState("");
  const [draft, setDraft] = useState<{ resource: Row; draft: BookingDraft } | null>(null);

  const qs = new URLSearchParams({ date, ...(type && { type }), ...(minCapacity && { minCapacity }) });
  const { data, loading, reload } = useApi<Availability>(`/api/availability?${qs}`);

  // Visible hour range: union of opening hours, clamped to something readable.
  const [from, to] = useMemo(() => {
    const rs = data?.resources ?? [];
    if (!rs.length) return [8 * 60, 18 * 60];
    const f = Math.min(...rs.map((r) => r.openFrom));
    const t = Math.max(...rs.map((r) => Math.min(r.openUntil, 1440)));
    return f === 0 && t === 1440 ? [6 * 60, 22 * 60] : [Math.floor(f / 60) * 60, Math.ceil(t / 60) * 60];
  }, [data]);
  const span = to - from;
  const hours = Array.from({ length: span / 60 }, (_, i) => from + i * 60);
  const nowLocal = localParts(new Date(), tz);
  const pct = (m: number) => `${((m - from) / span) * 100}%`;
  const dayStart = zonedToUtc(date, 0, tz).getTime();
  const toMins = (iso: string) => Math.round((new Date(iso).getTime() - dayStart) / 60000);

  function openSlot(r: Row, minute: number) {
    const start = Math.floor(minute / SLOT) * SLOT;
    const len = Math.min(Math.max(60, r.minDurationMins), r.maxDurationMins);
    const startsAt = zonedToUtc(date, start, tz);
    setDraft({ resource: r, draft: { startsAt, endsAt: new Date(startsAt.getTime() + len * 60000) } });
  }

  return (
    <div>
      <PageHeader title="Book a resource" subtitle="Click a free slot to book it. Grey areas are closed or unavailable." />

      <Card className="mb-4 flex flex-wrap items-center gap-3 p-3">
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="sm" onClick={() => setDate(addDays(date, -1))} disabled={date <= today} aria-label="Previous day">
            ←
          </Button>
          <Input type="date" value={date} min={today} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
          <Button variant="secondary" size="sm" onClick={() => setDate(addDays(date, 1))} aria-label="Next day">
            →
          </Button>
          {date !== today && (
            <Button variant="ghost" size="sm" onClick={() => setDate(today)}>
              Today
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          {TYPES.map((t) => (
            <button
              key={t}
              onClick={() => setType(t)}
              className={cx(
                "rounded-full px-3 py-1 text-sm",
                type === t ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
              )}
            >
              {t ? `${TYPE_ICONS[t]} ${TYPE_LABELS[t]}` : "All"}
            </button>
          ))}
        </div>
        <Input
          type="number"
          min={1}
          placeholder="Min. capacity"
          value={minCapacity}
          onChange={(e) => setMinCapacity(e.target.value)}
          className="ml-auto w-36"
        />
      </Card>

      <h2 className="mb-2 text-sm font-medium text-slate-600">{formatDate(date)}</h2>

      {loading && !data ? (
        <div className="flex justify-center p-12 text-slate-400">
          <Spinner />
        </div>
      ) : !data?.resources.length ? (
        <Empty>No resources match these filters.</Empty>
      ) : (
        <Card className="overflow-x-auto">
          <div className="min-w-[760px]">
            {/* Hour header */}
            <div className="flex border-b border-slate-200 text-xs text-slate-400">
              <div className="w-56 shrink-0" />
              <div className="relative h-7 flex-1">
                {hours.map((h) => (
                  <span key={h} className="absolute top-1.5 -translate-x-1/2" style={{ left: pct(h) }}>
                    {formatHm(h).slice(0, 2)}
                  </span>
                ))}
              </div>
            </div>

            {data.resources.map((r) => {
              const closedDay = !r.openDays.includes(weekdayOf(date));
              const restricted = user.role !== "ADMIN" && r.allowedDepartments.length > 0 && !r.allowedDepartments.includes(user.department ?? "");
              const pastUntil = date === today ? nowLocal.minutes : date < today ? 1440 : 0;
              return (
                <div key={r.id} className="flex border-b border-slate-100 last:border-0">
                  <div className="w-56 shrink-0 border-r border-slate-100 px-3 py-2.5">
                    <div className="truncate text-sm font-medium" title={r.name}>
                      {TYPE_ICONS[r.type]} {r.name}
                    </div>
                    <div className="truncate text-xs text-slate-400">
                      {[r.capacity && `${r.capacity} ${r.type === "CATERING" ? "servings" : "seats"}`, r.location].filter(Boolean).join(" · ")}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-1 text-[10px]">
                      {r.requiresApproval && <span className="text-amber-600">approval</span>}
                      {r.minNoticeMins >= 60 && <span className="text-slate-400">{Math.round(r.minNoticeMins / 60)}h notice</span>}
                      {restricted && <span className="text-rose-500">{r.allowedDepartments.join("/")} only</span>}
                    </div>
                  </div>
                  <div
                    className={cx("group relative flex-1", closedDay || restricted ? "cursor-not-allowed" : "cursor-pointer")}
                    onClick={(e) => {
                      if (closedDay || restricted) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const minute = from + ((e.clientX - rect.left) / rect.width) * span;
                      if (minute < r.openFrom || minute >= r.openUntil || minute < pastUntil - SLOT) return;
                      openSlot(r, Math.max(minute, Math.ceil(pastUntil / 15) * 15));
                    }}
                  >
                    {/* hour gridlines */}
                    {hours.map((h) => (
                      <div key={h} className="absolute inset-y-0 border-l border-slate-100" style={{ left: pct(h) }} />
                    ))}
                    {/* closed / past shading */}
                    {closedDay || restricted ? (
                      <div className="hatch absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                        {closedDay ? "Closed today" : "Restricted"}
                      </div>
                    ) : (
                      <>
                        {r.openFrom > from && <div className="hatch absolute inset-y-0 left-0" style={{ width: pct(r.openFrom) }} />}
                        {r.openUntil < to && <div className="hatch absolute inset-y-0 right-0" style={{ left: pct(r.openUntil) }} />}
                        {pastUntil > from && <div className="absolute inset-y-0 left-0 bg-slate-100/70" style={{ width: pct(Math.min(pastUntil, to)) }} />}
                      </>
                    )}
                    {/* bookings */}
                    {r.busy.map((b, i) => {
                      const s = Math.max(toMins(b.startsAt), from);
                      const e = Math.min(toMins(b.endsAt), to);
                      if (e <= s) return null;
                      return (
                        <div
                          key={b.id ?? i}
                          onClick={(ev) => ev.stopPropagation()}
                          title={`${b.title} · ${b.bookedBy} · ${formatTime(b.startsAt, tz)}–${formatTime(b.endsAt, tz)}${b.status === "PENDING" ? " (pending)" : ""}`}
                          className={cx(
                            "absolute inset-y-1.5 cursor-default overflow-hidden rounded-md px-1.5 py-0.5 text-[11px] leading-tight",
                            b.mine ? "bg-indigo-600 text-white" : "bg-slate-300 text-slate-700",
                            b.status === "PENDING" && "opacity-60 ring-2 ring-amber-400 ring-inset",
                          )}
                          style={{
                            left: pct(s),
                            width: `calc(${((e - s) / span) * 100}% - 2px)`,
                            // Pooled resources (concurrency > 1) stack bookings in thin lanes.
                            ...(r.concurrency > 1 && { top: 4 + (i % 3) * 17, bottom: "auto", height: 15 }),
                          }}
                        >
                          <div className="truncate font-medium">{b.title}</div>
                          <div className="truncate opacity-80">{b.mine ? "You" : b.bookedBy}</div>
                        </div>
                      );
                    })}
                    {!closedDay && !restricted && (
                      <div className="pointer-events-none absolute inset-0 opacity-0 transition group-hover:opacity-100 group-hover:bg-indigo-50/30" />
                    )}
                    <div className="h-14" />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
        <Legend className="bg-indigo-600" label="Your booking" />
        <Legend className="bg-slate-300" label="Booked" />
        <Legend className="bg-slate-300 opacity-60 ring-2 ring-amber-400 ring-inset" label="Pending approval" />
        <Legend className="hatch border border-slate-200" label="Closed" />
      </div>

      {draft && (
        <BookingModal resource={draft.resource} draft={draft.draft} onClose={() => setDraft(null)} onSaved={reload} />
      )}
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cx("inline-block h-3 w-5 rounded", className)} />
      {label}
    </span>
  );
}
