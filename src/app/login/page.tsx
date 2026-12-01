"use client";
import { useState } from "react";
import { api, ApiClientError } from "@/lib/client";
import { Button, Field, Input } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";

const DEMO = [
  { label: "Admin", email: "admin@adminy.dev", password: "password123" },
  { label: "Employee", email: "sam@adminy.dev", password: "password123" },
];

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function login(e?: React.FormEvent, creds = { email, password }) {
    e?.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await api("/api/auth/login", { body: creds });
      window.location.href = "/";
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Login failed");
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 to-slate-100 p-4">
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-xl font-bold text-white">A</span>
          <h1 className="mt-3 text-2xl font-semibold">Adminy</h1>
          <p className="text-sm text-slate-500">Book rooms, cars, catering and more.</p>
        </div>
        <form onSubmit={login} className="space-y-4 rounded-xl border border-slate-200 bg-surface p-6 shadow-sm">
          <Field label="Email">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </Field>
          <Field label="Password">
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <Button type="submit" loading={loading} className="w-full">
            Sign in
          </Button>
        </form>
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-surface/60 p-4 text-center text-sm">
          <div className="mb-2 text-xs font-medium text-slate-500">Demo accounts</div>
          <div className="flex justify-center gap-2">
            {DEMO.map((d) => (
              <Button key={d.label} variant="secondary" size="sm" onClick={() => login(undefined, d)} disabled={loading}>
                Sign in as {d.label}
              </Button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
