"use client";
import { useState } from "react";
import { api, ApiClientError } from "@/lib/client";
import { addDays, formatHm, localParts, parseHm, zonedToUtc } from "@/lib/time";
import { humanMins } from "@/lib/rules";
import { useApp } from "./app-context";
import { Badge, Button, ErrorBox, Field, Input, Modal, Textarea, TYPE_ICONS, useToast } from "./ui";

export type BookableResource = {
  id: string;
  name: string;
  type: string;
  capacity: number | null;
  location: string | null;
  openFrom: number;
  openUntil: number;
  minDurationMins: number;
  maxDurationMins: number;
  minNoticeMins: number;
  bufferMins: number;
  requiresApproval: boolean;
};

export type BookingDraft = {
  bookingId?: string; // set when editing
  title?: string;
  notes?: string | null;
  attendees?: number | null;
  startsAt: Date;
  endsAt: Date;
};

/** Create or reschedule a booking. Times are entered in the organisation timezone. */
export function BookingModal({
  resource,
  draft,
  onClose,
  onSaved,
}: {
  resource: BookableResource;
  draft: BookingDraft;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { settings, user } = useApp();
  const tz = settings.timezone;
  const toast = useToast();
  const s = localParts(draft.startsAt, tz);
  const e = localParts(draft.endsAt, tz);
  const multiDay = resource.openFrom === 0 && resource.openUntil >= 1440;

  const [title, setTitle] = useState(draft.title ?? "");
  const [notes, setNotes] = useState(draft.notes ?? "");
  const [attendees, setAttendees] = useState(draft.attendees?.toString() ?? "");
  const [date, setDate] = useState(s.date);
  const [start, setStart] = useState(formatHm(s.minutes));
  const [endDate, setEndDate] = useState(e.minutes === 0 && e.date > s.date ? addDays(e.date, -1) : e.date);
  const [end, setEnd] = useState(e.minutes === 0 && e.date > s.date ? "23:59" : formatHm(e.minutes));
  const [error, setError] = useState<ApiClientError | null>(null);
  const [saving, setSaving] = useState(false);

  const endMins = end === "23:59" ? 1440 : parseHm(end);
  const startsAt = zonedToUtc(date, parseHm(start), tz);
  const endsAt = zonedToUtc(multiDay ? endDate : date, endMins, tz);
  const duration = Math.round((endsAt.getTime() - startsAt.getTime()) / 60000);
  const editing = !!draft.bookingId;

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setSaving(true);
    setError(null);
    const body = {
      title,
      notes: notes || null,
      attendees: attendees ? Number(attendees) : null,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
    };
    try {
      const saved = await api<{ status: string }>(editing ? `/api/bookings/${draft.bookingId}` : "/api/bookings", {
        method: editing ? "PATCH" : "POST",
        body: editing ? body : { ...body, resourceId: resource.id },
      });
      toast(
        saved.status === "PENDING"
          ? "Request sent — an admin will review it."
          : editing
            ? "Booking updated."
            : `${resource.name} booked.`,
      );
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err : new ApiClientError(0, "UNKNOWN", "Something went wrong"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`${editing ? "Reschedule" : "Book"} ${TYPE_ICONS[resource.type] ?? ""} ${resource.name}`}>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap gap-1.5 text-xs text-slate-500">
          {resource.location && <Badge tone="x">{resource.location}</Badge>}
          {resource.capacity && <Badge tone="x">Up to {resource.capacity}</Badge>}
          <Badge tone="x">
            {humanMins(resource.minDurationMins)}–{humanMins(resource.maxDurationMins)}
          </Badge>
          {resource.minNoticeMins > 0 && <Badge tone="x">{humanMins(resource.minNoticeMins)} notice</Badge>}
          {resource.bufferMins > 0 && <Badge tone="x">{resource.bufferMins} min turnaround</Badge>}
          {resource.requiresApproval && user.role !== "ADMIN" && <Badge tone="PENDING">Needs approval</Badge>}
        </div>

        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sprint planning" required autoFocus />
        </Field>

        <div className="grid grid-cols-3 gap-3">
          <Field label={multiDay ? "Start date" : "Date"}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label="Start">
            <Input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} required />
          </Field>
          {!multiDay && (
            <Field label="End">
              <Input type="time" step={900} value={end} onChange={(e) => setEnd(e.target.value)} required />
            </Field>
          )}
        </div>
        {multiDay && (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Return date">
              <Input type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} required />
            </Field>
            <Field label="Return time">
              <Input type="time" step={900} value={end} onChange={(e) => setEnd(e.target.value)} required />
            </Field>
          </div>
        )}
        <p className="-mt-2 text-xs text-slate-400">
          {duration > 0 ? `Duration ${humanMins(duration)}` : "End must be after start"} · {tz}
        </p>

        <div className="grid grid-cols-3 gap-3">
          <Field label={resource.type === "CATERING" ? "Servings" : resource.type === "CAR" ? "Passengers" : "Attendees"}>
            <Input type="number" min={1} value={attendees} onChange={(e) => setAttendees(e.target.value)} />
          </Field>
          <Field label="Notes" className="col-span-2">
            <Textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
          </Field>
        </div>

        <ErrorBox error={error} />

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {editing ? "Save changes" : resource.requiresApproval && user.role !== "ADMIN" ? "Request booking" : "Book"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
