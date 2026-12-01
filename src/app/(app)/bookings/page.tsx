"use client";
import { useState } from "react";
import Link from "next/link";
import { useApi } from "@/lib/client";
import { BookingList, type BookingRow } from "@/components/booking-list";
import { Button, cx, PageHeader, Spinner } from "@/components/ui";

export default function MyBookingsPage() {
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const nowIso = useState(() => new Date().toISOString())[0];
  const { data, loading, reload } = useApi<BookingRow[]>(
    tab === "upcoming" ? `/api/bookings?scope=mine&from=${encodeURIComponent(nowIso)}` : `/api/bookings?scope=mine&limit=100`,
  );
  const rows =
    tab === "upcoming"
      ? data?.filter((b) => b.status === "PENDING" || b.status === "CONFIRMED")
      : data?.filter((b) => new Date(b.endsAt) < new Date() || b.status === "CANCELLED" || b.status === "REJECTED");

  return (
    <div>
      <PageHeader
        title="My bookings"
        actions={
          <Link href="/book">
            <Button>New booking</Button>
          </Link>
        }
      />
      <div className="mb-4 flex gap-1 border-b border-slate-200">
        {(["upcoming", "past"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cx(
              "-mb-px border-b-2 px-3 py-2 text-sm capitalize",
              tab === t ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-500",
            )}
          >
            {t === "past" ? "History" : t}
          </button>
        ))}
      </div>
      {loading && !data ? (
        <div className="flex justify-center p-12 text-slate-400">
          <Spinner />
        </div>
      ) : (
        <BookingList
          bookings={rows ?? []}
          onChange={reload}
          empty={tab === "upcoming" ? "Nothing booked yet. Head to Book to reserve something." : "No past bookings."}
        />
      )}
    </div>
  );
}
