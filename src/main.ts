// PopFocus window: a popcorn bucket. The clock sits on its ticket label, the
// quick switches are tickets standing in the rim, and menus open in a side
// panel beside the bucket. The window never keeps the clock itself: elapsed
// time always comes from Rust, computed from the wall clock.

import { call as callReal, inTauri, on, pickFolder, startDrag, type ItemView, type Mode, type PfEvent, type QuickView, type Size, type Snapshot, type WeekView } from "./api";
import { abbrClient, abbrType, arcSvg, BUCKET, bucketSvg, kernelCount, kernelsSvg, moundSvg, pileSvg, spillSvg, stubSvg } from "./bucket";
import { playing, playSound, setVolume, SOUNDS, stopSound, type Sound } from "./ambience";
import { breathAt, PATTERNS, type PatternId } from "./breathe";
import { CARE, everyLabel, timeLabel, type CarePlan, type Reminder } from "./care";
import { CHIMES, playChime, type Chime } from "./chime";
import { clock, hours, localDate, localTime } from "./format";
import { DEMO_MS, demoSteps, type DemoStep } from "./demo";
import { hideTip, setupTips } from "./tips";
import { paint, TUBS, tubOf } from "./tubs";
import { advance, STEPS } from "./tour";
import type { Mock } from "./mock";
import { latest } from "./whatsnew";

type Tab = "now" | "switch" | "past" | "breaks" | "settings";
type Section = "look" | "tickets" | "lists" | "attention" | "window" | "voice" | "log" | "about";
type Prompt = { kind: "returned"; has_block: boolean } | { kind: "nudge"; until: number } | null;

const app = document.getElementById("app")!;

// Layout (CSS pixels), from the bucket's own corner. core/src/place.rs uses the same numbers.
const BX = 47, BY = 122;
/** Beside the bucket. In the app, Rust moves it to the side with room, and up or down until all of it shows. */
const PANEL = { x: 278, y: 8, w: 300, h: 484 };
/** Room for the walkthrough card under an open panel. */
const TOUR_CARD = 184;
const SMALL = { x: 8, y: 12, w: 96, h: 112 };
/** See-through room beside the bucket for the recent tickets. PAD in src-tauri/src/lib.rs is the same number. */
const PAD = 170;
/** The recent tickets: as tall as the small window lets them be. */
const TRAY = { y: 4, w: PAD - 2, h: 124 };

let snap: Snapshot | null = null;
let tab: Tab = "now";
let ticketsOpen = false;
let prompt: Prompt = null;
let alarm = { on: false, frame: 0, started: 0 };
let error: string | null = null;
/** The recent tickets are showing, on this side of the small bucket. */
let peek: "left" | "right" | null = null;
let peekTimer: ReturnType<typeof setTimeout> | undefined;
/** Just picked one, or dragging: stay shut until the pointer has left. */
let peekQuiet = false;
let hovered = false;
let lastSide: "left" | "right" = "right";
let toastUntil = 0;
let lastLogged: string | null = null;
let lastEsc = 0;
let closing = false; // the x was pressed: hide or quit?
let care: { r: Reminder; until: number } | null = null;
let session: { kind: "breathe" | "look"; from: number; doneAt?: number } | null = null; // a guided minute or 20 seconds
let openSec: Section | null = null;
let renaming: string | null = null;
type SlotDraft = { c: string; t: string; m: Mode };
let slotDraft: SlotDraft[] | null = null;
let pattern: PatternId = "sigh";
let volume = 35;
let offer: { client_id: string; client: string; reason: string; since_ms: number; until: number } | null = null; // "Juno Foods?"
let hearing: "on" | null = null; // listening right now
let pourAsk = false; // Friday: pour the week?
let pour: (WeekView & { back: number }) | null = null;
let pouring = false; // the tipping animation is running
let copied = "";
let toTop = false; // the next render starts at the top of the panel
/** The walkthrough. While it runs, every command goes to a practice bucket. */
let tour: { step: number; small: boolean; open: boolean; mock: Mock } | null = null;

/** The demo: their own settings, played on a practice bucket. */
let demo: { steps: DemoStep[]; i: number; from: number; heldAt: number | null; mock: Mock; popup?: ReturnType<typeof setTimeout> } | null = null;
/** Real moments that came up during practice. They get their turn afterwards. */
let waiting: PfEvent[] = [];
/** Settings save themselves, so the panel says so for a moment. */
let savedUntil = 0;
const SAVES = ["set_settings", "set_quick", "update_item", "add_item", "set_folder", "import_preset"];

/** Where the real window stands. Kept apart from the snapshot, since a practice one knows nothing about windows. */
let view: Snapshot["view"];
async function callApp<T = Snapshot>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await callReal<T>(cmd, args);
  view = (r as Snapshot | null)?.view ?? view;
  return r;
}

async function call<T = Snapshot>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const practice = tour ?? demo;
  if (!practice || ["set_hit_regions", "hide_window", "quit_app", "context_menu"].includes(cmd)) return callApp<T>(cmd, args);
  if (cmd === "set_size") await callApp(cmd, args);
  return practice.mock.call(cmd, args) as T;
}
let editMode = false;
let structureKey = "";
let lastRegions = "";
// Popcorn: kernels already shown, so only new ones pop in.
let shownKernels: number | null = null;
let shownSpill: number | null = null;
const SPILL_PAD = 44;

/** Today's counted hours against the daily target (weekly plan / 5). */
function dayProgress(s: Snapshot) {
  const targetMin = (s.week_plan_h / 5) * 60;
  return targetMin > 0 ? s.today_live_min / targetMin : 0;
}
const simple = (s: Snapshot) => s.look === "simple";
/** How full to draw the tub: zero in Simple, or when popcorn is switched off. */
function dayFill(s: Snapshot) {
  return simple(s) || !s.popcorn ? 0 : dayProgress(s);
}
function popFrom(count: number) {
  const from = shownKernels === null ? Infinity : shownKernels;
  shownKernels = count;
  return from;
}

