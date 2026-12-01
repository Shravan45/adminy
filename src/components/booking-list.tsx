"use client";
import { useState } from "react";
import { api, ApiClientError } from "@/lib/client";
import { formatDateTime, formatTime, localParts } from "@/lib/time";
import { useApp } from "./app-context";
import { BookingModal, type BookableResource } from "./booking-form";
import { Badge, Button, Empty, TYPE_ICONS, useToast } from "./ui";

export type BookingRow = {
  id: string;
  title: string;
  notes: string | null;
  attendees: number | null;
  startsAt: string;
  endsAt: string;
  status: "PENDING" | "CONFIRMED" | "REJECTED" | "CANCELLED";
  checkedInAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  resource: { id: string; name: string; type: string; location: string | null };
  user: { id: string; name: string; email: string; department: string | null };
};

const CHECKIN_EARLY_MS = 10 * 60000;

export function timeRange(b: { startsAt: string; endsAt: string }, tz: string) {
  const sameDay = localParts(new Date(b.startsAt), tz).date === localParts(new Date(b.endsAt), tz).date;
  return `${formatDateTime(b.startsAt, tz)} – ${sameDay ? formatTime(b.endsAt, tz) : formatDateTime(b.endsAt, tz)}`;
}

/** Bookings list with contextual actions (check in, reschedule, cancel, approve/reject). */
export function BookingList({
  bookings,
  onChange,
  showUser,
  adminActions,
  empty = "No bookings.",
}: {
  bookings: BookingRow[];
  onChange: () => void;
  showUser?: boolean;
  adminActions?: boolean;
  empty?: string;
}) {
  const { settings } = useApp();
  const tz = settings.timezone;
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ booking: BookingRow; resource: BookableResource } | null>(null);
  const [now] = useState(() => Date.now());

  async function act(b: BookingRow, action: "cancel" | "check-in" | "approve" | "reject") {
    let body: object | undefined;
    if (action === "cancel" && !confirm(`Cancel "${b.title}"?`)) return;
    if (action === "reject") {
      const note = prompt("Reason for rejecting (shared with the requester):");
      if (note === null) return;
      body = { note };
    }
    setBusy(b.id + action);
    try {
      await api(`/api/bookings/${b.id}/${action}`, { method: "POST", body: body ?? {} });
      toast({ cancel: "Booking cancelled.", "check-in": "Checked in.", approve: "Approved.", reject: "Rejected." }[action]);
      onChange();
    } catch (e) {
      toast(e instanceof ApiClientError ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  }

  async function reschedule(b: BookingRow) {
    const resource = await api<BookableResource>(`/api/resources/${b.resource.id}`);
    setEditing({ booking: b, resource });
  }

  if (!bookings.length) return <Empty>{empty}</Empty>;

  return (
    <>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-surface">
        {bookings.map((b) => {
          const start = new Date(b.startsAt).getTime();
          const end = new Date(b.endsAt).getTime();
          const active = b.status === "CONFIRMED" || b.status === "PENDING";
          const upcoming = active && start > now;
          const canCheckIn = b.status === "CONFIRMED" && !b.checkedInAt && now >= start - CHECKIN_EARLY_MS && now <= end;
          return (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="text-2xl">{TYPE_ICONS[b.resource.type]}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{b.title}</span>
                  <Badge>{b.status}</Badge>
                  {b.checkedInAt && <Badge tone="CONFIRMED">Checked in</Badge>}
                  {b.status === "CONFIRMED" && !b.checkedInAt && end < now && <Badge tone="REJECTED">No-show</Badge>}
                </div>
                <div className="text-sm text-slate-500">
                  {b.resource.name} · {timeRange(b, tz)}
                  {b.attendees ? ` · ${b.attendees} ${b.resource.type === "CATERING" ? "servings" : "people"}` : ""}
                </div>
                {showUser && (
                  <div className="text-xs text-slate-400">
                    {b.user.name} {b.user.department && `· ${b.user.department}`} · requested {formatDateTime(b.createdAt, tz)}
                  </div>
                )}
                {b.notes && <div className="text-xs text-slate-400">“{b.notes}”</div>}
                {b.decisionNote && <div className="text-xs text-slate-500">Admin note: {b.decisionNote}</div>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {adminActions && b.status === "PENDING" && (
                  <>
                    <Button size="sm" onClick={() => act(b, "approve")} loading={busy === b.id + "approve"}>
                      Approve
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => act(b, "reject")} loading={busy === b.id + "reject"}>
                      Reject
                    </Button>
                  </>
                )}
                {canCheckIn && (
                  <Button size="sm" onClick={() => act(b, "check-in")} loading={busy === b.id + "check-in"}>
                    Check in
                  </Button>
                )}
                {upcoming && (
                  <Button size="sm" variant="secondary" onClick={() => reschedule(b)}>
                    Reschedule
                  </Button>
                )}
                {active && end > now && (
                  <Button size="sm" variant="ghost" onClick={() => act(b, "cancel")} loading={busy === b.id + "cancel"}>
                    Cancel
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {editing && (
        <BookingModal
          resource={editing.resource}
          draft={{
            bookingId: editing.booking.id,
            title: editing.booking.title,
            notes: editing.booking.notes,
            attendees: editing.booking.attendees,
            startsAt: new Date(editing.booking.startsAt),
            endsAt: new Date(editing.booking.endsAt),
          }}
          onClose={() => setEditing(null)}
          onSaved={onChange}
        />
      )}
    </>
  );
}
