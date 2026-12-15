import type { CutList, Removal, Word } from "./types.js";

const CONTEXT = 10;

/** µs as m:ss.s, or h:mm:ss.s from an hour. */
export function timecode(us: number): string {
  const tenths = Math.round(us / 100_000);
  const h = Math.floor(tenths / 36_000);
  const m = Math.floor((tenths % 36_000) / 600);
  const s = ((tenths % 600) / 10).toFixed(1).padStart(4, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

const say = (ws: readonly Word[]) => `"${ws.map((w) => w.text).join(" ")}"`;

function line(r: Removal): string {
  const len = ((r.end_us - r.start_us) / 1e6).toFixed(1);
  return `${r.id}  ${timecode(r.start_us)}  ${len} s  ${r.kind}  apply: ${r.apply ? "yes" : "no"}`;
}

/**
 * The review report: totals; then CHECK (removals marked check and every note, by time) with the
 * words cut and up to ten words either side; then REMOVED, one line per other removal.
 */
export function formatReport(cut: CutList, words: readonly Word[]): string {
  const applied = cut.removals.filter((r) => r.apply);
  const sum = (rs: readonly Removal[]) => rs.reduce((n, r) => n + r.end_us - r.start_us, 0);
  const removed = sum(applied);
  const silence = sum(applied.filter((r) => r.kind === "silence"));
  const retakes = sum(applied.filter((r) => r.kind === "retake"));
  const checks = cut.removals.filter((r) => r.check);
  const out = [
    `Footage clean report — ${cut.source.path}`,
    `Source ${timecode(cut.source.duration_us)}   Cleaned ${timecode(cut.source.duration_us - removed)}   Removed ${timecode(removed)} (silence ${timecode(silence)}, retakes ${timecode(retakes)})`,
    `Applied removals: ${applied.length} of ${cut.removals.length}. Items to check: ${checks.length + cut.notes.length}.`,
    "To change one: cinewright footage set <id> keep|cut, then cinewright footage render.",
    "",
    "CHECK",
  ];
  const items: { at: number; text: string[] }[] = [
    ...checks.map((r) => {
      const before = words.filter((w) => w.end_us <= r.start_us).slice(-CONTEXT);
      const inside = words.filter((w) => w.start_us >= r.start_us && w.end_us <= r.end_us);
      const after = words.filter((w) => w.start_us >= r.end_us).slice(0, CONTEXT);
      return {
        at: r.start_us,
        text: [
          line(r),
          `    before: ${say(before)}`,
          `    cut: ${say(inside)}`,
          `    after: ${say(after)}`,
          `    why: ${r.evidence}`,
        ],
      };
    }),
    ...cut.notes.map((n) => ({ at: n.at_us, text: [`note  ${timecode(n.at_us)}  ${n.text}`] })),
  ].sort((a, b) => a.at - b.at);
  if (items.length === 0) out.push("(nothing to check)");
  for (const item of items) out.push(...item.text);
  out.push("", "REMOVED");
  for (const r of cut.removals.filter((x) => !x.check)) out.push(`${line(r)}  ${r.evidence}`);
  return `${out.join("\n")}\n`;
}