const draft = { client: "", type: "", mode: "attended" as Mode, planned: null as number | null, task: "", adding: null as null | "client" | "type" };
const retroDraft = { date: localDate(), time: "", minutes: "30", client: "", type: "", mode: "attended" as Mode, task: "" };
const firstDraft = { name: "", folder: "", preset: null as string | null, presetName: "" };

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const glyph = {
  pause: `<svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor"><rect x="1" y="0" width="3" height="12"/><rect x="6" y="0" width="3" height="12"/></svg>`,
  play: `<svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor"><rect x="1" y="0" width="2" height="12"/><rect x="3" y="1" width="2" height="10"/><rect x="5" y="3" width="2" height="6"/><rect x="7" y="5" width="2" height="2"/></svg>`,
  shrink: `<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="9" width="8" height="2"/></svg>`,
  more: `<svg width="14" height="4" viewBox="0 0 14 4" fill="currentColor"><rect x="0" y="0" width="3" height="3"/><rect x="5" y="0" width="3" height="3"/><rect x="10" y="0" width="3" height="3"/></svg>`,
  gear: `<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" fill-rule="evenodd"><path d="M5.6 0h2.8v2l1.3.5L11.2 1l1.9 1.9-1.5 1.5.5 1.2h1.9v2.8h-2l-.5 1.3 1.5 1.5-1.9 1.9-1.5-1.5-1.2.5V14H5.6v-2l-1.3-.5L2.8 13 .9 11.1l1.5-1.5L1.9 8.4H0V5.6h2l.5-1.3L1 2.8.9 2.9 2.8 1l1.5 1.5L5.6 2zM7 4.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z"/></svg>`,
  mic: `<svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor"><path d="M3 0h4v7H3zM0 5h1.5v3h7V5H10v4.5H5.8V12H4.2V9.5H0z"/></svg>`,
  // Sun in light mode, moon in dark: the switch says which mode is on.
  sun: `<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><rect x="5" y="5" width="4" height="4"/><rect x="6" y="0" width="2" height="3"/><rect x="6" y="11" width="2" height="3"/><rect x="0" y="6" width="3" height="2"/><rect x="11" y="6" width="3" height="2"/><rect x="2" y="2" width="2" height="2"/><rect x="10" y="2" width="2" height="2"/><rect x="2" y="10" width="2" height="2"/><rect x="10" y="10" width="2" height="2"/></svg>`,
  moon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><path d="M8.5 1a6 6 0 1 0 4.5 9.6A5 5 0 0 1 8.5 1z"/></svg>`,
};

function clockHtml(ms: number | null, px: number) {
  const txt = ms === null ? "0:00" : clock(ms);
  return `<span class="clock" data-clock data-n="${txt.length}" style="--px:${px}px">${[...txt].map((c) => `<span class="${c === ":" ? "c" : ""}">${c}</span>`).join("")}</span>`;
}

async function run(cmd: string, args: Record<string, unknown> = {}) {
  try {
    snap = await call(cmd, args);
    error = null;
    if (!tour && !demo && SAVES.includes(cmd) && !(args.args as { tour_done?: boolean })?.tour_done) saved();
    watchTour();
  } catch (e) {
    error = String(e);
  }
  noteLogged();
  render(true);
}

function saved() {
  savedUntil = Date.now() + 2400;
  setTimeout(() => render(), 2450);
}
function noteLogged() {
  if (tour || demo) return; // practice logs nothing, so it says nothing
  if (snap && snap.last_logged && snap.last_logged !== lastLogged) {
    lastLogged = snap.last_logged;
    toastUntil = Date.now() + 6000;
  }
}

// ---------- rendering ----------

function key(s: Snapshot) {
  return JSON.stringify([
    s.configured, s.size, s.theme, s.look, s.popcorn, tab, ticketsOpen, prompt?.kind, alarm.on, error, s.last_error, Date.now() < toastUntil, s.pending,
    s.open && [s.open.client_id, s.open.type_id, s.open.mode, s.open.paused, s.open.task, s.open.planned_min],
    s.quick.map((q) => q.client_id + q.type_id + q.mode), s.clients.map((c) => c.name + c.excluded).join(), s.types.map((c) => c.name + c.excluded).join(),
    s.archived.length, s.hide_from_capture, s.drift_min, s.autostart, s.user, s.log_folder, Math.floor(s.today_live_min / 6),
    kernelCount(BUCKET.w, BUCKET.h, dayFill(s)), Math.floor(Math.max(0, dayFill(s) - 1) * 20),
    JSON.stringify(draft), JSON.stringify(retroDraft), editMode, closing, offer?.client_id, hearing, pourAsk, pour && [pour.from, pour.gaps.length], tour?.step, tour?.open, demo && [demo.i, demo.heldAt], Date.now() < savedUntil, s.tub_color, copied, s.suggest, s.voice, s.pour, s.call, s.learned, care?.r, session?.kind, s.care, s.popup, s.chime, s.small_button, s.on_return, s.close, peek, s.recent.map((q) => q.client_id + q.type_id).join(),
  ]);
}

/** Draw from where Rust says the bucket is in the window. */
function applyView() {
  const v = view;
  if (!v) return;
  app.style.left = `${v.ox}px`;
  app.style.top = `${v.oy}px`;
  if (v.ph) Object.assign(PANEL, { x: v.px, y: v.py, h: v.ph });
}

const onLeft = () => PANEL.x < BX;

/** How far the fanned-out tickets must slide to stay on the screen. */
function fanShift(from: number, to: number) {
  const a = app.getBoundingClientRect();
  return inTauri ? Math.max(0, 2 - a.left - from) - Math.max(0, a.left + to + 2 - innerWidth) : 0;
}

/** Nothing shows until the next drawing, so the bucket is never seen in the wrong place. */
let blankTimer: ReturnType<typeof setTimeout> | undefined;
function blank() {
  app.style.opacity = "0";
  clearTimeout(blankTimer);
  blankTimer = setTimeout(unblank, 600);
  return new Promise<void>((done) => {
    setTimeout(done, 60); // no frames come while the window is covered
    requestAnimationFrame(() => requestAnimationFrame(() => done()));
  });
}
function unblank() {
  clearTimeout(blankTimer);
  app.style.opacity = "";
}

function render(force = false) {
  if (!snap) return;
  applyView();
  document.documentElement.dataset.theme = snap.theme;
  document.documentElement.dataset.look = snap.look;
  paint(snap.tub_color, snap.theme);
  if (snap.size !== "icon") peek = null;
  const k = key(snap) + JSON.stringify(PANEL) + app.style.left + app.style.top;
  if (force || k !== structureKey) {
    structureKey = k;
    const focused = document.activeElement as HTMLElement | null;
    const fid = focused?.id;
    const caret = focused instanceof HTMLInputElement ? focused.selectionStart : null;
    hideTip();
    const scroll = app.querySelector(".scroll")?.scrollTop ?? 0;
    app.innerHTML = snap.size === "icon" && snap.configured ? smallView(snap) + trayHtml(snap) : `<div class="stand${pouring ? ` tip-over${onLeft() ? " left" : ""}` : ""}">${demo?.steps[demo.i]?.small ? `<div class="abs" style="left:${BX + (BUCKET.w - SMALL.w) / 2 - SMALL.x}px;top:${BY + 50}px">${smallView(snap)}</div>` : bucketView(snap)}</div>` + (tour ? (tour.open ? panelView(snap, PANEL.h - TOUR_CARD - 8) : "") + tourCard() : demo ? demoCard() : snap.size === "full" || !snap.configured ? panelView(snap) : "") + (pouring && !simple(snap) ? `<div class="abs" style="left:${onLeft() ? BX - 224 : BX + 160}px;top:${BY - 80}px;pointer-events:none${onLeft() ? ";transform:scaleX(-1)" : ""}">${arcSvg()}</div>` : "");
    const sc = app.querySelector(".scroll");
    if (sc) sc.scrollTop = toTop ? 0 : scroll;
    toTop = false;
    if (fid) {
      const el = document.getElementById(fid) as HTMLInputElement | null;
      if (el) {
        el.focus();
        if (caret !== null) try { el.setSelectionRange(caret, caret); } catch { /* not text */ }
      }
    }
    fitTray();
    reportRegions();
    if (tour) placeRing();
  }
  unblank();
  tickLive();
}

function tickLive() {
  const o = snap?.open;
  document.querySelectorAll<HTMLElement>("[data-clock]").forEach((el) => {
    const txt = o ? clock(o.elapsed_ms) : "0:00";
    const spans = el.querySelectorAll("span");
    el.dataset.n = `${txt.length}`;
    if (spans.length !== txt.length) el.innerHTML = [...txt].map((c) => `<span class="${c === ":" ? "c" : ""}">${c}</span>`).join("");
    else [...txt].forEach((c, i) => (spans[i].textContent = c));
  });
  const k = document.querySelector<HTMLElement>("[data-kernels]");
  if (k && alarm.on) k.innerHTML = kernelsSvg(alarm.frame, BUCKET.w);
}

/** Tell Rust where the solid parts are, so clicks elsewhere pass through. */
function reportRegions() {
  if (!inTauri) return;
  const rects = [...document.querySelectorAll<HTMLElement>("[data-hit]")].map((el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
  });
  const s = JSON.stringify(rects);
  if (s !== lastRegions) {
    lastRegions = s;
    void call("set_hit_regions", { rects }).catch(() => {});
  }
}

function smallView(s: Snapshot) {
  const o = s.open;
  const tub = `Today ${hours(s.today_live_min)} of ${s.week_plan_h / 5} h.`;
  const title = (o ? `${o.client} / ${o.work_type}${o.paused ? " (paused)" : ""}. ` : "Not tracking. ") + tub + " Click to open.";
  // The small bucket never opens itself. It asks with a gold label, and the answer is right there on it.
  const ask = session ? null : smallAsk(s);
  const line = (t: string, px: number) => `<span class="client" style="font-size:${px}px">${esc(t)}</span>`;
  const inside = session
    ? `<span class="msg two" data-breath-word style="font-size:12px"></span><span class="count" data-breath-left style="font-size:19px;min-height:19px"></span>`
    : ask?.who ? line(ask.say, 12) + line(ask.who, ask.who.length < 6 ? 16 : ask.who.length < 7 ? 14 : 12)
    : line(ask?.say ?? (o ? abbrClient(o.client) : "OFF"), 12) + clockHtml(o?.elapsed_ms ?? null, 19);
  return `<div class="abs ${o?.paused ? "paused" : ""} ${alarm.on ? "shake" : ""} ${ask ? "ask" : ""}" data-hit data-drag data-act="expand" id="small-tub" role="button" tabindex="0" aria-label="${esc(ask ? `${ask.say} ${ask.who ?? ""}. ` : "")}${esc(title)}"
      style="left:${SMALL.x}px;top:${SMALL.y}px;width:${SMALL.w}px;height:${SMALL.h}px;cursor:pointer">
    <div data-breathes>${bucketSvg(SMALL.w, SMALL.h, "small", alarm.on, dayFill(s))}</div>
    <div class="abs" style="left:10px;top:22px">${stubSvg(SMALL.w - 20, 56)}</div>
    <div class="abs label" style="left:10px;top:22px;width:${SMALL.w - 20}px;height:56px;padding:0 4px;gap:2px">
      ${inside}
    </div>
  </div>${session ? answers(["session-end", "End"]) : ask?.yes ? answers(ask.yes, ask.no) : smallButton(s)}`;
}

type Answer = [act: string, label: string];
/** A question on the small bucket: what the label says, and its one-press answers. "No" opens the bucket only where there is more to choose. */
function smallAsk(s: Snapshot): { say: string; who?: string; yes?: Answer; no?: Answer } | null {
  const o = s.open;
  // The whole name when it fits the label, the ticket's short one when it doesn't.
  const who = (name: string) => `${name.length <= 6 ? name : abbrClient(name)}?`;
  if (alarm.on) return null;
  const cd = care && CARE.find((c) => c.id === care!.r);
  if (cd) return { say: cd.small[0], who: cd.small[1], yes: ["care-go", cd.goSmall], no: ["care-later", "Later"] };
  if (prompt?.kind === "returned" && o?.paused) return { say: "RESUME", who: who(o.client), yes: ["pause", "Yes"], no: ["expand", "No"] };
  if (prompt?.kind === "returned" && !o) return s.last ? { say: "BACK ON", who: who(s.last.client), yes: ["again", "Yes"], no: ["expand", "No"] } : { say: "PICK ONE" };
  if (prompt?.kind === "nudge" && o) return { say: "STILL ON", who: who(o.client), yes: ["nudge-yes", "Yes"], no: ["nudge-no", "No"] };
  if (offer) return { say: o ? "MOVE TO" : "START", who: who(offer.client), yes: ["offer-yes", "Yes"], no: ["offer-no", "No"] };
  if (hearing) return { say: "LISTENING" };
  if (pourAsk) return { say: "POUR?", yes: ["pour", "Pour"], no: ["dismiss", "Later"] };
  return null;
}

/** One or two buttons across the foot of the small bucket, in place of its usual one. */
function answers(...list: (Answer | undefined)[]) {
  const all = list.filter((a) => !!a), n = all.reduce((t, a) => t + a[1].length + 3, 0); // a longer word gets a wider button
  let x = SMALL.x;
  return all.map(([act, label], i) => {
    const w = (SMALL.w * (label.length + 3)) / n, left = x;
    x += w;
    return `<button class="abs bbtn answer${i ? " no" : ""}" data-hit data-act="${act}" style="left:${left}px;top:${SMALL.y + 78}px;width:${w}px;height:30px">${label}</button>`;
  }).join("");
}

/** The recent tickets, beside the small bucket while the pointer is on it. */
function trayHtml(s: Snapshot) {
  if (!peek || alarm.on || session || !s.recent.length) return "";
  const side = peek === "left" ? `left:${SMALL.x - TRAY.w}px;padding-right:6px` : `left:${SMALL.x + SMALL.w}px;padding-left:6px`;
  return `<div class="abs tray ${peek}" data-hit role="group" aria-label="Recent tickets" style="${side};top:${TRAY.y}px;width:${TRAY.w}px;height:${TRAY.h}px">${s.recent
    .map((q, i) => `<button class="ticket" data-act="recent" data-i="${i}" aria-label="Switch to ${esc(q.client)}, ${esc(q.work_type)}"><span class="c">${esc(q.client)}</span><span class="w">${esc(q.work_type)}${q.mode === "supervising" ? ", supervising" : ""}</span></button>`)
    .join("")}</div>`;
}

/** Long names wrap instead of being cut, so sometimes only two tickets fit. */
function fitTray() {
  const t = document.querySelector<HTMLElement>(".tray");
  while (t && t.children.length > 1 && t.scrollHeight > TRAY.h) t.lastElementChild!.remove();
}

/** The pointer arrived at the small bucket, or left it and its tickets. */
function hover(over: boolean, left: boolean) {
  clearTimeout(peekTimer);
  hovered = over;
  if (!over) peekQuiet = false;
  else lastSide = left ? "left" : "right";
  const want = over && !peekQuiet && snap?.size === "icon" ? (left ? "left" : "right") : null;
  // A beat before opening, so passing by does nothing; a longer one before closing, so a wobble doesn't either.
  if (want !== peek) peekTimer = setTimeout(() => ((peek = want), render()), want ? 180 : 350);
}
function shutTray() {
  clearTimeout(peekTimer);
  peek = null;
  peekQuiet = true;
}

/** The one button that stays on the small bucket. Beside the bucket in the page, not inside it, so pressing it never opens the bucket. */
function smallButton(s: Snapshot) {
  const o = s.open;
  const dark = s.theme === "dark";
  const [act, label, icon] =
    s.small_button === "pause" ? (o ? ["pause", o.paused ? "Resume" : "Pause", o.paused ? glyph.play : glyph.pause] : s.last ? ["again", `Start ${s.last.client} again`, glyph.play] : [])
    : s.small_button === "theme" ? ["theme", dark ? "Dark mode is on. Click for light." : "Light mode is on. Click for dark.", dark ? glyph.moon : glyph.sun]
    : s.small_button === "settings" ? ["open-settings", "Open Settings", glyph.gear]
    : [];
  return act ? `<button class="abs bbtn sbtn" data-hit data-act="${act}" title="${esc(label!)}" aria-label="${esc(label!)}" style="left:${SMALL.x + (SMALL.w - 40) / 2}px;top:${SMALL.y + 81}px;width:40px;height:24px">${icon}</button>` : "";
}

function ticketHtml(q: QuickView | undefined, i: number, x: number, y: number, w: number, h: number, full: boolean) {
  const o = snap!.open;
  if (!q) {
    return `<button class="abs ticket empty" data-hit data-act="edit-quick" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px" data-tip="Set up quick switch ${i + 1}">
      <span class="n">${i + 1}</span><span class="c">empty</span></button>`;
  }
  const on = !!o && !o.paused && o.client_id === q.client_id && o.type_id === q.type_id;
  return `<button class="abs ticket${on ? " on" : ""}" data-hit data-act="quick" data-i="${i}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"
      data-tip="${esc(q.client)} / ${esc(q.work_type)}${q.mode === "supervising" ? " (supervising)" : ""}. Key ${i + 1}" aria-label="Switch to ${esc(q.client)}, ${esc(q.work_type)}, key ${i + 1}">
    <span class="n">${i + 1}</span><span class="c">${esc(full ? q.client : abbrClient(q.client))}</span><span class="w">${esc(full ? q.work_type : abbrType(q.work_type))}${full && q.mode === "supervising" ? " · sup" : ""}</span></button>`;
}

function ticketsHtml(s: Snapshot) {
  const V = 56, H = V + 20;
  const byIdx = (i: number) => s.quick.find((q) => q.index === i);
  let html = "";
  if (!ticketsOpen) {
    const tw = 46, left = BX + 1;
    for (let i = 0; i < 3; i++) html += ticketHtml(byIdx(i), i, left + i * (tw + 4), BY + 2 - V, tw, H, false);
    html += `<button class="abs ticket all" data-hit data-act="tickets" style="left:${left + 3 * (tw + 4)}px;top:${BY + 12 - V}px;width:24px;height:${H - 10}px" data-tip="All 6 quick switches" aria-label="Show all 6 quick switches">All</button>`;
    return html;
  }
  // Open: 1 to 3 in the back row (higher), 4 to 6 in front, then Close.
  const tw = 68;
  const slide = fanShift(BX + BUCKET.w / 2 - (3 * (tw + 4) + 40) / 2, BX + BUCKET.w / 2 + (3 * (tw + 4) + 40) / 2);
  const back = BX + BUCKET.w / 2 - (3 * tw + 8) / 2 + slide;
  for (let i = 0; i < 3; i++) html += ticketHtml(byIdx(i), i, back + i * (tw + 4), BY + 2 - V - 52, tw, H, true);
  const front = BX + BUCKET.w / 2 - (3 * (tw + 4) + 40) / 2 + slide;
  for (let i = 3; i < 6; i++) html += ticketHtml(byIdx(i), i, front + (i - 3) * (tw + 4), BY + 2 - V, tw, H, true);
  html += `<button class="abs ticket all" data-hit data-act="tickets" style="left:${front + 3 * (tw + 4)}px;top:${BY + 12 - V}px;width:40px;height:${H - 10}px" aria-label="Close quick switches">Close</button>`;
  return html;
}

function labelInner(s: Snapshot) {
  const o = s.open;
  const btn = (act: string, label: string) => `<button class="btn" data-act="${act}">${label}</button>`;
  const ghost = (act: string, label: string) => `<button class="btn ghost" data-act="${act}">${label}</button>`;
  if (!s.configured) return `<span class="msg">Welcome</span><span class="sub">Set up on the right</span>`;
  if (alarm.on) return `<span class="msg">Time's up</span><span class="sub">${esc(o?.client ?? "")}</span><div class="acts">${btn("alarm-ok", "Keep going")}${ghost("stop", "Stop")}</div>`;
  if (closing) return `<span class="msg">Hide or quit?</span><span class="sub">${o ? `Quit logs ${esc(o.client)}` : "Hide stays in the tray"}</span><div class="acts">${btn("do-hide", "Hide")}<button class="btn berry" data-act="quit">Quit</button></div>`;
  if (session) return `<span class="msg" data-breath-word></span><span class="count" data-breath-left></span><button class="linkbtn" data-act="session-end">End</button>`;
  if (prompt?.kind === "returned" && o?.paused) return `<span class="msg">Welcome back</span><span class="sub">${esc(o.client)} is paused</span><div class="acts">${btn("pause", "Resume")}${ghost("stop", "Stop")}</div>`;
  if (prompt?.kind === "returned" && !o) return `<span class="msg">What are you on?</span><span class="sub">Pick a ticket</span><div class="acts">${ghost("dismiss", "Not now")}</div>`;
  if (prompt?.kind === "nudge" && o) return `<span class="msg">Still on ${esc(o.client)}?</span><div class="acts">${btn("nudge-yes", "Yes")}${ghost("tickets", "Switch")}</div>`;
  if (hearing) return `<span class="msg">Listening</span><span class="sub">Say a client</span>`;
  if (offer) return `<span class="msg offer" data-tip="${esc(offer.reason)}">${esc(offer.client)}?</span><span class="sub">From ${timeLabel(new Date(offer.since_ms).getHours() * 60 + new Date(offer.since_ms).getMinutes())}</span><div class="acts">${btn("offer-yes", o ? "Switch" : "Start")}${ghost("offer-no", "No")}</div>`;
  const cd = care && CARE.find((c) => c.id === care!.r);
  if (!cd && pourAsk) return `<span class="msg">Pour the week?</span><span class="sub">See where it went</span><div class="acts">${btn("pour", "Pour")}${ghost("dismiss", "Later")}</div>`;
  if (cd) return `<span class="msg${cd.sub ? "" : " two"}">${cd.ask}</span>${cd.sub ? `<span class="sub">${cd.sub}</span>` : ""}<div class="acts">${btn("care-go", cd.go)}${ghost("care-later", "Later")}</div>`;
  const err = error ?? s.last_error;
  const sub = err
    ? `<span class="sub err" data-tip="${esc(err)}">${esc(err)}</span>`
    : Date.now() < toastUntil && lastLogged
      ? `<span class="sub" data-tip="${esc(lastLogged)}">${esc(lastLogged)}</span>`
      : o
        ? `<span class="sub">${o.paused ? "Paused" : esc(o.task || `${o.work_type} · ${o.mode === "supervising" ? "supervising" : "hands on"}`)}</span>`
        : `<span class="sub">Pick a ticket or press 1 to 6</span>`;
  return `<span class="client">${esc(o ? o.client : "Not tracking")}</span>${clockHtml(o?.elapsed_ms ?? null, 30)}${sub}`;
}

