import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/server/auth";
import { getSettings } from "@/lib/server/bookings";
import { AppProvider } from "@/components/app-context";
import { Shell } from "@/components/shell";
import { ToastProvider } from "@/components/ui";

// The signed-in shell reads cookies, so it is rendered per request and
// streamed in behind a Suspense boundary (required with Cache Components).
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-slate-400">Loading…</div>}>
      <SignedIn>{children}</SignedIn>
    </Suspense>
  );
}

async function SignedIn({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  // Valid cookie but unknown/deactivated user: clear it on the way to /login.
  if (!user) redirect("/api/auth/logout");
  const s = await getSettings();
  const settings = {
    orgName: s.orgName,
    timezone: s.timezone,
    maxActiveBookingsPerUser: s.maxActiveBookingsPerUser,
    maxHoursPerUserPerWeek: s.maxHoursPerUserPerWeek,
  };
  return (
    <AppProvider value={{ user, settings }}>
      <ToastProvider>
        <Shell>{children}</Shell>
      </ToastProvider>
    </AppProvider>
  );
}
