"use client";
import { useState } from "react";
import { useApi } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { BookingList, type BookingRow } from "@/components/booking-list";
import { Button, Card, PageHeader, Select, Spinner } from "@/components/ui";

type Option = { id: string; name: string };

export default function AdminBookingsPage() {
  const { settings } = useApp();
  const pending = useApi<BookingRow[]>("/api/bookings?scope=all&status=PENDING");
  const [status, setStatus] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [userId, setUserId] = useState("");
  const qs = new URLSearchParams({ scope: "all", limit: "200", ...(status && { status }), ...(resourceId && { resourceId }), ...(userId && { userId }) });
  const history = useApi<BookingRow[]>(`/api/bookings?${qs}`);
  const resources = useApi<Option[]>("/api/resources?includeInactive=true");
  const users = useApi<Option[]>("/api/users");

  const reloadAll = () => {
    pending.reload();
    history.reload();
  };

  function exportCsv() {
    const rows = [
      ["id", "resource", "type", "title", "user", "department", "status", "starts_at", "ends_at", "attendees", "checked_in", "created_at"],
      ...(history.data ?? []).map((b) => [
        b.id,
        b.resource.name,
        b.resource.type,
        b.title,
        b.user.name,
        b.user.department ?? "",
        b.status,
        b.startsAt,
        b.endsAt,
        b.attendees ?? "",
        b.checkedInAt ? "yes" : "no",
        b.createdAt,
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `bookings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  return (
    <div className="space-y-8">
      <PageHeader title="Bookings & approvals" subtitle={`All times in ${settings.timezone}.`} />

      <section>
        <h2 className="mb-2 font-semibold">
          Waiting for approval {pending.data?.length ? <span className="text-amber-600">({pending.data.length})</span> : null}
        </h2>
        {pending.loading && !pending.data ? (
          <Spinner />
        ) : (
          <BookingList bookings={pending.data ?? []} onChange={reloadAll} showUser adminActions empty="No requests waiting. 🎉" />
        )}
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Usage history</h2>
          <Button variant="secondary" size="sm" onClick={exportCsv} disabled={!history.data?.length}>
            Export CSV
          </Button>
        </div>
        <Card className="mb-3 grid gap-2 p-3 sm:grid-cols-3">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {["CONFIRMED", "PENDING", "CANCELLED", "REJECTED"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
          <Select value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
            <option value="">All resources</option>
            {resources.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
          <Select value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">All users</option>
            {users.data?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </Card>
        {history.loading && !history.data ? (
          <Spinner />
        ) : (
          <BookingList bookings={history.data ?? []} onChange={reloadAll} showUser adminActions empty="No bookings match." />
        )}
      </section>
    </div>
  );
}