function bucketView(s: Snapshot) {
  const o = s.open;
  // Smaller label, higher up, so the popcorn rising below and beside it stays visible.
  const lw = 124, lh = 84, lx = BX + (BUCKET.w - 124) / 2, ly = BY + 28;
  const panelOpen = tour ? tour.open : s.size === "full";
  // A question turns the label gold, the same as on the small bucket.
  const asks = s.configured && !alarm.on && !closing && !session && !hearing && (care || prompt || offer || pourAsk) ? " ask" : "";
  return `
    ${(() => { const m = moundSvg(BUCKET.w, dayFill(s)); return m ? `<div class="abs" style="left:${BX}px;top:${BY - 30}px;pointer-events:none">${m}</div>` : ""; })()}
    ${s.configured && !alarm.on ? ticketsHtml(s) : ""}
    <div class="abs ${alarm.on ? "shake" : ""}" data-tub data-hit data-drag data-tip-inside data-tip="Today ${hours(s.today_live_min)} of ${s.week_plan_h / 5} h: the tub fills as you work" style="left:${BX}px;top:${BY}px;width:${BUCKET.w}px;height:${BUCKET.h}px">${(() => {
      const f = dayFill(s);
      return bucketSvg(BUCKET.w, BUCKET.h, "main", alarm.on, f, popFrom(kernelCount(BUCKET.w, BUCKET.h, f)));
    })()}</div>
    ${(() => {
      const f = dayFill(s);
      const from = shownSpill === null ? Infinity : shownSpill;
      const sp = spillSvg(BUCKET.w, BUCKET.h, f, SPILL_PAD, from);
      shownSpill = sp.count;
      return sp.svg ? `<div class="abs" style="left:${BX - SPILL_PAD}px;top:${BY}px;pointer-events:none">${sp.svg}</div>` : "";
    })()}
    ${alarm.on && !simple(s) ? `<div class="abs" data-kernels style="left:${BX}px;top:${BY - 44}px">${kernelsSvg(alarm.frame, BUCKET.w)}</div>` : ""}
    <div class="abs${asks}" style="left:${lx}px;top:${ly}px">${stubSvg(lw, lh)}</div>
    <div class="abs label${asks} ${o?.paused ? "paused" : ""}" data-hit data-drag style="left:${lx}px;top:${ly}px;width:${lw}px;height:${lh}px">${labelInner(s)}</div>
    ${s.configured && dayFill(s) === 0 ? `<div class="abs day-line" data-tip="Today ${hours(s.today_live_min)} of ${s.week_plan_h / 5} h" style="left:${lx + 10}px;top:${ly + lh - 6}px;width:${lw - 20}px"><i style="width:${Math.min(100, Math.round(dayProgress(s) * 100))}%"></i></div>` : ""}
    ${s.configured ? `
    <button class="abs hide-x" data-hit data-act="close" style="left:${BX + 3}px;top:${BY + 2}px;width:22px;height:19px" data-tip="${s.close === "hide" ? "Hide to the tray. It keeps running." : s.close === "quit" ? "Quit. What's running gets logged." : "Hide or quit PopFocus"}" aria-label="Close PopFocus"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1 9 9M9 1 1 9" stroke="currentColor" stroke-width="2.4"/></svg></button>
    <button class="abs bbtn" data-hit data-act="shrink" style="left:${BX + 27}px;top:${BY + 118}px;width:26px;height:26px" data-tip="Shrink to a small bucket. It stays small until you click it." aria-label="Shrink to icon">${glyph.shrink}</button>
    <button class="abs bbtn" data-hit data-act="pause" ${o ? "" : "disabled"} style="left:${BX + 58}px;top:${BY + 118}px;width:30px;height:26px" data-tip="${o?.paused ? "Resume" : "Pause"} (Space)" aria-label="${o?.paused ? "Resume" : "Pause"}">${o?.paused ? glyph.play : glyph.pause}</button>
    <button class="abs bbtn" data-hit data-act="panel" style="left:${BX + 93}px;top:${BY + 118}px;width:26px;height:26px" aria-pressed="${panelOpen}" data-tip="${panelOpen ? "Close panel" : "Totals, past time, breaks and settings"}" aria-label="${panelOpen ? "Close panel" : "Open panel"}" aria-expanded="${panelOpen}">${glyph.more}</button>
    <button class="abs bbtn" data-hit data-act="theme" style="left:${BX + 124}px;top:${BY + 118}px;width:26px;height:26px" aria-pressed="${s.theme === "dark"}" data-tip="${s.theme === "dark" ? "Dark mode is on. Click for light." : "Light mode is on. Click for dark."}" aria-label="Dark mode">${s.theme === "dark" ? glyph.moon : glyph.sun}</button>` : ""}`;
}

// ---------- side panel ----------

function panelView(s: Snapshot, h = PANEL.h) {
  const t = (id: Tab, label: string) => `<button class="tab" role="tab" data-act="tab" data-tab="${id}" aria-selected="${tab === id}">${label}</button>`;
  if (!s.configured) {
    return `<div class="abs panel${onLeft() ? " left" : ""}" data-hit style="left:${PANEL.x}px;top:${PANEL.y}px;width:${PANEL.w}px;height:${PANEL.h}px">
      <div class="tabs"><span class="tab" aria-selected="true" style="cursor:default;text-align:left;padding-left:12px">Set up PopFocus</span></div>
      <div class="scroll">${firstRun()}</div></div>`;
  }
  const body = tab === "switch" ? switchTab(s) : tab === "past" ? pastTab(s) : tab === "breaks" ? breaksTab(s) : tab === "settings" ? settingsTab(s) : nowTab(s);
  const err = error ?? s.last_error, sets = tab === "settings" || tab === "breaks";
  return `<div class="abs panel${onLeft() ? " left" : ""}" data-hit style="left:${PANEL.x}px;top:${PANEL.y}px;width:${PANEL.w}px;height:${h}px">
    <div class="tabs" role="tablist">${t("now", "Now")}${t("switch", "Switch")}${t("past", "Past")}${t("breaks", "Breaks")}${t("settings", "Settings")}
      <button class="tab x" data-act="panel" data-tip="Close panel" aria-label="Close panel">&times;</button></div>
    <div class="scroll">${body}</div>
    <div class="foot${sets && Date.now() < savedUntil && !err ? " saved" : ""}">${sets ? `<button class="btn play" data-act="demo" data-tip="Plays the settings you have now, about 5 seconds each: the tub, your breaks, the sound, the card in the corner. Nothing is logged.">${glyph.play}Demo</button>` : ""}${err ? `<span class="err" data-tip="${esc(err)}">${esc(err.slice(0, 60))}</span>` : sets ? (Date.now() < savedUntil ? `<b class="tick">${tickSvg}Saved</b>` : `<span class="muted">Changes save themselves</span>`) : `<span>Today <b>${hours(s.today_live_min)}</b></span><span>Week <b>${(s.week_live_min / 60).toFixed(1)}</b> of ${s.week_plan_h} h</span>`}</div>
  </div>`;
}

const gapDay = (ms: number) => new Date(ms).toLocaleDateString("en-US", { weekday: "short" });
const clockTime = (ms: number) => { const d = new Date(ms); return timeLabel(d.getHours() * 60 + d.getMinutes()); };

