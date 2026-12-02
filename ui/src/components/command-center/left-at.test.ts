// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHORT_AWAY_MS, trackLeftAt } from "./left-at";

const KEY = "paperclip.commandCenter.leftAt.c1";
const T = (h: number, m = 0) => new Date(2026, 11, 1, h, m).getTime();
let visibility: DocumentVisibilityState = "visible";

function setVisible(v: DocumentVisibilityState) {
  visibility = v;
  document.dispatchEvent(new Event("visibilitychange"));
}
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? "null");

describe("trackLeftAt", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("case A: a tab opened at 08:00 and hidden until 15:00 shows 08:00 when it is back", () => {
    vi.setSystemTime(T(8));
    const shown: (number | null)[] = [];
    const stop = trackLeftAt("c1", (t) => shown.push(t));
    expect(shown).toEqual([null]); // first visit: "Today so far"
    vi.setSystemTime(T(8, 1));
    setVisible("hidden");
    expect(stored()).toEqual({ at: T(8, 1), shown: null });
    vi.setSystemTime(T(15));
    vi.advanceTimersByTime(60 * 60_000); // no timer writes while hidden
    expect(stored()).toEqual({ at: T(8, 1), shown: null });
    setVisible("visible");
    expect(shown).toEqual([null, T(8, 1)]);
    stop();
  });

  it("case B: a reload at 15:00 after coming back keeps 08:00", () => {
    localStorage.setItem(KEY, JSON.stringify({ at: T(8, 1), shown: null }));
    vi.setSystemTime(T(15));
    let shown: number | null = -1;
    const stop = trackLeftAt("c1", (t) => { shown = t; });
    expect(shown).toBe(T(8, 1));
    vi.setSystemTime(T(15, 0) + 10_000);
    window.dispatchEvent(new Event("pagehide")); // the reload
    stop();
    expect(stored()).toEqual({ at: T(15) + 10_000, shown: T(8, 1) });
    vi.setSystemTime(T(15) + 12_000);
    const again: (number | null)[] = [];
    trackLeftAt("c1", (t) => again.push(t))();
    expect(again).toEqual([T(8, 1)]);
  });

  it("a switch away shorter than SHORT_AWAY_MS keeps the time shown; a longer one shows when the page was left", () => {
    localStorage.setItem(KEY, JSON.stringify({ at: T(9, 40), shown: null }));
    vi.setSystemTime(T(11));
    const shown: (number | null)[] = [];
    const stop = trackLeftAt("c1", (t) => shown.push(t));
    vi.setSystemTime(T(11, 30));
    setVisible("hidden");
    vi.setSystemTime(T(11, 30) + SHORT_AWAY_MS - 1000);
    setVisible("visible");
    expect(shown).toEqual([T(9, 40), T(9, 40)]);
    vi.setSystemTime(T(12));
    setVisible("hidden");
    vi.setSystemTime(T(12) + SHORT_AWAY_MS);
    setVisible("visible");
    expect(shown).toEqual([T(9, 40), T(9, 40), T(12)]);
    stop();
  });

  it("writes nothing on open or while visible, and nothing again from a hidden page", () => {
    vi.setSystemTime(T(10));
    const stop = trackLeftAt("c1", () => {});
    vi.advanceTimersByTime(10 * 60_000);
    expect(localStorage.getItem(KEY)).toBeNull();
    setVisible("hidden");
    const first = localStorage.getItem(KEY);
    vi.setSystemTime(T(11));
    window.dispatchEvent(new Event("pagehide"));
    stop();
    expect(localStorage.getItem(KEY)).toBe(first);
  });

  it("reads the first build's bare number, and storage that throws reads as no time", () => {
    localStorage.setItem(KEY, String(T(9)));
    vi.setSystemTime(T(10));
    const shown: (number | null)[] = [];
    trackLeftAt("c1", (t) => shown.push(t))();
    expect(shown).toEqual([T(9)]);
    // Blocked site data: reading window.localStorage itself throws.
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
    const blocked: (number | null)[] = [];
    expect(() => trackLeftAt("c1", (t) => blocked.push(t))()).not.toThrow();
    expect(blocked).toEqual([null]);
  });
});
