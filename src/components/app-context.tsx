"use client";
import { createContext, useContext, type ReactNode } from "react";

export type SessionUser = { id: string; name: string; email: string; role: "ADMIN" | "USER"; department: string | null };
export type OrgSettings = { orgName: string; timezone: string; maxActiveBookingsPerUser: number; maxHoursPerUserPerWeek: number };

const Ctx = createContext<{ user: SessionUser; settings: OrgSettings } | null>(null);

export function AppProvider({ value, children }: { value: { user: SessionUser; settings: OrgSettings }; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