function pourView(s: Snapshot, w: NonNullable<typeof pour>) {
  const [y, m, d] = w.from.split("-").map(Number);
  const name = w.back === 0 ? "This week" : w.back === 1 ? "Last week" : `Week of ${new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  const most = Math.max(1, ...w.clients.map((c) => c[1]));
  const pile = ([n, min]: [string, number], i: number) => `<div class="pile"><div class="pilehead"><b>${esc(n)}</b><span>${hours(min)}</span></div>${
    simple(s) ? `<div class="bar"><i style="width:${Math.max(2, (min / most) * 100)}%"></i></div>` : pileSvg(Math.max(1, Math.round(min / 30)), 19, i + 1, pouring)}</div>`;
  // Fill a gap with whoever is on the tickets, most used first.
  const who = [...new Map([...s.quick.map((q) => [q.client_id, q.client] as const), ...s.clients.map((c) => [c.id, c.name] as const)]).entries()].slice(0, 4);
  const gap = (g: WeekView["gaps"][number]) => `<div class="gap"><p><b>${gapDay(g.start_ms)}</b> ${clockTime(g.start_ms)} to ${clockTime(g.start_ms + g.minutes * 60000)}, ${g.minutes} min</p>
    <div class="chips">${who.map(([id, n]) => `<button class="chip" data-act="gap" data-ms="${g.start_ms}" data-min="${g.minutes}" data-id="${esc(id)}">${esc(n)}</button>`).join("")}<button class="mini" data-act="gap" data-ms="${g.start_ms}" data-min="${g.minutes}">Not work</button></div></div>`;
  return `<div class="row"><h3 class="grow">${name}</h3><button class="mini" data-act="pour" data-back="${w.back + 1}">Earlier</button>${w.back ? `<button class="mini" data-act="pour" data-back="${w.back - 1}">Later</button>` : ""}</div>
    <p class="big">${hours(w.total_min)} <span class="muted">of ${s.week_plan_h} h${simple(s) ? "" : ", one kernel is half an hour"}</span></p>
    ${w.clients.length ? w.clients.map(pile).join("") : `<p class="muted">Nothing logged that week.</p>`}
    ${w.gaps.length ? `<section class="group gaps"><h3>Any of this work? ${info("Untracked stretches between two blocks. Pick a client to log one after the fact, or say it wasn't work.")}</h3>${w.gaps.slice(0, 8).map(gap).join("")}</section>` : ""}
    <div class="row" style="margin-top:14px"><button class="btn" data-act="copy-week">${copied === "week" ? "Copied" : "Copy as text"}</button><button class="btn ghost" data-act="pour-close">Back</button></div>`;
}

function nowTab(s: Snapshot) {
  if (pour) return pourView(s, pour);
  const o = s.open;
  const bars = (rows: [string, number][]) => rows.length ? `<div class="bars">${rows.map(([n, m]) => `<div class="b"><span>${esc(n)}</span><b>${hours(m)}</b></div>`).join("")}</div>` : `<p class="muted">Nothing logged yet.</p>`;
  const cur = o
    ? `<p class="note"><b>${esc(o.client)}</b> / ${esc(o.work_type)} · ${o.mode === "supervising" ? "supervising agents" : "hands on"}${o.task ? `<br>${esc(o.task)}` : ""}${o.planned_min ? `<br><span class="muted">Alarm at ${o.planned_min} min</span>` : ""}</p>
       <div class="row"><button class="btn" data-act="fix">Fix labels</button><button class="btn ghost" data-act="stop">Stop and log</button></div>`
    : `<p class="note muted">Not tracking. Tap a ticket, or use Switch.</p>`;
  const t = s.totals;
  const pct = Math.round(dayProgress(s) * 100);
  return `<h4>Now</h4>${cur}
    <h4>${dayFill(s) ? "The tub" : "Today"}</h4><p class="note">${pct}%${dayFill(s) ? " full" : ""}: ${hours(s.today_live_min)} of today's ${s.week_plan_h / 5} h (your ${s.week_plan_h} h week ÷ 5). Time on clients you don't count stays out.${pct > 100 ? " It's spilling over: you're past today's target." : ""}</p>
    <h4>Today by client</h4>${bars(t.today_by_client)}
    <h4>This week by client</h4>${bars(t.week_by_client)}
    <button class="btn" data-act="pour" data-tip="Tip the week out, client by client, and fill in what you missed." style="margin-top:10px">Pour the week</button>
    <p class="muted" style="margin-top:8px">This week: ${hours(t.week_supervising_min)} supervising, ${hours(t.week_retro_min)} logged after the fact${t.week_excluded_min ? `, ${hours(t.week_excluded_min)} not counted` : ""}.</p>
    ${s.pending ? `<p class="err">${s.pending} entr${s.pending === 1 ? "y is" : "ies are"} waiting to save. Close the CSV in Excel if it's open.</p>` : ""}`;
}

function chipList(items: ItemView[], selected: string, kind: "client" | "type") {
  const chips = items.slice(0, 16).map((i) => `<button class="chip" data-act="pick" data-kind="${kind}" data-id="${esc(i.id)}" aria-pressed="${selected === i.id}">${esc(i.name)}</button>`);
  const add = draft.adding === kind
    ? `<input id="new-${kind}" type="text" maxlength="40" placeholder="New ${kind === "client" ? "client" : "work type"}, then Enter" style="margin-top:4px">`
    : `<button class="chip add" data-act="add" data-kind="${kind}">+ New</button>`;
  return `<div class="chips">${chips.join("")}${add}</div>`;
}

function switchTab(s: Snapshot) {
  if (!draft.client) draft.client = s.open?.client_id ?? s.last?.client_id ?? s.clients[0]?.id ?? "";
  if (!draft.type) draft.type = s.open?.type_id ?? s.last?.type_id ?? s.types[0]?.id ?? "";
  const plan = (m: number | null, l: string) => `<button class="chip" data-act="plan" data-m="${m ?? ""}" aria-pressed="${draft.planned === m}">${l}</button>`;
  const mode = (m: Mode, l: string) => `<button class="chip" data-act="mode" data-m="${m}" aria-pressed="${draft.mode === m}">${l}</button>`;
  const cname = s.clients.find((c) => c.id === draft.client)?.name ?? "";
  const tname = s.types.find((c) => c.id === draft.type)?.name ?? "";
  return `${editMode ? `<p class="note">Fixing the labels on what's running. Its start time stays the same.</p>` : ""}
    ${s.voice && !editMode ? `<button class="btn say" data-act="listen" data-tip="Or press Ctrl+Alt+S anywhere, or V here. Try: switch to ${esc(s.clients[0]?.name ?? "a client")}">${glyph.mic} Say it</button>` : ""}
    <h4>Client</h4>${chipList(s.clients, draft.client, "client")}
    <h4>Work type</h4>${chipList(s.types, draft.type, "type")}
    <h4>Mode</h4><div class="chips">${mode("attended", "Hands on")}${mode("supervising", "Supervising agents")}</div>
    ${editMode ? "" : `<h4>Alarm after</h4><div class="chips">${plan(null, "None")}${plan(25, "25 min")}${plan(50, "50 min")}${plan(90, "90 min")}</div>`}
    <h4><label for="task">What's it for (optional)</label></h4>
    <input id="task" type="text" maxlength="40" value="${esc(draft.task)}" placeholder="Keep it generic, e.g. handoff memo">
    <button class="go" data-act="${editMode ? "save-edit" : "start"}">${editMode ? "Save labels" : `${s.open ? "Switch to" : "Start"} ${esc(cname)} / ${esc(tname)}`}</button>`;
}

function pastTab(s: Snapshot) {
  if (!retroDraft.client) retroDraft.client = s.last?.client_id ?? s.clients[0]?.id ?? "";
  if (!retroDraft.type) retroDraft.type = s.last?.type_id ?? s.types[0]?.id ?? "";
  if (!retroDraft.time) retroDraft.time = localTime(new Date(Date.now() - 3600000));
  const opts = (items: ItemView[], sel: string) => items.map((i) => `<option value="${esc(i.id)}" ${i.id === sel ? "selected" : ""}>${esc(i.name)}</option>`).join("");
  return `<p class="note">Log time you already did. It's marked as logged after the fact, not timed.</p>
    <h4><label for="r-date">Date</label></h4><input id="r-date" type="date" value="${esc(retroDraft.date)}">
    <div class="row"><div class="grow"><h4><label for="r-time">Start</label></h4><input id="r-time" type="time" value="${esc(retroDraft.time)}"></div>
      <div class="grow"><h4><label for="r-min">Minutes</label></h4><input id="r-min" type="number" min="-720" max="720" value="${esc(retroDraft.minutes)}"></div></div>
    <h4><label for="r-client">Client</label></h4><select id="r-client">${opts(s.clients, retroDraft.client)}</select>
    <h4><label for="r-type">Work type</label></h4><select id="r-type">${opts(s.types, retroDraft.type)}</select>
    <h4><label for="r-mode">Mode</label></h4><select id="r-mode"><option value="attended" ${retroDraft.mode === "attended" ? "selected" : ""}>Hands on</option><option value="supervising" ${retroDraft.mode === "supervising" ? "selected" : ""}>Supervising agents</option></select>
    <h4><label for="r-task">What was it for (optional)</label></h4><input id="r-task" type="text" maxlength="40" value="${esc(retroDraft.task)}">
    <button class="go" data-act="retro-save">Log it</button>
    <p class="muted">Negative minutes take time off a mistake. Nothing already in the log is ever changed.</p>`;
}

/** A small "i" that explains one setting on hover or keyboard focus. */
const info = (text: string) => `<button type="button" class="info" data-tip="${esc(text)}" aria-label="${esc(text)}">i</button>`;
const segment = (act: string, cur: string, opts: [string, string, string?][], label: string) =>
  `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, l, tip]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${cur === v}"${tip ? ` data-tip="${esc(tip)}"` : ""}>${l}</button>`).join("")}</div>`;
const tickSvg = `<svg width="16" height="13" viewBox="0 0 16 13" aria-hidden="true"><path d="M1.5 6.5 6 11 14.5 1.5" fill="none" stroke="currentColor" stroke-width="3"/></svg>`;
const field = (label: string, tip: string, control: string) => `<div class="field"><div class="flabel"><span>${label}</span>${tip ? info(tip) : ""}</div>${control}</div>`;

function breaksTab(s: Snapshot) {
  const p = s.care;
  const row = (c: (typeof CARE)[number]) => {
    const v = p[c.key] as number | null;
    const lab = (n: number) => (c.id === "wrap_up" ? timeLabel(n) : everyLabel(n));
    return `<div class="carerow${v === null ? "" : " on"}"><label class="check"><input type="checkbox" id="care-${c.id}" ${v === null ? "" : "checked"}><span>${c.name}</span></label>${info(c.tip)}
      <select id="care-n-${c.id}" aria-label="${c.name}: ${c.id === "wrap_up" ? "time" : "how often"}" ${v === null ? "disabled" : ""}>${c.choices.map((n) => `<option value="${n}" ${n === (v ?? c.first) ? "selected" : ""}>${lab(n)}</option>`).join("")}</select></div>`;
  };
  const times = (sel: number) => Array.from({ length: 48 }, (_, i) => i * 30).map((m) => `<option value="${m}" ${m === sel ? "selected" : ""}>${timeLabel(m)}</option>`).join("");
  const on = playing();
  return `<section class="group"><h3>Remind me to</h3>
      <p class="muted">The label turns gold and asks. It never opens or moves your bucket.</p>
      ${CARE.map(row).join("")}</section>
    <section class="group"><h3>If you miss the label</h3>
      <div class="flabel"><label class="check"><input type="checkbox" id="s-popup" ${s.popup ? "checked" : ""}><span>Pop up in the corner too</span></label>${info("A small card above the clock for up to 90 seconds, even while the bucket is hidden. It never takes your typing.")}</div>
      ${s.popup ? `<p class="muted" style="margin-top:4px"><button class="mini" data-act="try-popup">Show me one</button></p>` : ""}
      <h4>Play a sound</h4>
      <div class="chips">${CHIMES.map((x) => `<button class="chip" data-act="chime" data-v="${x.id}" aria-pressed="${s.chime === x.id}" data-tip="${esc(x.note)}">${x.name}</button>`).join("")}</div>
      ${s.chime !== "none" ? `<label class="vol"><span>Volume</span><input type="range" id="chime-vol" min="5" max="100" value="${s.chime_volume}"></label>` : ""}</section>
    <section class="group"><div class="flabel"><label class="check"><input type="checkbox" id="care-calls" ${p.hold_on_calls ? "checked" : ""}><span>Wait while I'm on a call</span></label>${info("While another app uses your microphone, reminders wait, pop-ups and sounds too. PopFocus checks which app, never the sound.")}</div>
      ${p.hold_on_calls && s.call ? `<p class="muted">Waiting now: ${esc(s.call)} is using the microphone.</p>` : ""}</section>
    <section class="group"><h3>Quiet hours ${info("No break reminders, pop-ups or sounds between these times. Set both the same for none.")}</h3>
      <div class="row"><select id="quiet-a" aria-label="Quiet hours start">${times(p.quiet_start)}</select><span class="muted">to</span><select id="quiet-b" aria-label="Quiet hours end">${times(p.quiet_end)}</select></div></section>
    <section class="group"><h3>Breathe now</h3>
      <div class="chips">${(Object.keys(PATTERNS) as PatternId[]).map((id) => `<button class="chip" data-act="pattern" data-v="${id}" aria-pressed="${pattern === id}">${PATTERNS[id].name}</button>`).join("")}</div>
      <p class="muted">${PATTERNS[pattern].note}</p>
      <button class="btn" data-act="breathe">${session ? "End" : "Start one minute"}</button></section>
    <section class="group"><h3>Sound under the work ${info("Made on this PC, no downloads. It starts only when you press it and keeps going when PopFocus is hidden.")}</h3>
      <div class="chips">${SOUNDS.map((x) => `<button class="chip" data-act="sound" data-v="${x.id}" aria-pressed="${on === x.id}" data-tip="${esc(x.note)}">${x.name}</button>`).join("")}</div>
      <label class="vol"><span>Volume</span><input type="range" id="volume" min="0" max="100" value="${volume}"></label></section>`;
}

