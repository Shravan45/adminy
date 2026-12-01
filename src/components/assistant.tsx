"use client";
import { useState } from "react";
import { api, ApiClientError } from "@/lib/client";
import { useApp } from "./app-context";
import { BookingModal, type BookableResource } from "./booking-form";
import { timeRange } from "./booking-list";
import { Badge, Button, Card, Input, Spinner, TYPE_ICONS } from "./ui";

type Suggestion = {
  resourceId: string;
  resourceName: string;
  resourceType: string;
  location: string | null;
  capacity: number | null;
  requiresApproval: boolean;
  startsAt: string;
  endsAt: string;
  exactMatch: boolean;
};
type Reply = {
  reply: string;
  intent: { title: string | null; attendees: number | null };
  suggestions: Suggestion[];
};

const EXAMPLES = [
  "Room for 6 people tomorrow at 2pm for an hour, needs video",
  "A car on Friday morning to visit a client",
  "Lunch for 12 next Tuesday at 12:30",
];

/**
 * Natural-language booking. The model interprets the request; suggestions come
 * from the real rule engine; nothing is booked until the user confirms.
 */
export function Assistant({ onBooked }: { onBooked: () => void }) {
  const { settings } = useApp();
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [reply, setReply] = useState<Reply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ resource: BookableResource; s: Suggestion } | null>(null);

  async function ask(text = message) {
    if (!text.trim()) return;
    setMessage(text);
    setLoading(true);
    setError(null);
    setReply(null);
    try {
      setReply(await api<Reply>("/api/assistant", { body: { message: text } }));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "The assistant is unavailable right now.");
    } finally {
      setLoading(false);
    }
  }

  async function pick(s: Suggestion) {
    const resource = await api<BookableResource>(`/api/resources/${s.resourceId}`);
    setPicked({ resource, s });
  }

  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-lg">✨</span>
        <h2 className="font-semibold">Quick book</h2>
        <span className="text-xs text-slate-400">Describe what you need in plain English</span>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
      >
        <Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder={EXAMPLES[0]} />
        <Button type="submit" loading={loading}>
          Find
        </Button>
      </form>
      {!reply && !loading && !error && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => (
            <button key={ex} onClick={() => ask(ex)} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-200">
              {ex}
            </button>
          ))}
        </div>
      )}
      {loading && (
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
          <Spinner className="h-4 w-4" /> Checking availability…
        </div>
      )}
      {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
      {reply && (
        <div className="mt-4 space-y-2">
          <p className="text-sm text-slate-700">{reply.reply}</p>
          {reply.suggestions.map((s) => (
            <div key={s.resourceId + s.startsAt} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3">
              <span className="text-xl">{TYPE_ICONS[s.resourceType]}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm font-medium">
                  {s.resourceName}
                  {!s.exactMatch && <Badge tone="PENDING">Nearby time</Badge>}
                  {s.requiresApproval && <Badge tone="x">Needs approval</Badge>}
                </div>
                <div className="text-xs text-slate-500">
                  {timeRange(s, settings.timezone)}
                  {s.capacity ? ` · ${s.capacity} max` : ""}
                  {s.location ? ` · ${s.location}` : ""}
                </div>
              </div>
              <Button size="sm" onClick={() => pick(s)}>
                Review & book
              </Button>
            </div>
          ))}
        </div>
      )}
      {picked && (
        <BookingModal
          resource={picked.resource}
          draft={{
            title: reply?.intent.title ?? "",
            attendees: reply?.intent.attendees,
            startsAt: new Date(picked.s.startsAt),
            endsAt: new Date(picked.s.endsAt),
          }}
          onClose={() => setPicked(null)}
          onSaved={() => {
            setReply(null);
            setMessage("");
            onBooked();
          }}
        />
      )}
    </Card>
  );
}
