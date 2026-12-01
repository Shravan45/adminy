"use client";
// Thin fetch wrapper for the REST API used by all client components.
import { useCallback, useEffect, useState } from "react";

export type Violation = { code: string; message: string };

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { violations?: Violation[] } & Record<string, unknown>,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined") window.location.href = "/login";
    const e = data.error ?? {};
    throw new ApiClientError(res.status, e.code ?? "UNKNOWN", e.message ?? "Request failed", e.details);
  }
  return data as T;
}

/** Minimal data-fetching hook: { data, error, loading, reload }. Pass null to skip. */
export function useApi<T>(path: string | null) {
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const key = path ? `${path}#${tick}` : null;
  // `key` records which request the state belongs to; while it differs, we're loading
  // (previous data stays visible so lists don't flash during reloads).
  const [state, setState] = useState<{ key?: string; data?: T; error?: ApiClientError }>({});

  useEffect(() => {
    if (!path || !key) return;
    let cancelled = false;
    api<T>(path)
      .then((data) => !cancelled && setState({ key, data }))
      .catch((error) => !cancelled && setState((s) => ({ key, data: s.data, error })));
    return () => {
      cancelled = true;
    };
  }, [path, key]);

  return { data: state.data, error: state.error, loading: !!key && state.key !== key, reload };
}