function slotsFrom(s: Snapshot): SlotDraft[] {
  return Array.from({ length: 6 }, (_, i) => {
    const q = s.quick.find((x) => x.index === i);
    return { c: q?.client_id ?? "", t: q?.type_id ?? "", m: q?.mode ?? "attended" };
  });
}

function settingsTab(s: Snapshot) {
  const sec = (id: Section, name: string, now: string, body: () => string) =>
    `<section class="sec${openSec === id ? " open" : ""}"><button class="sechead" data-act="sec" data-v="${id}" aria-expanded="${openSec === id}"><span>${name}</span><small>${esc(now)}</small><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>${openSec === id ? `<div class="secbody">${body()}</div>` : ""}</section>`;
  const check = (id: string, on: boolean, label: string, tip: string) => `<div class="field"><div class="flabel"><label class="check"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><span>${label}</span></label>${info(tip)}</div></div>`;
  const sel = (items: ItemView[], v: string, id: string, label: string, none: string) =>
    `<select id="${id}" aria-label="${label}"><option value="">${none}</option>${items.map((i) => `<option value="${esc(i.id)}" ${i.id === v ? "selected" : ""}>${esc(i.name)}</option>`).join("")}</select>`;
  const drafts = slotDraft ?? slotsFrom(s);
  const slot = (d: SlotDraft, i: number) => {
    const half = !!d.c !== !!d.t;
    return `<div class="slot"><span class="n">${i + 1}</span>${sel(s.clients, d.c, `q-c-${i}`, `Ticket ${i + 1} client`, "Client")}${sel(s.types, d.t, `q-t-${i}`, `Ticket ${i + 1} work type`, "Work type")}
      ${half ? `<p class="hint">Pick a ${d.c ? "work type" : "client"} to finish ticket ${i + 1}.</p>` : d.c ? `<label class="check sup"><input type="checkbox" id="q-m-${i}" ${d.m === "supervising" ? "checked" : ""}><span>Supervising agents</span></label>` : ""}</div>`;
  };
  const item = (i: ItemView) => renaming === i.id
    ? `<div class="it"><input id="rename-input" type="text" maxlength="40" value="${esc(i.name)}" aria-label="New name" class="grow"><button class="btn" data-act="rename-save" data-id="${esc(i.id)}">Save</button></div>`
    : `<div class="it"><span class="grow">${esc(i.name)}${i.excluded ? ` <span class="muted">(not counted)</span>` : ""}</span>
      <button class="mini" data-act="rename" data-id="${esc(i.id)}" data-tip="Old entries follow the new name.">Rename</button>
      <button class="mini" data-act="exclude" data-id="${esc(i.id)}" data-v="${!i.excluded}" data-tip="${i.excluded ? "Put this time back into your totals and the tub." : "Still logged, but left out of your totals and the tub."}">${i.excluded ? "Count" : "Don't count"}</button>
      <button class="mini" data-act="archive" data-id="${esc(i.id)}" data-v="true" data-tip="Takes it off your lists. Its history stays.">Hide</button></div>`;
  const set = s.quick.length;
  const news = latest();
  return `
    ${sec("look", "Look", `${s.theme === "dark" ? "Dark" : "Light"}, ${s.look === "simple" ? "Simple" : "Full"}`, () => `
      ${field("Colors", "", segment("set-theme", s.theme, [["light", "Light"], ["dark", "Dark"]], "Colors"))}
      ${field("Style", "Simple drops the stripes, popcorn and alarm motion. A thin line shows today's hours instead.", segment("set-look", s.look, [["full", "Full"], ["simple", "Simple"]], "Style"))}
      ${s.look === "full" ? field(`Tub color: <b>${tubOf(s.tub_color).name}</b>`, "", `<div class="tubs" role="group" aria-label="Tub color">${TUBS.map((t) => `<button data-act="set-tub" data-v="${t.id}" aria-pressed="${s.tub_color === t.id}" aria-label="${t.name}" data-tip="${t.name}" style="--c:${t[s.theme]}">${s.tub_color === t.id ? `<i>${tickSvg}</i>` : ""}</button>`).join("")}</div>`) : ""}
      ${s.look === "full" ? check("s-popcorn", s.popcorn, "Fill the tub as I work", `Popcorn rises with today's counted hours, up to ${s.week_plan_h / 5} h. Past that, it spills.`) : ""}`)}
    ${sec("tickets", "Tickets", `${set} of 6 set`, () => `<p class="muted">The one-tap switches in the rim, and keys 1 to 6. Saved as you pick.</p>${drafts.map(slot).join("")}`)}
    ${sec("lists", "Clients and work types", `${s.clients.length} and ${s.types.length}`, () => `
      <h4>Clients</h4><div class="list">${s.clients.map(item).join("")}</div>
      <h4>Work types</h4><div class="list">${s.types.map(item).join("")}</div>
      ${s.archived.length ? `<h4>Hidden</h4><div class="list">${s.archived.map((i) => `<div class="it"><span class="grow muted">${esc(i.name)}</span><button class="mini" data-act="archive" data-id="${esc(i.id)}" data-v="false">Show</button></div>`).join("")}</div>` : ""}
      <p class="muted">Add new ones with + New on the Switch tab.</p>`)}
    ${sec("attention", "Getting your attention", s.on_return === "quiet" ? "Quietly" : s.on_return === "open" ? "Opens up" : "Off", () => `
      ${field("When I'm back at my desk", "After 5 minutes away, a lock or sleep, PopFocus asks what you're on. This sets how loudly.", segment("set-return", s.on_return, [["quiet", "Just ask", "The label asks. The bucket stays the size you left it."], ["open", "Open up", "A small or hidden bucket opens itself."], ["off", "Don't ask"]], "When I'm back"))}
      ${field(`<label for="s-drift">Ask "still on it?"</label>`, "After this long on one client. No answer in 20 seconds means yes.", `<select id="s-drift">${[0, 30, 45, 50, 60, 90].map((m) => `<option value="${m}" ${(s.drift_min ?? 0) === m ? "selected" : ""}>${m ? `Every ${m} min` : "Never"}</option>`).join("")}</select>`)}
      ${check("s-suggest", s.suggest, "Suggest the ticket", "Reads the title of the window in front, on this PC only. Asks when it looks like another client. Titles are never saved.")}
      ${s.suggest ? `<p class="muted">Knows ${s.learned} words so far, kept as numbers nobody can read back. <button class="mini" data-act="forget">Forget them</button></p>` : ""}
      ${check("s-pour", s.pour, "Friday pour", "Once, on Friday after 3 PM: offers to tip the week out by client.")}
      <p class="muted">Health reminders, their pop-up and their sound live on the Breaks tab.</p>`)}
    ${sec("voice", "Voice and Claude", s.voice ? "Voice on" : "Voice off", () => `
      ${check("s-voice", s.voice, "Switch by voice", "Press Ctrl+Alt+S and say a client. Windows does the listening, on this PC, and only after you press.")}
      ${s.voice ? `<p class="muted">Say "now switching to ${esc(s.clients[0]?.name ?? "a client")}", "ticket two", "pause", "resume" or "stop".</p>` : ""}
      ${field("Ask Claude about your hours", "Claude can read this log when you ask it to, and can't change it. What it reads goes to your Claude account.", `<div class="row"><button class="btn" data-act="copy-code">${copied === "code" ? "Copied" : "For Claude Code"}</button><button class="btn ghost" data-act="copy-desktop">${copied === "desktop" ? "Copied" : "For Claude Desktop"}</button></div>
        <p class="muted" style="margin:8px 0 0">${copied === "code" ? "Paste it in a terminal and press Enter. Then start a new Claude Code session." : copied === "desktop" ? "In Claude Desktop: Settings, Developer, Edit Config. Paste, save, restart Claude." : "Copies the setup. Then ask: where did my week go?"}</p>
        <p class="muted" style="margin:6px 0 0">In Claude Code, type / and popfocus: today, week, gaps or invoice.</p>`)}`)}
    ${sec("window", "Window and startup", s.hide_from_capture ? "Hidden in shares" : "Visible in shares", () => `
      ${check("s-capture", s.hide_from_capture, "Hide from screen shares", "Zoom, recordings and screenshot tools, yours included, can't see PopFocus. Turn off to take a screenshot of it.")}
      ${check("s-auto", s.autostart, "Open when I sign in", "Starts with Windows, the same size you left it.")}
      ${field("Button on the small bucket", "One button that stays when the bucket is small, so you don't have to open it. Pause becomes Start again when nothing is running.", segment("set-small", s.small_button, [["pause", "Pause"], ["theme", "Theme"], ["settings", "Settings"], ["none", "None"]], "Button on the small bucket"))}
      ${field("The red x", "What the x on the rim does.", segment("set-close", s.close, [["ask", "Ask me"], ["hide", "Hide"], ["quit", "Quit"]], "The red x"))}
      ${s.shortcut_errors.map((e) => `<p class="err">${esc(e)}</p>`).join("")}`)}
    ${sec("log", "Your log", s.user, () => `
      ${field("Folder", "Holds a spreadsheet file (CSV) with a row for every block, and a readable journal.", `<p class="path">${esc(s.log_folder ?? "")}</p><div class="row"><button class="btn" data-act="open-folder">Open</button><button class="btn ghost" data-act="folder">Change</button></div>`)}
      ${field(`<label for="s-user">Your name</label>`, "Goes in the CSV's user column, so several people's files can be combined.", `<div class="row"><input id="s-user" type="text" maxlength="40" value="${esc(s.user)}" class="grow"><button class="btn" data-act="save-user">Save</button></div>`)}
      ${field("Preset", "A shared list of clients and work types. It adds to yours and removes nothing.", `<label class="btn ghost file">Import a file<input type="file" id="s-preset" accept=".json" hidden></label>`)}`)}
    ${sec("about", "Shortcuts and what's new", "", () => `
      <dl class="keys"><dt>1 to 6</dt><dd>Switch ticket</dd><dt>Space</dt><dd>Pause or resume</dd><dt>Esc</dt><dd>Close what's open</dd><dt>Esc Esc</dt><dd>Abandon this block</dd><dt>Ctrl Alt P</dt><dd>Show or hide, from anywhere</dd>${s.voice ? "<dt>Ctrl Alt S</dt><dd>Say a client, from anywhere</dd>" : ""}<dt>Ctrl Alt L</dt><dd>Log past time, from anywhere</dd></dl>
      <h4>New in ${esc(news.version)}</h4><ul class="news">${news.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`)}
    <div class="about"><div><b>PopFocus ${esc(s.version)}</b><span class="muted">Created by Mohales Deis. No network, no telemetry.</span><button class="mini" data-act="tour">Show me around</button></div><button class="btn berry" data-act="quit" data-tip="${s.open ? `Logs ${esc(s.open.client)} first, then closes.` : "Closes PopFocus completely."}">Quit</button></div>`;
}

/** What the picked folder already holds, so setup can say it will come back. */
let found = { folder: "", entries: 0 };
function firstRun() {
  const s = snap!;
  if (!firstDraft.folder && s.suggested_folder) firstDraft.folder = s.suggested_folder;
  if (firstDraft.folder !== found.folder) {
    const mine = (found = { folder: firstDraft.folder, entries: 0 });
    void call<number>("folder_entries", { folder: mine.folder }).then((n) => { mine.entries = n; render(true); }).catch(() => {});
  }
  const back = found.entries;
  return `<p class="note">Everything stays in your own folder. PopFocus makes no network calls.</p>
    <h4><label for="f-name">Your name</label></h4><input id="f-name" type="text" maxlength="40" value="${esc(firstDraft.name)}" placeholder="Shown in the user column of the CSV">
    <h4>Log folder</h4><p class="note">${back ? `<b>Found your hours: ${back} ${back === 1 ? "entry" : "entries"}.</b> Your clients and tickets come back when you press Start.` : "Used PopFocus before? Pick the same folder and your clients, tickets and settings come back."}</p><p class="note" style="margin:0 0 6px;word-break:break-all">${esc(firstDraft.folder || "Not picked yet")}</p>
    <button class="btn" data-act="first-folder">Choose folder</button>
    <h4>Preset (optional)</h4>
    <label class="btn" style="cursor:pointer;display:inline-block">${firstDraft.presetName ? esc(firstDraft.presetName) : "Import a preset file"}<input type="file" id="f-preset" accept=".json" hidden></label>
    <p class="muted">${back ? "You don't need one: your clients come from your hours." : "No preset? You start with Work and Personal, and add clients as you go with + New."}</p>
    ${error ? `<p class="err">${esc(error)}</p>` : ""}
    <button class="go" data-act="first-save">Start using PopFocus</button>`;
}

// ---------- actions ----------

async function setSize(size: Size) {
  // Between small and big the bucket sits elsewhere in its window. The panel's room is already there.
  if (inTauri && snap && (snap.size === "icon") !== (size === "icon")) await blank();
  await run("set_size", { size });
}

function openPanel(t: Tab) {
  tab = t;
  if (tour) tour.open = true;
  if (snap?.size !== "full") void setSize("full");
  else render(true);
}

function openSwitch(edit: boolean) {
  editMode = edit;
  Object.assign(draft, { client: "", type: "", task: edit ? (snap?.open?.task ?? "") : "", mode: snap?.open?.mode ?? snap?.last?.mode ?? "attended", planned: null, adding: null });
  prompt = null;
  openPanel("switch");
}

async function doStart() {
  if (!draft.client || !draft.type) {
    error = "Pick a client and a work type.";
    return render(true);
  }
  tab = "now";
  await run("start", { args: { client_id: draft.client, type_id: draft.type, mode: draft.mode, task: draft.task, planned_min: draft.planned } });
}

const actions: Record<string, (el: HTMLElement) => void | Promise<void>> = {
  expand: () => setSize("compact"),
close: () => {
    if (snap?.close === "hide") return actions["do-hide"](app);
    if (snap?.close === "quit") return actions.quit(app);
    closing = !closing;
    render(true);
  },
  "do-hide": () => {
    closing = false;
    render(true);
    void call("hide_window").catch(() => {});
  },
  sec: (el) => {
    openSec = openSec === el.dataset.v ? null : (el.dataset.v as Section);
    slotDraft = null;
    renaming = null;
    render(true);
  },
  "set-return": (el) => run("set_settings", { args: { on_return: el.dataset.v } }),
  "set-close": (el) => run("set_settings", { args: { close: el.dataset.v } }),
  "care-go": () => {
    const r = care?.r;
    care = null;
    shutPopup();
    if (r === "breathe") return startSession("breathe");
    if (r === "look_away") return startSession("look");
    render(true);
  },
  "offer-yes": async () => {
    const x = offer;
    offer = null;
    if (x) await run("accept_suggestion", { clientId: x.client_id, sinceMs: x.since_ms });
  },
  "offer-no": () => {
    if (offer) void call("refuse_suggestion", { clientId: offer.client_id }).catch(() => {});
    offer = null;
    render(true);
  },
  forget: () => run("forget_habits"),
  listen: () => listen(),
  pour: async (el) => {
    pourAsk = false;
    const back = Number(el.dataset?.back ?? 0);
    try {
      pour = { ...(await call<WeekView>("week_view", { back })), back };
      error = null;
    } catch (e) {
      error = String(e);
    }
    pouring = !!pour && pour.clients.length > 0 && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => ((pouring = false), render(true)), 3600);
    toTop = true;
    openPanel("now");
  },
  "pour-close": () => {
    pour = null;
    toTop = true;
    render(true);
  },
  gap: async (el) => {
    await run("fill_gap", { startMs: Number(el.dataset.ms), minutes: Number(el.dataset.min), clientId: el.dataset.id ?? null });
    if (pour) pour = { ...(await call<WeekView>("week_view", { back: pour.back })), back: pour.back };
    render(true);
  },
  "copy-week": () => copy("week", pour ? [`Week of ${pour.from}: ${hours(pour.total_min)}`, ...pour.clients.map(([n, m]) => `${n}: ${hours(m)}`)].join("\n") : ""),
  "copy-code": () => copy("code", `claude mcp add popfocus --scope user -- "${snap!.exe}" --mcp`),
  "copy-desktop": () => copy("desktop", JSON.stringify({ mcpServers: { popfocus: { command: snap!.exe, args: ["--mcp"] } } }, null, 2)),
  tour: () => startTour(),
  "tour-next": () => goTour(1),
  "tour-back": () => goTour(-1),
  "tour-end": () => endTour(),
  "care-later": () => {
    if (care) void call("snooze_care", { reminder: care.r }).catch(() => {});
    care = null;
    shutPopup();
    render(true);
  },
  breathe: () => (session ? endSession() : startSession("breathe")),
  "session-end": () => endSession(),
  pattern: (el) => {
    pattern = el.dataset.v as PatternId;
    render(true);
  },
  sound: (el) => {
    const id = el.dataset.v as Sound;
    if (playing() === id) stopSound();
    else playSound(id, volume);
    render(true);
  },
  quit: () => void call("quit_app").catch(() => {}),
  shrink: () => {
    ticketsOpen = false;
    return setSize("icon");
  },
  panel: () => {
    if (!tour) return snap?.size === "full" ? setSize("compact") : openPanel(tab);
    tour.open = !tour.open; // the window is already wide; the card makes room
    render(true);
  },
  tab: (el) => {
    tab = el.dataset.tab as Tab;
    editMode = false;
    render(true);
  },
  tickets: () => {
    ticketsOpen = !ticketsOpen;
    if (prompt?.kind === "nudge") prompt = null;
    render(true);
  },
  quick: async (el) => {
    prompt = null;
    ticketsOpen = false;
    await run("quick", { index: Number(el.dataset.i) });
  },
  "edit-quick": () => openPanel("settings"),
  pause: async () => {
    prompt = null;
    await run("toggle_pause");
  },
  stop: async () => {
    prompt = null;
    alarm.on = false;
    await run("stop");
  },
  dismiss: () => {
    prompt = null;
    pourAsk = false;
    ticketsOpen = false;
    render(true);
  },
  recent: async (el) => {
    const q = snap?.recent[Number(el.dataset.i)];
    if (!q) return;
    // Shut until the pointer leaves, or a double click would switch straight back.
    shutTray();
    prompt = null;
    offer = null;
    await run("start", { args: { client_id: q.client_id, type_id: q.type_id, mode: q.mode } });
  },
  // Not on it any more: open up with all six tickets out.
  "nudge-no": () => {
    prompt = null;
    ticketsOpen = true;
    return setSize("compact");
  },
  "nudge-yes": () => {
    prompt = null;
    render(true);
  },
  "alarm-ok": () => {
    alarm.on = false;
    render(true);
  },
  again: () => {
    const l = snap?.last;
    prompt = null;
    if (l) void run("start", { args: { client_id: l.client_id, type_id: l.type_id, mode: l.mode } });
  },
  "open-settings": () => openPanel("settings"),
  "set-small": (el) => run("set_settings", { args: { small_button: el.dataset.v } }),
  chime: (el) => {
    const v = el.dataset.v as Chime;
    playChime(v, snap?.chime_volume ?? 60);
    void run("set_settings", { args: { chime: v } });
  },
  "try-popup": () => {
    openCard(CARE.find((c) => snap?.care[c.key] !== null)?.id ?? "water");
  },
  "set-tub": (el) => run("set_settings", { args: { tub_color: el.dataset.v } }),
  demo: () => startDemo(),
  "demo-next": () => demoGo(1),
  "demo-back": () => demoGo(-1),
  "demo-hold": () => holdDemo(),
  "demo-end": () => endDemo(),
  "set-look": (el) => run("set_settings", { args: { look: el.dataset.v } }),
  "set-theme": (el) => run("set_settings", { args: { theme: el.dataset.v } }),
  theme: () => run("set_settings", { args: { theme: snap?.theme === "dark" ? "light" : "dark" } }),
  fix: () => openSwitch(true),
  pick: (el) => {
    if (el.dataset.kind === "client") draft.client = el.dataset.id!;
    else draft.type = el.dataset.id!;
    render(true);
  },
  add: (el) => {
    draft.adding = el.dataset.kind as "client" | "type";
    render(true);
    document.getElementById(`new-${draft.adding}`)?.focus();
  },
  mode: (el) => {
    draft.mode = el.dataset.m as Mode;
    render(true);
  },
  plan: (el) => {
    draft.planned = el.dataset.m ? Number(el.dataset.m) : null;
    render(true);
  },
  start: () => doStart(),
  "save-edit": async () => {
    editMode = false;
    tab = "now";
    await run("relabel", { args: { client_id: draft.client, type_id: draft.type, mode: draft.mode, task: draft.task } });
  },
  "retro-save": async () => {
    await run("retro", {
      args: { client_id: retroDraft.client, type_id: retroDraft.type, mode: retroDraft.mode, task: retroDraft.task, date: retroDraft.date, time: retroDraft.time, minutes: Number(retroDraft.minutes) },
    });
    if (!error) {
      retroDraft.task = "";
      retroDraft.time = "";
      tab = "now";
      render(true);
    }
  },
rename: (el) => {
    renaming = el.dataset.id!;
    render(true);
    (document.getElementById("rename-input") as HTMLInputElement | null)?.select();
  },
  "rename-save": async (el) => {
    const name = (document.getElementById("rename-input") as HTMLInputElement).value.trim();
    const id = el.dataset.id ?? renaming;
    if (name) await run("update_item", { args: { id, name } });
    if (!error) renaming = null;
    render(true);
  },
  exclude: (el) => run("update_item", { args: { id: el.dataset.id, excluded: el.dataset.v === "true" } }),
  archive: (el) => run("update_item", { args: { id: el.dataset.id, archived: el.dataset.v === "true" } }),
  folder: async () => {
    const f = await pickFolder();
    if (f) await run("set_folder", { folder: f });
  },
  "open-folder": () => void call("open_log_folder").catch((e) => ((error = String(e)), render(true))),
  "save-user": () => run("set_settings", { args: { user: (document.getElementById("s-user") as HTMLInputElement).value } }),
  "first-folder": async () => {
    const f = await pickFolder();
    if (f) {
      firstDraft.folder = f;
      render(true);
    }
  },
"first-save": async () => {
    await run("first_run", { user: firstDraft.name, folder: firstDraft.folder, preset: firstDraft.preset });
    if (!error && snap?.configured && !snap.tour_done) await startTour();
  },
};

