// The window's only way to do anything: PopFocus's own commands, each
// validated in Rust. Outside Tauri (a plain browser, for design review) a small
// in-memory stand-in answers instead, so screens can be checked without Windows.

import type { CarePlan, Reminder } from "./care";
import type { Chime } from "./chime";
import type { Mock } from "./mock";
import type { TubColor } from "./tubs";

export type Mode = "attended" | "supervising";
export type Size = "icon" | "compact" | "full";
export type Theme = "light" | "dark";
export type Look = "full" | "simple";
export type SmallButton = "pause" | "theme" | "settings" | "none";
export type PauseReason = "user" | "idle" | "lock" | "sleep";

export interface OpenView {
  client_id: string;
  client: string;
  type_id: string;
  work_type: string;
  mode: Mode;
  task: string;
  planned_min: number | null;
  elapsed_ms: number;
  paused: boolean;
  pause_reason: PauseReason | null;
}
export interface QuickView {
  index: number;
  client_id: string;
  client: string;
  type_id: string;
  work_type: string;
  mode: Mode;
}
export interface ItemView {
  id: string;
  name: string;
  excluded: boolean;
  archived: boolean;
  lane: string | null;
}
export interface Totals {
  today_min: number;
  week_min: number;
  today_by_client: [string, number][];
  week_by_client: [string, number][];
  week_by_type: [string, number][];
  week_retro_min: number;
  week_supervising_min: number;
  week_excluded_min: number;
}
export interface Snapshot {
  configured: boolean;
  user: string;
  log_folder: string | null;
  suggested_folder: string | null;
  size: Size;
  /** Where the page draws in its window, and the panel's place. Only the app has one. */
  view?: { ox: number; oy: number; px: number; py: number; ph: number };
  theme: Theme;
  look: Look;
  popcorn: boolean;
  on_return: "quiet" | "open" | "off";
  close: "ask" | "hide" | "quit";
  care: CarePlan;
  popup: boolean;
  chime: Chime;
  chime_volume: number;
  small_button: SmallButton;
  tub_color: TubColor;
  suggest: boolean;
  voice: boolean;
  pour: boolean;
  tour_done: boolean;
  learned: number;
  call: string | null;
  exe: string;
  open: OpenView | null;
  last: QuickView | null;
  /** Up to three to switch to, most recent first, without the one that's running. */
  recent: QuickView[];
  quick: QuickView[];
  clients: ItemView[];
  types: ItemView[];
  archived: ItemView[];
  totals: Totals;
  today_live_min: number;
  week_live_min: number;
  week_plan_h: number;
  pending: number;
  last_error: string | null;
  last_logged: string | null;
  shortcut_errors: string[];
  hide_from_capture: boolean;
  drift_min: number | null;
  autostart: boolean;
  version: string;
}

export interface WeekView {
  from: string;
  clients: [string, number][];
  total_min: number;
  gaps: { start_ms: number; minutes: number }[];
}

export type PfEvent =
  | { kind: "auto_paused"; reason: PauseReason }
  | { kind: "alarm" }
  | { kind: "nudge" }
  | { kind: "care"; reminder: Reminder }
  | { kind: "care_done" }
  | { kind: "suggest"; client_id: string; client: string; reason: string; since_ms: number }
  | { kind: "pour" }
  | { kind: "returned"; has_block: boolean };

export const inTauri = "__TAURI_INTERNALS__" in window;

let mock: Mock | null = null;
async function getMock(): Promise<Mock> {
  if (!mock) mock = new (await import("./mock")).Mock();
  return mock;
}

export async function call<T = Snapshot>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (inTauri) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<T>(cmd, args);
  }
  return (await getMock()).call(cmd, args) as T;
}

export async function on(name: "pf-event", cb: (e: PfEvent) => void): Promise<void>;
export async function on(name: "pf-open", cb: (view: string) => void): Promise<void>;
export async function on(name: "pf-blank", cb: () => void): Promise<void>;
export async function on(name: "pf-changed", cb: () => void): Promise<void>;
export async function on(name: "pf-hover", cb: (h: { over: boolean; left: boolean }) => void): Promise<void>;
export async function on(name: string, cb: (p: never) => void): Promise<void> {
  if (!inTauri) return;
  const { listen } = await import("@tauri-apps/api/event");
  await listen(name, (e) => cb(e.payload as never));
}

export async function pickFolder(): Promise<string | null> {
  if (!inTauri) return "C:\\Users\\you\\Documents\\PopFocus";
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ directory: true, multiple: false, title: "Where should PopFocus keep your log?" });
  return typeof r === "string" ? r : null;
}

export async function startDrag(): Promise<void> {
  if (!inTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().startDragging();
}
