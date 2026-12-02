import type { Ref } from "react";
import { hhmm, zoneName, type HeaderCounts, type SinceCounts } from "./model";

/** The since line's text: "Since you left at 10:25: 3 done, 1 sent back →", or "Today so far: ..." with no stored time. */
export function sinceText(s: SinceCounts): string {
  return `${s.left ? `Since you left at ${hhmm(s.from)}` : "Today so far"}: ${s.done} done, ${s.sentBack}${s.cut ? " or more" : ""} sent back →`;
}

/*
 * The Command center's top line: live runs, idle agents (names on hover), the "needs you" and "failed"
 * buttons, tasks done today, the since line (opens the day view), and the clock. Used by CommandCenterView.
 * The idle chip's ref is where an idle token walks in from. On a phone the since line moves under the header
 * (`SinceLine`). `since` is the line's text (`sinceText`, or the activity read failed); null leaves the line out.
 */
export function Header({ counts, now, since, onSince, onNeeds, onFailed, idleRef }: {
  counts: HeaderCounts;
  now: number;
  since: string | null;
  onSince: () => void;
  onNeeds: () => void;
  onFailed: () => void;
  idleRef?: Ref<HTMLSpanElement>;
}) {
  return (
    <header className="cc-hd" data-testid="cc-header">
      <span><span className="cc-dot ping" style={{ color: "#3b82f6" }} />{counts.live} live</span>
      <span ref={idleRef} className="idle" title={`No live run right now: ${counts.idle.join(", ") || "nobody"}.`}>
        <span className="cc-dot" style={{ color: "#52525b" }} />{counts.idle.length} idle
      </span>
      {counts.needs > 0 && <button className="n" data-testid="cc-header-needs" onClick={onNeeds}><span className="cc-dot" />{counts.needs} needs you</button>}
      {counts.failed > 0 && <button className="bad" data-testid="cc-header-failed" onClick={onFailed}><span className="cc-dot" />{counts.failed} failed</button>}
      <span>{counts.doneToday} done today</span>
      {since && <button className="since" data-testid="cc-since" onClick={onSince}>{since}</button>}
      <span className="cl">{hhmm(now)} {zoneName(now)}</span>
    </header>
  );
}

/** The since line on a phone: its own row under the header (hidden on a big screen by CSS). */
export function SinceLine({ since, onSince }: { since: string | null; onSince: () => void }) {
  return since ? <button className="cc-since2" data-testid="cc-since2" onClick={onSince}>{since}</button> : null;
}