async function copy(what: string, text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied = what;
  } catch {
    error = "Couldn't copy. Click PopFocus once and try again.";
  }
  render(true);
  setTimeout(() => {
    if (copied === what) copied = "";
    render(true);
  }, 12_000);
}

async function listen() {
  if (hearing || !snap?.voice) return;
  hearing = "on";
  offer = null;
  render(true);
  try {
    const r = await call<{ said: string | null; snapshot: Snapshot }>("listen");
    snap = r.snapshot;
    error = null;
    lastLogged = r.said ? `Heard "${r.said}"` : "Didn't catch that";
    toastUntil = Date.now() + 5000;
  } catch (e) {
    error = String(e);
  }
  hearing = null;
  render(true);
}

// ---------- the walkthrough ----------

async function startTour() {
  const { Mock } = await import("./mock");
  const mock = new Mock();
  mock.practice(snap!);
  prompt = offer = care = session = null;
  closing = ticketsOpen = false;
  pour = null;
  tour = { step: 0, small: false, open: false, mock };
  await setSize("full");
}

async function goTour(by: number) {
  if (!tour) return;
  if (tour.step + by >= STEPS.length + 1) return endTour();
  tour.step = Math.max(0, tour.step + by);
  tour.small = tour.open = false;
  render(true);
}

