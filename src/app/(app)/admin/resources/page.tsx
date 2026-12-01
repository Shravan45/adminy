"use client";
import { useState } from "react";
import { api, ApiClientError, useApi } from "@/lib/client";
import { DAY_NAMES, formatHm, parseHm } from "@/lib/time";
import { humanMins } from "@/lib/rules";
import { Badge, Button, Card, cx, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, TYPE_ICONS, TYPE_LABELS, useToast } from "@/components/ui";

type Resource = {
  id: string;
  name: string;
  type: string;
  description: string | null;
  location: string | null;
  capacity: number | null;
  amenities: string[];
  active: boolean;
  openFrom: number;
  openUntil: number;
  openDays: number[];
  minDurationMins: number;
  maxDurationMins: number;
  minNoticeMins: number;
  maxAdvanceDays: number;
  bufferMins: number;
  concurrency: number;
  requiresApproval: boolean;
  allowedDepartments: string[];
};

/** Sensible starting constraints per resource type. */
const PRESETS: Record<string, Partial<Resource>> = {
  ROOM: { openFrom: 480, openUntil: 1080, openDays: [1, 2, 3, 4, 5], minDurationMins: 15, maxDurationMins: 240, bufferMins: 0, minNoticeMins: 0, concurrency: 1 },
  CAR: { openFrom: 0, openUntil: 1440, openDays: [0, 1, 2, 3, 4, 5, 6], minDurationMins: 60, maxDurationMins: 4320, bufferMins: 30, minNoticeMins: 120, concurrency: 1 },
  CATERING: { openFrom: 660, openUntil: 900, openDays: [1, 2, 3, 4, 5], minDurationMins: 30, maxDurationMins: 120, bufferMins: 0, minNoticeMins: 1440, concurrency: 3 },
  EQUIPMENT: { openFrom: 480, openUntil: 1080, openDays: [1, 2, 3, 4, 5], minDurationMins: 30, maxDurationMins: 480, bufferMins: 15, minNoticeMins: 0, concurrency: 1 },
  DESK: { openFrom: 420, openUntil: 1200, openDays: [1, 2, 3, 4, 5], minDurationMins: 60, maxDurationMins: 780, bufferMins: 0, minNoticeMins: 0, concurrency: 1 },
  OTHER: {},
};

const blank: Omit<Resource, "id"> = {
  name: "",
  type: "ROOM",
  description: "",
  location: "",
  capacity: null,
  amenities: [],
  active: true,
  openFrom: 480,
  openUntil: 1080,
  openDays: [1, 2, 3, 4, 5],
  minDurationMins: 15,
  maxDurationMins: 240,
  minNoticeMins: 0,
  maxAdvanceDays: 60,
  bufferMins: 0,
  concurrency: 1,
  requiresApproval: false,
  allowedDepartments: [],
};

