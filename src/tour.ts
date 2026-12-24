// The walkthrough: learn by doing, on a practice bucket. Nothing in it is
// logged. Each step points at the real part, and the step finishes when you
// have done the thing.

import type { Snapshot } from "./api";

export interface Step {
  title: string;
  text: string;
  /** Said instead once the panel is open. */
  opened?: string;
  /** What the ring goes around. */
  at: string;
  /** Finished when this is true. Without it, the step waits for Next. */
  done?: (s: Snapshot, seenSmall: boolean) => boolean;
}

const on = (s: Snapshot, i: number) => !!s.open && s.quick[i]?.client_id === s.open.client_id && s.quick[i]?.type_id === s.open.type_id;

export const STEPS: Step[] = [
  { title: "This tub is your day", text: "It fills with popcorn as you work. This is a practice tub, so nothing you do here is logged.", at: "[data-tub]" },
  { title: "Tickets are your clients", text: "Tap ticket 1 to start the clock.", at: '[data-act="quick"][data-i="0"]', done: (s) => on(s, 0) },
  { title: "Now switch", text: "Tap ticket 2. The first block closes and the next one opens at the same second. You never press stop.", at: '[data-act="quick"][data-i="1"]', done: (s) => on(s, 1) },
  { title: "Step away", text: "Press pause. Or just walk off: after 5 quiet minutes it pauses itself, back to when you stopped.", at: '[data-act="pause"]', done: (s) => !!s.open?.paused },
  { title: "Make it small", text: "Shrink it, then click the little bucket to come back. It stays whatever size you leave it.", at: '[data-act="shrink"]', done: (s, small) => small && s.size !== "icon" },
  { title: "The rest is behind the dots", text: "Totals, time you forgot, break reminders and settings. Click them to look around.", opened: "Try the tabs above. Nothing you change here is kept. Press Next when you're done.", at: '[data-act="panel"]' },
  { title: "Leaving", text: "The red x asks. Hide keeps it running in the tray. Quit logs what's running and closes it.", at: ".hide-x" },
];

/** The first step from `i` that isn't already done. */
export function advance(i: number, s: Snapshot, small: boolean): number {
  return STEPS[i]?.done?.(s, small) ? i + 1 : i;
}
