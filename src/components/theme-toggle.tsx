"use client";
import { useSyncExternalStore } from "react";

type Mode = "system" | "light" | "dark";
const ORDER: Mode[] = ["system", "light", "dark"];
const ICON: Record<Mode, string> = { system: "◐", light: "☀", dark: "☾" };
const EVENT = "themechange";

/**
 * Runs inline in <head> before first paint (no flash of the wrong theme).
 * Keep in sync with applyTheme() below.
 */
export const themeScript = `(function(){try{var m=localStorage.getItem("theme")||"system";var d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.dataset.theme=m;}catch(e){}})();`;

function applyTheme(mode: Mode) {
  const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.dataset.theme = mode;
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const media = matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => document.documentElement.dataset.theme === "system" && applyTheme("system");
  media.addEventListener("change", onSystem);
  window.addEventListener(EVENT, cb);
  return () => {
    media.removeEventListener("change", onSystem);
    window.removeEventListener(EVENT, cb);
  };
}

const getMode = () => (document.documentElement.dataset.theme as Mode) || "system";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const mode = useSyncExternalStore(subscribe, getMode, () => "system" as Mode);
  const next = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length];
  return (
    <button
      type="button"
      onClick={() => {
        try {
          localStorage.setItem("theme", next);
        } catch {}
        applyTheme(next);
      }}
      className={`rounded-lg px-2 py-1.5 text-sm text-slate-500 hover:bg-slate-100 ${className}`}
      title={`Theme: ${mode} (click for ${next})`}
      aria-label={`Theme: ${mode}. Switch to ${next}`}
    >
      {ICON[mode]} <span className="hidden capitalize sm:inline">{mode}</span>
    </button>
  );
}
