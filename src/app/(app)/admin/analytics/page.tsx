"use client";
import { useState } from "react";
import { useApi } from "@/lib/client";
import { addDays, DAY_NAMES, localParts } from "@/lib/time";
import { useApp } from "@/components/app-context";
import { Card, cx, Input, PageHeader, Spinner, TYPE_ICONS, TYPE_LABELS } from "@/components/ui";

type Analytics = {
  totals: {
    bookings: number;
    pending: number;
    bookedHours: number;
    utilisation: number;
    cancellationRate: number;
    noShowRate: number;
    avgLeadTimeHours: number;
  };
  perResource: {
    id: string;
    name: string;
    type: string;
    active: boolean;
    bookings: number;
    cancelled: number;
    noShows: number;
    finished: number;
    bookedHours: number;
    availableHours: number;
    utilisation: number;
  }[];
  byType: { type: string; bookedHours: number; availableHours: number; bookings: number; utilisation: number }[];
  heatmap: number[][];
  daily: { date: string; bookedHours: number }[];
  topUsers: { userId: string; name: string; bookings: number; hours: number }[];
};

const pctFmt = (n: number) => `${Math.round(n * 100)}%`;
const PRESETS = [
  { label: "Last 7 days", from: -6, to: 0 },
  { label: "Last 30 days", from: -29, to: 0 },
  { label: "Next 14 days", from: 0, to: 13 },
];

export default function AnalyticsPage() {
  const { settings } = useApp();
  const today = localParts(new Date(), settings.timezone).date;
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const { data, loading } = useApi<Analytics>(`/api/analytics?from=${from}&to=${to}`);

  return (
    <div>
      <PageHeader title="Utilisation" subtitle="How well resources are used, and where demand outstrips supply." />
      <Card className="mb-6 flex flex-wrap items-center gap-2 p-3">
        <Input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-40" />
        <span className="text-slate-400">to</span>
        <Input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className="w-40" />
        <div className="ml-auto flex gap-1">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              onClick={() => {
                setFrom(addDays(today, p.from));
                setTo(addDays(today, p.to));
              }}
              className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 hover:bg-slate-200"
            >
              {p.label}
            </button>
          ))}
        </div>
      </Card>

      {loading && !data ? (
        <div className="flex justify-center p-12 text-slate-400">
          <Spinner />
        </div>
      ) : data ? (
        <div className={cx("space-y-6", loading && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Overall utilisation" value={pctFmt(data.totals.utilisation)} hint="Booked ÷ bookable hours" />
            <Stat label="Bookings" value={data.totals.bookings} hint={`${data.totals.bookedHours}h booked · ${data.totals.pending} pending`} />
            <Stat
              label="No-show rate"
              value={pctFmt(data.totals.noShowRate)}
              hint="Finished bookings never checked in"
              warn={data.totals.noShowRate > 0.2}
            />
            <Stat label="Cancellation rate" value={pctFmt(data.totals.cancellationRate)} hint={`Avg. booked ${data.totals.avgLeadTimeHours}h ahead`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <h2 className="mb-4 font-semibold">By resource</h2>
              <div className="space-y-3">
                {data.perResource.map((r) => (
                  <div key={r.id}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span className={cx(!r.active && "text-slate-400")}>
                        {TYPE_ICONS[r.type]} {r.name}
                      </span>
                      <span className="text-slate-500">
                        {pctFmt(r.utilisation)} · {r.bookedHours}h · {r.bookings} bookings
                        {r.noShows > 0 && <span className="text-rose-500"> · {r.noShows} no-show</span>}
                      </span>
                    </div>
                    <Bar value={r.utilisation} />
                  </div>
                ))}
              </div>
            </Card>
            <div className="space-y-6">
              <Card className="p-5">
                <h2 className="mb-4 font-semibold">By type</h2>
                <div className="space-y-3">
                  {data.byType.map((t) => (
                    <div key={t.type}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span>
                          {TYPE_ICONS[t.type]} {TYPE_LABELS[t.type]}
                        </span>
                        <span className="text-slate-500">{pctFmt(t.utilisation)}</span>
                      </div>
                      <Bar value={t.utilisation} />
                    </div>
                  ))}
                </div>
              </Card>
              <Card className="p-5">
                <h2 className="mb-3 font-semibold">Top bookers</h2>
                <ol className="space-y-1.5 text-sm">
                  {data.topUsers.map((u) => (
                    <li key={u.userId} className="flex justify-between">
                      <span>{u.name}</span>
                      <span className="text-slate-500">
                        {u.hours}h · {u.bookings}
                      </span>
                    </li>
                  ))}
                  {!data.topUsers.length && <li className="text-slate-400">No bookings in range.</li>}
                </ol>
              </Card>
            </div>
          </div>

          <Card className="p-5">
            <h2 className="mb-1 font-semibold">Booked hours per day</h2>
            <p className="mb-4 text-xs text-slate-400">Confirmed bookings only</p>
            <Daily daily={data.daily} />
          </Card>

          <Card className="overflow-x-auto p-5">
            <h2 className="mb-1 font-semibold">Peak times</h2>
            <p className="mb-4 text-xs text-slate-400">Booked hours by weekday and hour — darker means busier</p>
            <Heatmap heatmap={data.heatmap} />
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value, hint, warn }: { label: string; value: string | number; hint?: string; warn?: boolean }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cx("mt-1 text-2xl font-semibold tabular-nums", warn && "text-rose-600")}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-400">{hint}</div>}
    </Card>
  );
}

function Bar({ value }: { value: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
      <div
        className={cx("h-full rounded-full", value > 0.85 ? "bg-rose-500" : value > 0.6 ? "bg-amber-500" : "bg-indigo-500")}
        style={{ width: `${Math.max(value * 100, value > 0 ? 2 : 0)}%` }}
      />
    </div>
  );
}

function Daily({ daily }: { daily: Analytics["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.bookedHours));
  return (
    <div className="flex h-36 items-end gap-0.5">
      {daily.map((d) => (
        <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end">
          <div className="min-h-px rounded-t bg-indigo-500/80 group-hover:bg-indigo-600" style={{ height: `${(d.bookedHours / max) * 100}%` }} />
          <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-white group-hover:block">
            {d.date}: {d.bookedHours}h
          </div>
        </div>
      ))}
    </div>
  );
}

function Heatmap({ heatmap }: { heatmap: number[][] }) {
  const hours = Array.from({ length: 13 }, (_, i) => i + 7); // 07–19
  const max = Math.max(1, ...heatmap.flatMap((r) => hours.map((h) => r[h])));
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <table className="text-xs">
      <thead>
        <tr>
          <th />
          {hours.map((h) => (
            <th key={h} className="px-0.5 pb-1 font-normal text-slate-400">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {order.map((d) => (
          <tr key={d}>
            <td className="pr-2 text-slate-500">{DAY_NAMES[d]}</td>
            {hours.map((h) => {
              const v = heatmap[d][h] / max;
              return (
                <td key={h} className="p-0.5">
                  <div
                    title={`${DAY_NAMES[d]} ${h}:00 — ${Math.round(heatmap[d][h] / 60)}h booked`}
                    className="h-6 w-8 rounded"
                    style={{ background: v ? `rgba(79, 70, 229, ${0.1 + v * 0.9})` : "var(--color-slate-100)" }}
                  />
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
