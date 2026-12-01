"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useApp } from "./app-context";
import { api, useApi } from "@/lib/client";
import { cx } from "./ui";
import { ThemeToggle } from "./theme-toggle";

const userNav = [
  { href: "/", label: "Home", icon: "⌂" },
  { href: "/book", label: "Book", icon: "＋" },
  { href: "/bookings", label: "My bookings", icon: "☰" },
];
const adminNav = [
  { href: "/admin/bookings", label: "Bookings & approvals", icon: "✓" },
  { href: "/admin/resources", label: "Resources", icon: "▦" },
  { href: "/admin/users", label: "Users", icon: "☺" },
  { href: "/admin/analytics", label: "Utilisation", icon: "▤" },
  { href: "/admin/settings", label: "Policies & audit", icon: "⚙" },
];

export function Shell({ children }: { children: ReactNode }) {
  const { user, settings } = useApp();
  const path = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  const link = (item: { href: string; label: string; icon: string }) => {
    const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setMenuOpen(false)}
        className={cx(
          "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm",
          active ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100",
        )}
      >
        <span className="w-4 text-center text-slate-400">{item.icon}</span>
        {item.label}
      </Link>
    );
  };

  return (
    <div className="flex min-h-screen">
      <aside
        className={cx(
          "fixed inset-y-0 left-0 z-40 w-60 flex-col border-r border-slate-200 bg-surface p-4 md:flex",
          menuOpen ? "flex" : "hidden",
        )}
      >
        <Link href="/" className="mb-6 flex items-center gap-2 px-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 font-bold text-white">A</span>
          <span className="font-semibold">{settings.orgName}</span>
        </Link>
        <nav className="space-y-1">{userNav.map(link)}</nav>
        {user.role === "ADMIN" && (
          <>
            <div className="mb-1 mt-6 px-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Admin</div>
            <nav className="space-y-1">{adminNav.map(link)}</nav>
          </>
        )}
        <div className="mt-auto border-t border-slate-200 pt-4">
          <div className="px-2 text-sm font-medium">{user.name}</div>
          <div className="px-2 text-xs text-slate-500">
            {user.email} · {user.role === "ADMIN" ? "Admin" : user.department ?? "Employee"}
          </div>
          <button
            className="mt-2 w-full rounded-lg px-2 py-1.5 text-left text-sm text-slate-600 hover:bg-slate-100"
            onClick={async () => {
              await api("/api/auth/logout", { method: "POST" });
              window.location.href = "/login";
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
      {menuOpen && <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMenuOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col md:pl-60">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-surface/80 px-4 py-2.5 backdrop-blur md:px-8">
          <button className="rounded p-1 text-xl md:hidden" onClick={() => setMenuOpen(true)} aria-label="Menu">
            ☰
          </button>
          <span className="text-xs text-slate-400">Times shown in {settings.timezone}</span>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Notifications />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}

type Notification = { id: string; message: string; read: boolean; createdAt: string };

function Notifications() {
  const { data, reload } = useApi<Notification[]>("/api/notifications");
  const [open, setOpen] = useState(false);
  const unread = data?.filter((n) => !n.read).length ?? 0;
  return (
    <div className="relative">
      <button
        className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100"
        aria-label="Notifications"
        onClick={async () => {
          setOpen(!open);
          if (!open && unread) {
            await api("/api/notifications", { method: "POST" });
            reload();
          }
        }}
      >
        🔔
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 rounded-xl border border-slate-200 bg-surface p-2 shadow-lg">
          <div className="px-2 py-1 text-xs font-semibold text-slate-500">Notifications</div>
          {!data?.length && <div className="px-2 py-4 text-sm text-slate-400">Nothing yet.</div>}
          {data?.map((n) => (
            <div key={n.id} className="rounded-lg px-2 py-2 text-sm hover:bg-slate-50">
              <div>{n.message}</div>
              <div className="mt-0.5 text-xs text-slate-400">{new Date(n.createdAt).toLocaleString()}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