async function endTour() {
  tour = null;
  late();
  tab = "now";
  await run("set_settings", { args: { tour_done: true } });
  // No tickets yet: that's the next thing to do, so open it.
  if (snap && !snap.quick.length) {
    openSec = "tickets";
    openPanel("settings");
  } else await setSize("compact");
}

/** Moves on when the person has done the step. */
function watchTour() {
  if (!tour || !snap) return;
  if (snap.size === "icon") tour.small = true;
  const next = advance(tour.step, snap, tour.small);
  if (next !== tour.step) {
    tour.step = next;
    tour.small = false;
  }
  if (snap.size === "compact") void setSize("full");
}

/** Level with the bucket when there's room, and never past the panel's own bottom. */
const cardTop = () => Math.max(PANEL.y, Math.min(112, PANEL.y + PANEL.h - 300));

function tourCard() {
  const st = STEPS[tour!.step];
  const last = !st;
  const need = !!st?.done;
  return `<div class="ring" aria-hidden="true"></div><svg class="lead" width="586" height="500" aria-hidden="true"><path/></svg>
    <div class="abs coach" data-hit role="dialog" aria-label="Walkthrough" style="left:${PANEL.x + (tour!.open ? 0 : 6)}px;top:${tour!.open ? PANEL.y + PANEL.h - TOUR_CARD : cardTop()}px;width:${PANEL.w - (tour!.open ? 0 : 12)}px${tour!.open ? `;height:${TOUR_CARD}px` : ""}">
      <p class="count2">Practice, ${Math.min(tour!.step + 1, STEPS.length)} of ${STEPS.length}</p>
      <h3>${last ? "That's all of it" : st.title}</h3>
      <p>${last ? (tour!.mock.items.some((i) => i.id === "acme") ? "Next, put your own clients on the tickets." : "Your real tub is right where you left it.") : (tour!.open && st.opened) || st.text}</p>
      <div class="dots">${STEPS.map((_, i) => `<i class="${i < tour!.step ? "did" : i === tour!.step ? "now" : ""}"></i>`).join("")}</div>
      <div class="row">${last ? "" : `<button class="mini" data-act="tour-end">End</button>`}<span class="grow"></span>${tour!.step && !last ? `<button class="btn ghost" data-act="tour-back">Back</button>` : ""}
        <button class="btn${need ? " ghost" : ""}" data-act="${last ? "tour-end" : "tour-next"}">${last ? (tour!.mock.items.some((i) => i.id === "acme") ? "Set up my tickets" : "Done") : need ? "Skip" : "Next"}</button></div></div>`;
}

function placeRing() {
  const el = STEPS[tour!.step] && document.querySelector<HTMLElement>(STEPS[tour!.step].at);
  const ring = document.querySelector<HTMLElement>(".ring");
  const lead = document.querySelector<SVGPathElement>(".lead path");
  const card = document.querySelector<HTMLElement>(".coach");
  if (!ring || !lead || !card) return;
  ring.hidden = !el;
  if (!el) return lead.setAttribute("d", "");
  const { left: shift, top: drop } = app.getBoundingClientRect(); // the ring and the line are drawn inside the page's own frame
  const place = (e: Element) => { const b = e.getBoundingClientRect(); return new DOMRect(b.left - shift, b.top - drop, b.width, b.height); };
  const c = place(card);
  let r = place(el);
  // A ticket's foot is hidden inside the tub, behind the red x: ring only what shows.
  if (el.classList.contains("ticket")) r = new DOMRect(r.left, r.top, r.width, BY - 6 - r.top);
  Object.assign(ring.style, { left: `${r.left - 5}px`, top: `${r.top - 5}px`, width: `${r.width + 10}px`, height: `${r.height + 10}px` });
  const y = Math.max(c.top + 14, Math.min(c.bottom - 14, r.top + r.height / 2));
  const [from, to] = c.left < r.left ? [c.right, r.left - 5] : [c.left, r.right + 5];
  lead.setAttribute("d", `M${from} ${y} H${(from + to) / 2} V${r.top + r.height / 2} H${to}`);
}

// ---------- the demo ----------

/** The card in the corner, for show. */
function openCard(reminder: Reminder) {
  if (inTauri) void callReal("try_popup", { reminder }).catch(() => {});
  else parent.postMessage({ popfocus: "popup", reminder }, "*");
}
function closeCard() {
  if (inTauri) void callReal("close_popup").catch(() => {});
  else parent.postMessage({ popfocus: "popup-close" }, "*");
}

function calm() {
  prompt = offer = care = session = pour = null;
  alarm.on = closing = ticketsOpen = pourAsk = false;
}

async function startDemo() {
  if (!snap || tour) return;
  const steps = demoSteps(snap);
  const { Mock } = await import("./mock");
  const mock = new Mock();
  mock.practice(snap);
  calm();
  demo = { steps, i: 0, from: 0, heldAt: null, mock };
  showStep();
}

function showStep() {
  if (!demo) return;
  const st = demo.steps[demo.i], had = demo.popup;
  clearTimeout(demo.popup);
  demo.popup = undefined;
  calm();
  demo.from = Date.now();
  demo.heldAt = null;
  if (had && !st?.popup) closeCard();
  demo.mock.stage(st?.day ?? 0.55, st?.event?.kind === "returned");
  if (st?.breathe) session = { kind: "breathe", from: performance.now() - 3000 };
  if (st?.pour) pourAsk = true;
  // A short wait, so clicking quickly through never leaves the wrong card behind.
  if (st?.popup) demo.popup = setTimeout(() => openCard(st.popup!), 250);
  if (st?.event) show(st.event, !st.sound);
  else void refresh(true);
}

function demoGo(by: number) {
  if (!demo) return;
  if (demo.i >= demo.steps.length && by > 0) return endDemo();
  demo.i = Math.max(0, Math.min(demo.steps.length, demo.i + by));
  showStep();
}

function holdDemo() {
  if (!demo) return;
  if (demo.heldAt) {
    demo.from += Date.now() - demo.heldAt;
    demo.heldAt = null;
  } else demo.heldAt = Date.now();
  render(true);
}

function endDemo() {
  if (!demo) return;
  clearTimeout(demo.popup);
  if (demo.popup) closeCard();
  demo = null;
  calm();
  shownKernels = shownSpill = null;
  void refresh(true).then(late);
}

/** Whatever the real bucket wanted to say meanwhile. */
function late() {
  const w = waiting;
  waiting = [];
  w.forEach((e) => onEvent(e));
}

setInterval(() => {
  if (!demo) return;
  // Left on hold or on the last card, it hands the real tub back after a while.
  if (demo.heldAt) return void (Date.now() - demo.heldAt > 180_000 && endDemo());
  const t = Date.now() - demo.from;
  if (demo.i >= demo.steps.length ? t > 30_000 : t > DEMO_MS) demo.i >= demo.steps.length ? endDemo() : demoGo(1);
}, 100);

function demoCard() {
  const d = demo!, st = d.steps[d.i], n = d.steps.length;
  const gone = (d.heldAt ?? Date.now()) - d.from;
  return `<div class="abs coach" data-hit role="dialog" aria-label="Demo" style="left:${PANEL.x + 6}px;top:${cardTop()}px;width:${PANEL.w - 12}px">
      <p class="count2">Demo, ${Math.min(d.i + 1, n)} of ${n}. Nothing is logged.</p>
      <h3>${esc(st?.title ?? "That's your setup")}</h3>
      <p>${esc(st?.text ?? "Change anything in Settings or Breaks, then press Demo again to see the difference.")}</p>
      <div class="dots thin">${d.steps.map((_, i) => `<i class="${i < d.i ? "did" : ""}">${i === d.i ? `<u class="${d.heldAt ? "held" : ""}" style="animation-duration:${DEMO_MS}ms;animation-delay:${-gone}ms"></u>` : ""}</i>`).join("")}</div>
      <div class="row">${st ? `<button class="mini" data-act="demo-end">Stop</button>` : ""}<span class="grow"></span>
        ${d.i ? `<button class="btn ghost" data-act="demo-back">Back</button>` : ""}
        ${st ? `<button class="btn ghost" data-act="demo-hold" aria-label="${d.heldAt ? "Carry on" : "Hold this one"}" data-tip="${d.heldAt ? "Carry on" : "Hold this one"}">${d.heldAt ? glyph.play : glyph.pause}</button>` : ""}
        <button class="btn" data-act="${st ? "demo-next" : "demo-end"}">${st ? "Next" : "Done"}</button></div></div>`;
}

/** Tickets save the moment a slot is complete or cleared. A half-picked one keeps its saved value. */
async function saveSlot() {
  if (!snap) return;
  const saved = slotsFrom(snap);
  slotDraft = saved.map((_, i) => {
    const v = (id: string) => (document.getElementById(id) as HTMLSelectElement).value;
    const sup = document.getElementById(`q-m-${i}`) as HTMLInputElement | null;
    return { c: v(`q-c-${i}`), t: v(`q-t-${i}`), m: sup?.checked ? "supervising" : "attended" };
  });
  const keep = slotDraft.map((d, i) => (!!d.c === !!d.t ? d : saved[i]));
  await run("set_quick", { quick: keep.map((d) => (d.c && d.t ? { client_id: d.c, type_id: d.t, mode: d.m } : null)) });
}

const setCare = (patch: Partial<CarePlan>) => run("set_settings", { args: { care: { ...snap!.care, ...patch } } });

// ---------- a guided minute, or 20 seconds of looking away ----------

/** Answered on the bucket: the card in the corner goes too. */
function shutPopup() {
  if (snap?.popup && inTauri) void callReal("close_popup").catch(() => {});
}

function startSession(kind: "breathe" | "look") {
  session = { kind, from: performance.now() };
  prompt = null;
  care = null;
  render(true);
}
function endSession() {
  session = null;
  render(true);
}
setInterval(() => {
  const word = document.querySelector<HTMLElement>("[data-breath-word]");
  if (!session || !word) return;
  const t = (performance.now() - session.from) / 1000;
  const b = session.kind === "breathe" ? breathAt(pattern, t) : { word: t < 20 ? "look far away" : "welcome back", left: Math.max(0, Math.ceil(20 - t)), air: 0, done: t >= 20 };
  word.textContent = b.word;
  document.querySelector("[data-breath-left]")!.textContent = b.left ? String(b.left) : "";
  // The tub breathes along. Simple style and reduced motion keep it still.
  const tub = document.querySelector<HTMLElement>("[data-tub], [data-breathes]");
  if (tub) tub.style.transform = snap?.look === "simple" || matchMedia("(prefers-reduced-motion: reduce)").matches ? "" : `scale(${(1 + b.air * 0.05).toFixed(4)})`;
  // Hold the last word for a moment, then hand the label back.
  if (b.done) {
    session.doneAt ??= t;
    if (t - session.doneAt > 1.8) endSession();
  }
}, 80);

// Drag the bucket by pressing and moving; a press without movement is a click.
let downAt: { x: number; y: number } | null = null;
let dragged = false;
app.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  if (alarm.on && !demo) {
    alarm.on = false;
    render(true);
  }
  const t = e.target as HTMLElement;
  dragged = false;
  if (t.closest("[data-drag]") && !t.closest("button:not([data-drag]),input,select,label,.btn")) downAt = { x: e.screenX, y: e.screenY };
});
window.addEventListener("mousemove", (e) => {
  if (downAt && Math.hypot(e.screenX - downAt.x, e.screenY - downAt.y) > 4) {
    downAt = null;
    dragged = true;
    const open = !!peek;
    shutTray();
    if (open) render(true);
    void startDrag();
  }
});
window.addEventListener("mouseup", () => setTimeout(() => (downAt = null), 0));

app.addEventListener("click", (e) => {
  if (dragged) return void (dragged = false);
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  const fn = el?.dataset.act ? actions[el.dataset.act] : undefined;
  // In the demo the tub is a picture of itself: a click on it means "got it, next".
  if (demo && !(e.target as HTMLElement).closest(".coach")) return demoGo(1);
  if (el && fn) void fn(el);
});

// Right-click anywhere on the bucket opens the real menu (Hide, Shrink, Quit...).
app.addEventListener("contextmenu", (e) => {
  if (!inTauri) return;
  e.preventDefault();
  void call("context_menu").catch(() => {});
});

