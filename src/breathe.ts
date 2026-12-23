// Guided breathing on the bucket's label. Patterns and their honest one-line
// notes come from Recruiter OS (R-86, docs/vision/wellbeing.md).

export type PatternId = "sigh" | "box" | "steady" | "478";
export type Kind = "in" | "hold" | "low" | "out";
interface Phase { word: string; seconds: number; kind: Kind }
export interface Pattern { name: string; note: string; phases: Phase[] }

export const PATTERNS: Record<PatternId, Pattern> = {
  sigh: {
    name: "Cyclic sigh",
    note: "Two breaths in, one long breath out. It lifted mood most in a small 2023 Stanford study.",
    phases: [{ word: "breathe in", seconds: 2, kind: "in" }, { word: "a little more", seconds: 1, kind: "in" }, { word: "long breath out", seconds: 6, kind: "out" }],
  },
  box: {
    name: "Box",
    note: "In, hold, out, hold, four counts each. Simple and steady.",
    phases: [{ word: "breathe in", seconds: 4, kind: "in" }, { word: "hold", seconds: 4, kind: "hold" }, { word: "breathe out", seconds: 4, kind: "out" }, { word: "hold", seconds: 4, kind: "low" }],
  },
  steady: {
    name: "Steady",
    note: "About five and a half breaths a minute, in and out the same length.",
    phases: [{ word: "breathe in", seconds: 5.5, kind: "in" }, { word: "breathe out", seconds: 5.5, kind: "out" }],
  },
  "478": {
    name: "4-7-8",
    note: "In for 4, hold for 7, out for 8. Popular, with little research behind it.",
    phases: [{ word: "breathe in", seconds: 4, kind: "in" }, { word: "hold", seconds: 7, kind: "hold" }, { word: "breathe out", seconds: 8, kind: "out" }],
  },
};
export const SETTLE_S = 3;
export const SESSION_S = 60;

export interface Breath { word: string; left: number; /** 0 empty lungs, 1 full */ air: number; done: boolean }

/** Where the breath is `t` seconds after pressing Start. Ends on a finished cycle, never mid breath. */
export function breathAt(id: PatternId, t: number): Breath {
  if (t < SETTLE_S) return { word: "shoulders down", left: Math.ceil(SETTLE_S - t), air: 0, done: false };
  const phases = PATTERNS[id].phases;
  const cycle = phases.reduce((n, p) => n + p.seconds, 0);
  const total = Math.ceil(SESSION_S / cycle) * cycle;
  const el = t - SETTLE_S;
  if (el >= total) return { word: "nicely done", left: 0, air: 0, done: true };
  let at = el % cycle;
  const inTotal = phases.filter((p) => p.kind === "in").reduce((n, p) => n + p.seconds, 0);
  let inhaled = 0;
  for (const p of phases) {
    if (at < p.seconds) {
      const k = at / p.seconds;
      const air = p.kind === "in" ? (inhaled + at) / inTotal : p.kind === "hold" ? 1 : p.kind === "low" ? 0 : 1 - k;
      return { word: p.word, left: Math.ceil(p.seconds - at), air, done: false };
    }
    at -= p.seconds;
    if (p.kind === "in") inhaled += p.seconds;
  }
  return { word: phases[0].word, left: 0, air: 0, done: false };
}
