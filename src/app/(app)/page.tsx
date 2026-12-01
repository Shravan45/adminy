"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Assistant } from "@/components/assistant";
import { BookingList, type BookingRow } from "@/components/booking-list";
import { Button, Card, Spinner, TYPE_ICONS, TYPE_LABELS } from "@/components/ui";

export default function HomePage() {
  const { user } = useApp();
  const nowIso = useState(() => new Date().toISOString())[0];
  const { data, loading, reload } = useApi<BookingRow[]>(`/api/bookings?scope=mine&from=${encodeURIComponent(nowIso)}&limit=5`);
  const upcoming = data?.filter((b) => b.status === "CONFIRMED" || b.status === "PENDING");
  const pending = useApi<BookingRow[]>(user.role === "ADMIN" ? "/api/bookings?scope=all&status=PENDING" : null);
  const hour = new Date().getHours();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Good {hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}, {user.name.split(" ")[0]}
        </h1>
        <p className="text-sm text-slate-500">What do you need today?</p>
      </div>

      {user.role === "ADMIN" && !!pending.data?.length && (
        <Link href="/admin/bookings" className="block rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 hover:bg-amber-100">
          <strong>{pending.data.length}</strong> booking request{pending.data.length > 1 ? "s" : ""} waiting for your approval →
        </Link>
      )}

      <Assistant onBooked={reload} />

      <div className="grid gap-3 sm:grid-cols-5">
        {["ROOM", "CAR", "CATERING", "EQUIPMENT", "DESK"].map((t) => (
          <Link key={t} href="/book">
            <Card className="p-4 text-center transition hover:border-indigo-300 hover:shadow">
              <div className="text-2xl">{TYPE_ICONS[t]}</div>
              <div className="mt-1 text-sm font-medium">{TYPE_LABELS[t]}</div>
            </Card>
          </Link>
        ))}
      </div>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">Your upcoming bookings</h2>
          <Link href="/bookings">
            <Button variant="ghost" size="sm">
              See all →
            </Button>
          </Link>
        </div>
        {loading && !data ? (
          <div className="flex justify-center p-8 text-slate-400">
            <Spinner />
          </div>
        ) : (
          <BookingList bookings={upcoming ?? []} onChange={reload} empty="Nothing coming up. Try Quick book above." />
        )}
      </section>
    </div>
  );
}