app.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  const map: Record<string, () => void> = {
    task: () => (draft.task = t.value),
    "f-name": () => (firstDraft.name = t.value),
    "r-date": () => (retroDraft.date = t.value),
    "r-time": () => (retroDraft.time = t.value),
    "r-min": () => (retroDraft.minutes = t.value),
    "r-task": () => (retroDraft.task = t.value),
    volume: () => setVolume((volume = Number(t.value))),
  };
  map[t.id]?.();
});

app.addEventListener("change", async (e) => {
  const t = e.target as HTMLInputElement & HTMLSelectElement;
  if (t.id === "r-client") retroDraft.client = t.value;
  else if (t.id === "r-type") retroDraft.type = t.value;
  else if (t.id === "r-mode") retroDraft.mode = t.value as Mode;
  else if (t.id === "s-capture") await run("set_settings", { args: { hide_from_capture: t.checked } });
  else if (t.id === "s-auto") await run("set_settings", { args: { autostart: t.checked } });
  else if (/^q-[ctm]-/.test(t.id)) await saveSlot();
  else if (t.id === "care-calls") await setCare({ hold_on_calls: t.checked });
  else if (t.id === "s-suggest") await run("set_settings", { args: { suggest: t.checked } });
  else if (t.id === "s-popup") await run("set_settings", { args: { popup: t.checked } });
  else if (t.id === "chime-vol") {
    playChime(snap?.chime ?? "none", Number(t.value));
    await run("set_settings", { args: { chime_volume: Number(t.value) } });
  } else if (t.id === "s-voice") await run("set_settings", { args: { voice: t.checked } });
  else if (t.id === "s-pour") await run("set_settings", { args: { pour: t.checked } });
  else if (t.id === "quiet-a") await setCare({ quiet_start: Number(t.value) });
  else if (t.id === "quiet-b") await setCare({ quiet_end: Number(t.value) });
  else if (t.id.startsWith("care-n-")) await setCare({ [CARE.find((c) => `care-n-${c.id}` === t.id)!.key]: Number(t.value) });
  else if (t.id.startsWith("care-")) {
    const c = CARE.find((x) => `care-${x.id}` === t.id)!;
    await setCare({ [c.key]: t.checked ? c.first : null });
  } else if (t.id === "s-popcorn") await run("set_settings", { args: { popcorn: t.checked } });
  else if (t.id === "s-drift") await run("set_settings", { args: { drift_min: Number(t.value) } });
  else if ((t.id === "s-preset" || t.id === "f-preset") && t.files?.[0]) {
    const file = t.files[0];
    const text = await file.text();
    if (t.id === "f-preset") {
      firstDraft.preset = text;
      firstDraft.presetName = file.name;
      render(true);
    } else await run("import_preset", { json: text });
  }
});

window.addEventListener("keydown", async (e) => {
  if (demo) {
    if (e.key === "Escape") endDemo();
    else if (e.key === "ArrowRight") demoGo(1);
    else if (e.key === "ArrowLeft") demoGo(-1);
    return;
  }
  if (alarm.on) {
    alarm.on = false;
    e.preventDefault();
    return render(true);
  }
  const t = e.target as HTMLElement;
  const typing = (t instanceof HTMLInputElement && t.type !== "checkbox" && t.type !== "range") || t instanceof HTMLSelectElement;
  if (typing && e.key === "Enter") {
    if (t.id === "new-client" || t.id === "new-type") {
      const kind = t.id === "new-client" ? "client" : "type";
      const name = (t as HTMLInputElement).value.trim();
      if (!name) return;
      await run("add_item", { kind, name });
      if (!error && snap) {
        const made = (kind === "client" ? snap.clients : snap.types).find((i) => i.name.toLowerCase() === name.toLowerCase());
        if (made) kind === "client" ? (draft.client = made.id) : (draft.type = made.id);
        draft.adding = null;
        render(true);
      }
      return;
    }
    if (t.id === "rename-input") return void actions["rename-save"](t);
    if (tab === "switch") return void (editMode ? actions["save-edit"](t) : doStart());
    if (t.id === "f-name") return void actions["first-save"](t);
    return;
  }
  if (typing) {
    if (e.key === "Escape") {
      t.blur();
      if (renaming) {
        renaming = null;
        render(true);
      }
    }
    return;
  }
  if (!snap?.configured) return;
  if (tour && e.key === "Escape") return void endTour();
  if (e.key.toLowerCase() === "v" && !e.ctrlKey && !e.altKey && snap.voice) return void listen();
  if (e.key === " " && !(t instanceof HTMLButtonElement) && !(t instanceof HTMLInputElement)) {
    e.preventDefault();
    if (snap.open) await run("toggle_pause");
  } else if (/^[1-6]$/.test(e.key) && !e.ctrlKey && !e.altKey) {
    const i = Number(e.key) - 1;
    if (snap.quick.some((q) => q.index === i)) {
      const el = document.createElement("b");
      el.dataset.i = String(i);
      await actions.quick(el);
    }
  } else if (e.key === "Escape") {
    if (peek && !prompt && !care && !offer && !session && !pourAsk) {
      shutTray();
      return render();
    }
    if (ticketsOpen || prompt || closing || care || session || offer || pourAsk || pour) {
      offer = null;
      pourAsk = false;
      pour = null;
      ticketsOpen = false;
      prompt = null;
      closing = false;
      care = null;
      session = null;
      return render(true);
    }
    if (snap.size === "full") return void setSize("compact");
    const now = Date.now();
    if (snap.open && now - lastEsc < 1500) {
      lastEsc = 0;
      await run("abandon");
    } else if (snap.open) {
      lastEsc = now;
      error = "Press Esc again to abandon this block.";
      render(true);
      setTimeout(() => {
        if (error?.startsWith("Press Esc")) {
          error = null;
          render(true);
        }
      }, 1500);
    }
  }
});

// ---------- alarm sound ----------

let audio: AudioContext | null = null;
function beep() {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = "square";
    o.frequency.value = 880;
    g.gain.value = 0.06;
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + 0.12);
  } catch { /* no audio */ }
}
setInterval(() => {
  if (!alarm.on) return;
  alarm.frame++;
  if (Date.now() - alarm.started > 120_000) {
    alarm.on = false;
    return render(true);
  }
  if (alarm.frame % 2 === 0) beep();
  tickLive();
}, 250);

function onEvent(e: PfEvent, silent = false) {
  if (demo && e.kind === "care_done") return void ((care = null), render(true)); // they answered the example
  if (tour || demo) return void waiting.push(e); // practice time: the real bucket can wait
  show(e, silent);
}
function show(e: PfEvent, silent = false) {
  if (e.kind === "alarm") alarm = { on: true, frame: 0, started: Date.now() };
  else if (e.kind === "nudge") prompt = { kind: "nudge", until: Date.now() + 20_000 };
  else if (e.kind === "returned") {
    // Ask on the label. Only "Open up" may change the size or fan the tickets.
    if (snap?.on_return === "off") return;
    prompt = { kind: "returned", has_block: e.has_block };
    if (snap?.on_return === "open") {
      if (!e.has_block) ticketsOpen = true;
      if (snap.size === "icon") void setSize("compact");
    }
  } else if (e.kind === "suggest") {
    offer = { ...e, until: Date.now() + 45_000 };
  } else if (e.kind === "pour") {
    pourAsk = true;
  } else if (e.kind === "care") {
    care = { r: e.reminder, until: Date.now() + 90_000 };
    if (snap && !silent) playChime(snap.chime, snap.chime_volume);
  } else if (e.kind === "care_done") {
    care = null; // answered on the card in the corner
  }
  void refresh(true);
}

async function refresh(force = false) {
  try {
    snap = await call("snapshot");
  } catch (e) {
    error = String(e);
  }
  noteLogged();
  // The drift nudge answers itself "yes" after 20 seconds and never takes focus.
  if (prompt?.kind === "nudge" && Date.now() > prompt.until) prompt = null;
  if (offer && (Date.now() > offer.until || snap?.open?.client_id === offer.client_id)) offer = null; // no answer changes nothing
  if (care && Date.now() > care.until) care = null; // unanswered is fine
  // First run needs the panel.
  if (snap && !snap.configured && snap.size !== "full") void call("set_size", { size: "full" }).then((s) => (snap = s as Snapshot));
  render(force);
}

setupTips(app);
void on("pf-event", (e) => onEvent(e));
void on("pf-open", (v) => (endDemo(), v === "voice" ? void listen() : openPanel(v === "retro" ? "past" : "now")));
void on("pf-changed", async () => {
  if (tour || demo) await callApp("snapshot").catch(() => {}); // it may have been dragged
  void refresh(true);
});
void on("pf-blank", () => void blank());
if (inTauri) {
  // The room around the bucket is only see-through window. The app reports the pointer, since clicks and moves pass through there.
  void on("pf-hover", (h) => hover(h.over, h.left));
} else {
  const left = new URLSearchParams(location.search).get("side") === "left";
  if (left) app.style.left = `${PAD}px`;
  app.addEventListener("mouseover", (e) => hover(!!(e.target as HTMLElement).closest("[data-hit]"), left));
  document.documentElement.addEventListener("mouseleave", () => hover(false, left));
}
// Tabbing onto the small bucket shows them too, on the side they were last on.
app.addEventListener("focusin", (e) => {
  const t = e.target as HTMLElement;
  if (snap?.size !== "icon" || peek || peekQuiet || !t.matches(":focus-visible")) return;
  peek = lastSide;
  render();
});
window.addEventListener("blur", () => {
  if (!peek || hovered) return;
  peek = null;
  render();
});
void refresh(true);
setInterval(() => void refresh(), 1000);

// Design review only (browser): ?prompt=returned|nudge|alarm&tab=switch|past|settings&tickets=1
if (!inTauri) {
  const q = new URLSearchParams(location.search);
  const p = q.get("prompt");
  if (p === "returned") {
    prompt = { kind: "returned", has_block: q.get("demo") !== "idle" };
  }
  if (p === "nudge") prompt = { kind: "nudge", until: Date.now() + 3_600_000 };
  if (p === "alarm") alarm = { on: true, frame: 0, started: Date.now() + 3_600_000 };
  if (q.get("tab")) tab = q.get("tab") as Tab;
  if (q.get("tickets")) ticketsOpen = true;
  if (q.get("sec")) openSec = q.get("sec") as Section;
  if (q.get("closing")) closing = true;
  if (q.get("offer")) offer = { client_id: "juno-foods", client: "Juno Foods", reason: "Juno Foods is in the window's title", since_ms: Date.now() - 4 * 60000, until: Date.now() + 3_600_000 };
  if (q.get("hearing")) hearing = "on";
  if (q.get("pourask")) pourAsk = true;
  if (q.get("care")) care = { r: q.get("care") as Reminder, until: Date.now() + 3_600_000 };
  if (q.get("peek")) peek = q.get("side") === "left" ? "left" : "right";
  if (q.get("session")) session = { kind: q.get("session") as "breathe" | "look", from: performance.now() - 4000 };

  // The manual page frames this window, sends it moments of the day, and hears back what it shows.
  if ("__DEMO" in window && parent !== window) {
    const tell = () => snap && parent.postMessage({ popfocus: "state", size: snap.size, theme: snap.theme, tub: snap.tub_color, demo: !!demo, client: snap.open?.client ?? "", paused: !!snap.open?.paused, popup: snap.popup, chime: snap.chime, volume: snap.chime_volume }, "*");
    window.addEventListener("message", async (m) => {
      const d = m.data as { popfocus?: string; event?: PfEvent; act?: string; size?: Size; settings?: Record<string, unknown>; tab?: Tab; pause?: boolean; reset?: boolean; peek?: boolean };
      if (m.source !== parent || d?.popfocus !== "do") return;
      if (d.reset) {
        endDemo();
        calm();
        hearing = null;
      }
      if (d.settings) await run("set_settings", { args: d.settings });
      if (d.size) await setSize(d.size);
      if (d.pause !== undefined && !!snap?.open?.paused !== d.pause) await run("toggle_pause");
      if (d.tab) openPanel(d.tab);
      if (d.event) onEvent(d.event, true);
      if (d.act) void actions[d.act]?.(app);
      if (d.peek) (peek = "right"), render(true); // the page shows the tickets first, since a phone has no pointer to hover with
      tell();
    });
    app.addEventListener("click", () => setTimeout(tell, 60));
    setInterval(tell, 1000);
  }
}