export default function ResourcesAdminPage() {
  const { data, loading, reload } = useApi<Resource[]>("/api/resources?includeInactive=true");
  const [editing, setEditing] = useState<Partial<Resource> | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const toast = useToast();
  const rows = data?.filter((r) => showArchived || r.active);

  async function archive(r: Resource) {
    if (!confirm(`Archive ${r.name}? Upcoming bookings will be cancelled and their owners notified.`)) return;
    const res = await api<{ cancelledBookings: number }>(`/api/resources/${r.id}`, { method: "DELETE" });
    toast(`${r.name} archived · ${res.cancelledBookings} upcoming booking(s) cancelled.`);
    reload();
  }

  async function restore(r: Resource) {
    await api(`/api/resources/${r.id}`, { method: "PATCH", body: { active: true } });
    toast(`${r.name} restored.`);
    reload();
  }

  return (
    <div>
      <PageHeader
        title="Resources"
        subtitle="Everything employees can book, and the rules that apply to each."
        actions={<Button onClick={() => setEditing({ ...blank })}>Add resource</Button>}
      />
      <label className="mb-3 flex items-center gap-2 text-sm text-slate-600">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived
      </label>
      {loading && !data ? (
        <Spinner />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Resource</th>
                <th className="px-4 py-2.5 font-medium">Availability</th>
                <th className="px-4 py-2.5 font-medium">Rules</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows?.map((r) => (
                <tr key={r.id} className={cx(!r.active && "opacity-50")}>
                  <td className="px-4 py-3">
                    <div className="font-medium">
                      {TYPE_ICONS[r.type]} {r.name} {!r.active && <Badge tone="CANCELLED">Archived</Badge>}
                    </div>
                    <div className="text-xs text-slate-500">
                      {[TYPE_LABELS[r.type], r.capacity && `cap. ${r.capacity}`, r.location].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {r.openFrom === 0 && r.openUntil >= 1440 ? "24h" : `${formatHm(r.openFrom)}–${formatHm(r.openUntil)}`}
                    <div className="text-slate-400">{r.openDays.length === 7 ? "Every day" : r.openDays.map((d) => DAY_NAMES[d]).join(" ")}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      <Badge tone="x">
                        {humanMins(r.minDurationMins)}–{humanMins(r.maxDurationMins)}
                      </Badge>
                      {r.minNoticeMins > 0 && <Badge tone="x">{humanMins(r.minNoticeMins)} notice</Badge>}
                      {r.bufferMins > 0 && <Badge tone="x">{r.bufferMins}m buffer</Badge>}
                      {r.concurrency > 1 && <Badge tone="x">{r.concurrency} concurrent</Badge>}
                      {r.requiresApproval && <Badge tone="PENDING">Approval</Badge>}
                      {r.allowedDepartments.length > 0 && <Badge tone="ADMIN">{r.allowedDepartments.join(", ")}</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>
                      Edit
                    </Button>{" "}
                    {r.active ? (
                      <Button size="sm" variant="ghost" onClick={() => archive(r)}>
                        Archive
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => restore(r)}>
                        Restore
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && (
        <ResourceForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function ResourceForm({ initial, onClose, onSaved }: { initial: Partial<Resource>; onClose: () => void; onSaved: () => void }) {
  const [r, setR] = useState<Partial<Resource>>(initial);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const set = <K extends keyof Resource>(k: K, v: Resource[K]) => setR((x) => ({ ...x, [k]: v }));
  const num = (k: keyof Resource) => ({
    type: "number",
    value: (r[k] as number | null) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, (e.target.value === "" ? null : Number(e.target.value)) as never),
  });
  const allDay = r.openFrom === 0 && (r.openUntil ?? 0) >= 1440;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const { id, active, ...body } = r;
    void active;
    try {
      await api(id ? `/api/resources/${id}` : "/api/resources", {
        method: id ? "PATCH" : "POST",
        body: { ...body, description: body.description || null, location: body.location || null },
      });
      toast(id ? "Resource updated. New rules apply to future bookings." : "Resource added.");
      onSaved();
    } catch (err) {
      setError(err as ApiClientError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open wide onClose={onClose} title={r.id ? `Edit ${initial.name}` : "Add resource"}>
      <form onSubmit={save} className="space-y-5">
        <section className="grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <Input value={r.name ?? ""} onChange={(e) => set("name", e.target.value)} required />
          </Field>
          <Field label="Type" hint={!r.id ? "Changing type applies sensible default rules" : undefined}>
            <Select
              value={r.type}
              onChange={(e) => setR((x) => ({ ...x, type: e.target.value, ...(!x.id && PRESETS[e.target.value]) }))}
            >
              {Object.keys(TYPE_LABELS).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Location">
            <Input value={r.location ?? ""} onChange={(e) => set("location", e.target.value)} placeholder="e.g. 3rd floor" />
          </Field>
          <Field label={r.type === "CATERING" ? "Max servings" : "Capacity (people)"}>
            <Input {...num("capacity")} min={1} />
          </Field>
          <Field label="Amenities" hint="Comma separated — used by search and the assistant" className="sm:col-span-2">
            <Input
              value={(r.amenities ?? []).join(", ")}
              onChange={(e) => set("amenities", e.target.value.split(",").map((s) => s.trim()).filter(Boolean))}
              placeholder="Video conferencing, Whiteboard"
            />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Textarea rows={2} value={r.description ?? ""} onChange={(e) => set("description", e.target.value)} />
          </Field>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">When it can be booked</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Opens">
              <Input type="time" disabled={allDay} value={formatHm(r.openFrom ?? 0)} onChange={(e) => set("openFrom", parseHm(e.target.value))} />
            </Field>
            <Field label="Closes">
              <Input
                type="time"
                disabled={allDay}
                value={formatHm(Math.min(r.openUntil ?? 0, 1439))}
                onChange={(e) => set("openUntil", parseHm(e.target.value))}
              />
            </Field>
            <label className="flex items-end gap-2 pb-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => setR((x) => ({ ...x, openFrom: e.target.checked ? 0 : 480, openUntil: e.target.checked ? 1440 : 1080 }))}
              />
              Available 24h (allows multi-day bookings)
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {DAY_NAMES.map((d, i) => {
              const on = r.openDays?.includes(i);
              return (
                <button
                  type="button"
                  key={d}
                  onClick={() => set("openDays", on ? r.openDays!.filter((x) => x !== i) : [...(r.openDays ?? []), i].sort())}
                  className={cx("rounded-md px-2.5 py-1 text-xs", on ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-500")}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Booking rules</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Min length (min)">
              <Input {...num("minDurationMins")} min={5} required />
            </Field>
            <Field label="Max length (min)">
              <Input {...num("maxDurationMins")} min={5} required />
            </Field>
            <Field label="Notice needed (min)" hint="e.g. 1440 = 24h">
              <Input {...num("minNoticeMins")} min={0} required />
            </Field>
            <Field label="Bookable up to (days)">
              <Input {...num("maxAdvanceDays")} min={1} required />
            </Field>
            <Field label="Buffer between (min)" hint="Cleaning / handover">
              <Input {...num("bufferMins")} min={0} required />
            </Field>
            <Field label="Concurrent bookings" hint=">1 for pooled resources">
              <Input {...num("concurrency")} min={1} required />
            </Field>
            <Field label="Restrict to departments" hint="Blank = everyone" className="sm:col-span-2">
              <Input
                value={(r.allowedDepartments ?? []).join(", ")}
                onChange={(e) => set("allowedDepartments", e.target.value.split(",").map((s) => s.trim()).filter(Boolean))}
                placeholder="e.g. Sales, Leadership"
              />
            </Field>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!r.requiresApproval} onChange={(e) => set("requiresApproval", e.target.checked)} />
            Requests need admin approval
          </label>
        </section>

        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {r.id ? "Save" : "Add resource"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
