"use client";
import { useState } from "react";
import { api, ApiClientError, useApi } from "@/lib/client";
import { formatDateTime } from "@/lib/time";
import { useApp, type OrgSettings } from "@/components/app-context";
import { Button, Card, ErrorBox, Field, Input, PageHeader, Spinner, useToast } from "@/components/ui";

type AuditEvent = { id: string; action: string; entity: string; entityId: string; details: unknown; createdAt: string; actor: { name: string } | null };

export default function SettingsPage() {
  const { settings: tzSettings } = useApp();
  const { data } = useApi<OrgSettings>("/api/settings");
  const audit = useApi<AuditEvent[]>("/api/audit");
  const [draft, setForm] = useState<OrgSettings | null>(null);
  const form = draft ?? data ?? null; // edit a local copy once the user types
  const [error, setError] = useState<ApiClientError | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/settings", { method: "PATCH", body: form });
      toast("Policies saved.");
      audit.reload();
      if (form?.timezone !== data?.timezone || form?.orgName !== data?.orgName) window.location.reload();
    } catch (err) {
      setError(err as ApiClientError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader title="Policies & audit" subtitle="Organisation-wide rules that apply on top of each resource's own rules." />
      <Card className="p-5">
        {!form ? (
          <Spinner />
        ) : (
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <Field label="Organisation name">
              <Input value={form.orgName} onChange={(e) => setForm({ ...form, orgName: e.target.value })} required />
            </Field>
            <Field label="Timezone" hint="Opening hours and dates are interpreted in this timezone">
              <Input value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} placeholder="Europe/London" required />
            </Field>
            <Field label="Max upcoming bookings per employee" hint="Stops people hoarding resources">
              <Input type="number" min={1} value={form.maxActiveBookingsPerUser} onChange={(e) => setForm({ ...form, maxActiveBookingsPerUser: Number(e.target.value) })} />
            </Field>
            <Field label="Max booked hours per employee per week" hint="Admins are exempt from both quotas">
              <Input type="number" min={1} value={form.maxHoursPerUserPerWeek} onChange={(e) => setForm({ ...form, maxHoursPerUserPerWeek: Number(e.target.value) })} />
            </Field>
            <div className="sm:col-span-2">
              <ErrorBox error={error} />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" loading={saving}>
                Save policies
              </Button>
            </div>
          </form>
        )}
      </Card>

      <section>
        <h2 className="mb-2 font-semibold">Audit log</h2>
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">When</th>
                <th className="px-4 py-2 font-medium">Who</th>
                <th className="px-4 py-2 font-medium">Action</th>
                <th className="px-4 py-2 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {audit.data?.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2 whitespace-nowrap text-slate-500">{formatDateTime(e.createdAt, tzSettings.timezone)}</td>
                  <td className="px-4 py-2">{e.actor?.name ?? "System"}</td>
                  <td className="px-4 py-2 font-mono text-xs">{e.action}</td>
                  <td className="max-w-xs truncate px-4 py-2 font-mono text-xs text-slate-400" title={JSON.stringify(e.details)}>
                    {e.details ? JSON.stringify(e.details) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}
