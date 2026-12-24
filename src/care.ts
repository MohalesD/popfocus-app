// The break reminders: what they're called and what the label says.
// When they fire is decided in Rust (core/src/care.rs).

export type Reminder = "look_away" | "stretch" | "walk" | "water" | "breathe" | "wrap_up";
export interface CarePlan {
  look_away_min: number | null;
  stretch_min: number | null;
  walk_min: number | null;
  water_min: number | null;
  breathe_min: number | null;
  wrap_up_at: number | null;
  quiet_start: number;
  quiet_end: number;
  hold_on_calls: boolean;
}

export interface CareDef {
  id: Reminder;
  name: string;
  tip: string;
  /** Label headline, line under it, and the word on the small bucket. */
  ask: string;
  sub: string;
  small: [string, string];
  go: string;
  /** The same button on the small bucket, where only a short word fits. */
  goSmall: string;
  key: keyof CarePlan;
  choices: number[];
  first: number;
}

export const CARE: CareDef[] = [
  { id: "look_away", name: "Look away", ask: "Rest your eyes", sub: "Look far away", small: ["REST", "EYES?"], go: "20 sec", goSmall: "Start", key: "look_away_min", choices: [20, 30, 45, 60], first: 20,
    tip: "Every 20 minutes, look about 20 feet away for 20 seconds. Counts only time at the screen; stepping away resets it." },
  { id: "stretch", name: "Stretch", ask: "Time to stretch", sub: "Neck and wrists", small: ["STRETCH", "NOW?"], go: "Done", goSmall: "Done", key: "stretch_min", choices: [30, 45, 60, 90], first: 45,
    tip: "Shoulders, neck and wrists. Stepping away for 5 minutes counts as one." },
  { id: "walk", name: "Take a walk", ask: "Up for a walk?", sub: "Five minutes", small: ["TAKE A", "WALK?"], go: "Done", goSmall: "Done", key: "walk_min", choices: [60, 90, 120, 180], first: 90,
    tip: "Five minutes on your feet. If a walk and a stretch are due together, you only get the walk." },
  { id: "water", name: "Drink water", ask: "Water break", sub: "Have a sip", small: ["SIP OF", "WATER?"], go: "Done", goSmall: "Done", key: "water_min", choices: [45, 60, 90, 120], first: 60,
    tip: "Counts time at the screen since the last one." },
  { id: "breathe", name: "Breathe", ask: "A minute to breathe?", sub: "", small: ["BREATHE", "NOW?"], go: "Start", goSmall: "Start", key: "breathe_min", choices: [60, 90, 120, 180], first: 120,
    tip: "One guided minute, right on the bucket. The tub breathes with you." },
  { id: "wrap_up", name: "Wrap up", ask: "Wrap up soon?", sub: "Close what's open", small: ["WRAP UP", "SOON?"], go: "Got it", goSmall: "OK", key: "wrap_up_at", choices: [15, 15.5, 16, 16.5, 17, 17.5, 18, 18.5, 19, 20].map((h) => h * 60), first: 17 * 60,
    tip: "Once a day at the time you pick, so the day has an end." },
];

export function timeLabel(m: number): string {
  const h = Math.floor(m / 60) % 24;
  return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export const everyLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60}` : `${m / 60} h`);
