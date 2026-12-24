// The demo: plays the person's own settings back to them, one at a time, on a
// practice bucket. Nothing in it is logged. This file only decides what gets
// shown and what the card says; main.ts draws it.

import type { PfEvent, Snapshot } from "./api";
import { CARE, everyLabel, timeLabel, type Reminder } from "./care";
import { CHIMES } from "./chime";
import { tubOf } from "./tubs";

export const DEMO_MS = 5000;

export interface DemoStep {
  title: string;
  text: string;
  /** How full the day is, 1 being the daily target. */
  day?: number;
  /** Draw the small bucket instead. */
  small?: boolean;
  event?: PfEvent;
  /** A guided breath on the tub. */
  breathe?: boolean;
  pour?: boolean;
  /** Opens the card in the corner. */
  popup?: Reminder;
  /** Plays the break sound they chose. */
  sound?: boolean;
}

export function demoSteps(s: Snapshot, now = Date.now()): DemoStep[] {
  const out: DemoStep[] = [];
  const plain = s.look === "simple", fills = !plain && s.popcorn, h = s.week_plan_h / 5;
  const mode = s.theme === "dark" ? "Dark" : "Light";
  out.push({
    title: plain ? `${mode}, Simple` : `${mode}, with a ${tubOf(s.tub_color).name.toLowerCase()} tub`,
    text: fills ? "It fills with popcorn as you work. This is a third of a day." : "The thin line under the clock shows today's hours. This is a third of a day.",
    day: 0.33,
  });

  const on = CARE.filter((c) => s.care[c.key] !== null);
  const chime = CHIMES.find((c) => c.id === s.chime);
  const extra = [s.popup ? "a card in the corner" : "", chime && chime.id !== "none" ? `the ${chime.name.toLowerCase()} sound` : ""].filter(Boolean).join(" and ");
  const how = extra ? `The label turns gold, with ${extra}.` : "The label turns gold. No sound and no card, because both are off.";
  const ask = (r: Reminder, title: string, text: string): DemoStep => ({ title, text, event: { kind: "care", reminder: r }, popup: s.popup ? r : undefined, sound: true });
  for (const c of on) {
    const v = s.care[c.key] as number;
    out.push(ask(c.id, `${c.name}, ${c.id === "wrap_up" ? `at ${timeLabel(v)}` : `every ${everyLabel(v)}${v > 60 && v % 60 ? " min" : ""}`}`, how));
    if (c.id === "breathe") out.push({ title: "If you press Start", text: "The tub breathes with you for one minute.", breathe: true });
  }
  if (!on.length) out.push(ask("water", "Your break reminders are off", `This is what one would do. ${how} Turn them on in the Breaks tab.`));

  const b = s.small_button;
  out.push({
    title: "Shrunk down",
    text: b === "none" ? "No button on it, as you chose. Point at it for your last tickets. Click it to open it." : `Your one button is ${b === "pause" ? "Pause" : b === "theme" ? "light or dark" : "Settings"}. Point at it for your last tickets. Click it to open it.`,
    small: true,
  });
  if (s.on_return !== "off")
    out.push({ title: "When you come back", text: s.on_return === "open" ? "You were away, so it paused. A small or hidden bucket opens itself to ask." : "You were away, so it paused. It asks on the label, and you can answer there at any size.", event: { kind: "returned", has_block: true } });
  if (s.drift_min) out.push({ title: `Every ${s.drift_min} minutes on one client`, text: "No answer in 20 seconds counts as yes.", event: { kind: "nudge" } });
  const other = s.quick.find((q) => q.client_id !== s.quick[0]?.client_id) ?? s.clients[1];
  if (s.suggest) {
    const id = other ? ("client_id" in other ? other.client_id : other.id) : "luna", name = other ? ("client" in other ? other.client : other.name) : "Luna";
    out.push({ title: "It looks like another client", text: "It saw the name in the window in front. Switch moves the time over. No changes nothing.", event: { kind: "suggest", client_id: id, client: name, reason: "Just an example", since_ms: now - 6 * 60_000 } });
  }
  if (s.pour) out.push({ title: "Friday, after 3 PM", text: "It offers to pour the week out by client.", pour: true });
  out.push({ title: "A planned block runs out", text: "This one always beeps, because you asked for a stop time. Click the tub to quiet it.", event: { kind: "alarm" } });
  out.push({ title: "Past your day", text: fills ? `Over ${h} hours, the popcorn spills. Nothing else happens.` : `Over ${h} hours, the line is full. Nothing else happens.`, day: 1.22 });
  return out;
}
