import { useEffect, useState } from "react";

/*
 * "Since you left": when Raphant last had the Command center in front of him, per company, on this device, kept in
 * localStorage. The time is written only when the page leaves his sight (the tab is hidden, the page is closed or
 * reloaded, or he goes to another page of the app), never from a hidden tab. Each write also keeps the "left at"
 * time the page was showing then, so a short absence (hidden or gone for less than `SHORT_AWAY_MS`, such as a quick
 * app switch or a reload) keeps that time instead of wiping the line. The time is read when the page opens and
 * each time it becomes visible again. Storage that is blocked or throws reads as "no time", so the header says
 * "Today so far" instead. Used by pages/CommandCenter.tsx and the command-center-redesign story.
 */

/** An absence shorter than this keeps the "left at" time the page showed before it. */
export const SHORT_AWAY_MS = 5 * 60_000;

/** What one write keeps: when the page left sight (`at`), and the "left at" time it was showing then (`shown`). */
type Saved = { at: number; shown: number | null };

const keyOf = (companyId: string) => `paperclip.commandCenter.leftAt.${companyId}`;
const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

function read(companyId: string): Saved | null {
  try {
    const raw = window.localStorage.getItem(keyOf(companyId));
    if (!raw) return null;
    const v: unknown = JSON.parse(raw);
    // A bare number is the format of the first build: a time with no "shown" time.
    if (typeof v === "number") return time(v) ? { at: v, shown: null } : null;
    const o = v as Partial<Saved> | null;
    const at = time(o?.at);
    return at ? { at, shown: time(o?.shown) } : null;
  } catch {
    return null;
  }
}

function write(companyId: string, saved: Saved) {
  try {
    window.localStorage.setItem(keyOf(companyId), JSON.stringify(saved));
  } catch {
    // Blocked storage: the next visit counts from midnight.
  }
}

/** The "left at" time to show now, from the last write: its `shown` time after a short absence, else its `at`. */
export function leftAtFrom(saved: Saved | null, now: number): number | null {
  if (!saved) return null;
  return now - saved.at < SHORT_AWAY_MS ? saved.shown : saved.at;
}

/**
 * Follows one company's "left at" time on this page. Calls `onChange` with the time to show when the page opens
 * and each time it becomes visible again; writes when it is hidden, on `pagehide`, and when stopped. Returns stop.
 */
export function trackLeftAt(companyId: string, onChange: (leftAt: number | null) => void): () => void {
  let shown = leftAtFrom(read(companyId), Date.now());
  let away = document.visibilityState === "hidden";
  onChange(shown);
  const leave = () => {
    if (away) return;
    away = true;
    write(companyId, { at: Date.now(), shown });
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") return leave();
    if (!away) return;
    away = false;
    shown = leftAtFrom(read(companyId), Date.now());
    onChange(shown);
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", leave);
  return () => {
    leave();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", leave);
  };
}

/** The "left at" time (ms) to show, or null on a first visit, with storage blocked, or for no company. */
export function useLeftAt(companyId: string | null): number | null {
  // Read on the first render too, so the header does not start on "Today so far" for one frame.
  const [leftAt, setLeftAt] = useState<number | null>(() => (companyId ? leftAtFrom(read(companyId), Date.now()) : null));
  useEffect(() => {
    if (!companyId) {
      setLeftAt(null);
      return;
    }
    return trackLeftAt(companyId, setLeftAt);
  }, [companyId]);
  return leftAt;
}
