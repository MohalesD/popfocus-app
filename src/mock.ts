// Browser-only stand-in for the Rust commands, used for design review and
// screenshots (`npm run dev`, then open http://localhost:1420/?demo=running).
// It is never loaded inside the app.

import type { ItemView, Look, Mode, QuickView, Size, Snapshot, Theme } from "./api";

/** The manual page runs this window in a frame and brings its own example clients. */
export interface Demo {
  clients: string[];
  types: string[];
  excluded: string[];
  quick: [string, string, Mode][];
  task: string;
  user: string;
  folder: string;
  size?: Size;
}
export const demo = (globalThis as unknown as { __DEMO?: Demo }).__DEMO;
const idOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

interface Item extends ItemView {
  kind: "client" | "type";
}

export class Mock {
  items: Item[] = [];
  quick: ({ client_id: string; type_id: string; mode: Mode } | null)[] = [];
  recent: { client_id: string; type_id: string; mode: Mode }[] = [];
  open: { client_id: string; type_id: string; mode: Mode; task: string; planned_min: number | null; start: number; pausedAt: number | null; pausedMs: number } | null = null;
  size: Size = "compact";
  theme: Theme = "light";
  look: Look = "full";
  popcorn = true;
  onReturn: Snapshot["on_return"] = "quiet";
  closeAct: Snapshot["close"] = "ask";
  care: Snapshot["care"] = { look_away_min: 20, stretch_min: null, walk_min: 90, water_min: null, breathe_min: null, wrap_up_at: null, quiet_start: 1260, quiet_end: 420, hold_on_calls: true };
  flags: Pick<Snapshot, "suggest" | "voice" | "pour" | "tour_done" | "popup" | "chime" | "chime_volume" | "small_button" | "tub_color" | "drift_min"> = { suggest: true, voice: true, pour: true, tour_done: true, popup: false, chime: "none", chime_volume: 60, small_button: "pause", tub_color: "blue", drift_min: 50 };
  planH = 40;
  exe = "C:\\Users\\you\\AppData\\Local\\PopFocus\\popfocus.exe";
  gaps = [{ day: 1, h: 13, m: 15, minutes: 75 }, { day: 2, h: 10, m: 30, minutes: 40 }];
  configured = true;
  user = "You";
  logged: string | null = null;
  todayMin = 312;
  weekMin = 1410;

  constructor() {
    const add = (kind: Item["kind"], name: string, excluded = false) =>
      this.items.push({ kind, id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, excluded, archived: false, lane: null });
    ["Cove Hotel", "Juno Foods", "North Clinic"].forEach((n) => add("client", n));
    add("client", "Personal", true);
    ["Retainer", "Build", "Talent ARM", "BD", "Admin"].forEach((n) => add("type", n));
    add("type", "Learning", true);
    this.quick = [
      { client_id: "cove-hotel", type_id: "retainer", mode: "attended" },
      { client_id: "juno-foods", type_id: "build", mode: "attended" },
      { client_id: "north-clinic", type_id: "build", mode: "supervising" },
      { client_id: "north-clinic", type_id: "bd", mode: "attended" },
    ];
    if (demo) {
      this.items = [];
      demo.clients.forEach((n) => add("client", n, demo.excluded.includes(n)));
      demo.types.forEach((n) => add("type", n, demo.excluded.includes(n)));
      this.quick = demo.quick.map(([c, t, mode]) => ({ client_id: idOf(c), type_id: idOf(t), mode }));
      this.user = demo.user;
    }
    const q = new URLSearchParams(globalThis.location?.search);
    const state = q.get("demo") ?? "running";
    this.size = (q.get("size") as Size) ?? demo?.size ?? "compact";
    this.theme = (q.get("theme") as Theme) ?? "light";
    if (q.get("smallbtn")) this.flags.small_button = q.get("smallbtn") as Snapshot["small_button"];
    if (q.get("chime")) this.flags.chime = q.get("chime") as Snapshot["chime"];
    if (q.get("tub")) this.flags.tub_color = q.get("tub") as Snapshot["tub_color"];
    if (q.get("popup")) this.flags.popup = true;
    if (q.get("today")) this.todayMin = Number(q.get("today"));
    if (q.get("look")) this.look = q.get("look") as Look;
    if (q.get("popcorn") === "0") this.popcorn = false;
    if (state === "first") this.configured = false;
    if (state === "running" || state === "paused" || state === "planned") {
      this.open = {
        ...this.quick[0]!,
        task: demo?.task ?? "Handbook edits",
        planned_min: state === "planned" ? 50 : null,
        start: Date.now() - (47 * 60 + 12) * 1000,
        pausedAt: state === "paused" ? Date.now() - 4 * 60000 : null,
        pausedMs: 0,
      };
    }
  }

  name(id: string) {
    return this.items.find((i) => i.id === id)?.name ?? id;
  }

  /** Made-up totals over the first three clients, or as many as there are, biggest first. */
  split(...min: number[]): [string, number][] {
    const c = this.items.filter((i) => i.kind === "client");
    return min.flatMap((m, i) => (c[i] && m > 0 ? [[c[i].name, m] as [string, number]] : [])).sort((a, b) => b[1] - a[1]);
  }

  snap(): Snapshot {
    const now = Date.now();
    const o = this.open;
    const el = o ? (o.pausedAt ?? now) - o.start - o.pausedMs : 0;
    const qv = (q: { client_id: string; type_id: string; mode: Mode }, index: number): QuickView => ({
      index,
      ...q,
      client: this.name(q.client_id),
      work_type: this.name(q.type_id),
    });
    const list = (k: Item["kind"]) => this.items.filter((i) => i.kind === k && !i.archived);
    return {
      configured: this.configured,
      user: this.user,
      log_folder: this.configured ? demo?.folder ?? "C:\\Users\\you\\Documents\\Hours" : null,
      suggested_folder: "C:\\Users\\you\\Documents\\Hours",
      size: this.size,
      theme: this.theme,
      look: this.look,
      popcorn: this.popcorn,
      on_return: this.onReturn,
      close: this.closeAct,
      care: this.care,
      ...this.flags,
      learned: 212,
      call: null,
      exe: this.exe,
      open: o
        ? {
            client_id: o.client_id,
            client: this.name(o.client_id),
            type_id: o.type_id,
            work_type: this.name(o.type_id),
            mode: o.mode,
            task: o.task,
            planned_min: o.planned_min,
            elapsed_ms: el,
            paused: o.pausedAt !== null,
            pause_reason: o.pausedAt !== null ? "idle" : null,
          }
        : null,
      last: this.quick[0] && qv(this.quick[0], 99),
      recent: [...this.recent, ...this.quick]
        .filter((q, i, all) => q && !(o && o.client_id === q.client_id && o.type_id === q.type_id) && all.findIndex((x) => x?.client_id === q.client_id && x.type_id === q.type_id) === i)
        .slice(0, 3)
        .map((q) => qv(q!, 99)),
      quick: this.quick.flatMap((q, i) => (q ? [qv(q, i)] : [])),
      clients: list("client"),
      types: list("type"),
      archived: [],
      totals: {
        today_min: this.todayMin,
        week_min: this.weekMin,
        today_by_client: this.split(190, 0, 122),
        week_by_client: this.split(700, 190, 520),
        week_by_type: [["Retainer", 600], ["Build", 610], ["BD", 200]],
        week_retro_min: 95,
        week_supervising_min: 380,
        week_excluded_min: 60,
      },
      today_live_min: this.todayMin + el / 60000,
      week_live_min: this.weekMin + el / 60000,
      week_plan_h: this.planH,
      pending: 0,
      last_error: null,
      last_logged: this.logged,
      shortcut_errors: [],
      hide_from_capture: true,
      autostart: true,
      version: __APP_VERSION__,
    };
  }

  /** The first ticket, running for a while, with the day filled to `share` of the target. For the demo. */
  stage(share: number, paused: boolean) {
    const q = this.quick.find(Boolean)!, min = 47;
    this.todayMin = Math.max(0, (this.planH / 5) * 60 * share - min);
    this.open = { ...q, task: "", planned_min: null, start: Date.now() - min * 60_000 - 12_000, pausedAt: paused ? Date.now() : null, pausedMs: 0 };
  }

  /** A practice bucket for the walkthrough: their tickets if they have two, samples if not. */
  practice(s: Snapshot) {
    this.open = null;
    this.recent = [];
    this.logged = null;
    this.todayMin = 150;
    this.size = "full";
    Object.assign(this, { theme: s.theme, look: s.look, popcorn: s.popcorn, closeAct: s.close, onReturn: s.on_return, care: s.care, planH: s.week_plan_h, user: s.user, exe: s.exe });
    for (const k of Object.keys(this.flags) as (keyof Mock["flags"])[]) Object.assign(this.flags, { [k]: s[k] });
    if (s.quick.length > 1 && s.quick[0].index === 0 && s.quick[1].index === 1) {
      this.items = [...s.clients.map((c) => ({ ...c, kind: "client" as const })), ...s.types.map((c) => ({ ...c, kind: "type" as const }))];
      this.quick = Array.from({ length: 6 }, (_, i) => s.quick.find((q) => q.index === i) ?? null).map((q) => q && { client_id: q.client_id, type_id: q.type_id, mode: q.mode });
    } else {
      const it = (kind: Item["kind"], id: string, name: string) => ({ kind, id, name, excluded: false, archived: false, lane: null });
      this.items = [it("client", "acme", "Acme"), it("client", "luna", "Luna"), it("type", "build", "Build"), it("type", "calls", "Calls")];
      this.quick = [{ client_id: "acme", type_id: "build", mode: "attended" }, { client_id: "luna", type_id: "calls", mode: "attended" }];
    }
  }

  close() {
    if (!this.open) return;
    const { client_id, type_id, mode } = this.open;
    this.recent = [{ client_id, type_id, mode }, ...this.recent.filter((q) => q.client_id !== client_id || q.type_id !== type_id)];
    const now = Date.now();
    const min = ((this.open.pausedAt ?? now) - this.open.start - this.open.pausedMs) / 60000;
    this.todayMin += min;
    this.weekMin += min;
    this.logged = `Logged ${min.toFixed(1)} min · ${this.name(this.open.client_id)} / ${this.name(this.open.type_id)}`;
    this.open = null;
  }

  call(cmd: string, a: Record<string, any>): Snapshot {
    const now = Date.now();
    if (cmd === "week_view") {
      const mon = new Date();
      mon.setHours(0, 0, 0, 0);
      mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7) - 7 * a.back);
      const gaps = this.gaps.map((g) => ({ start_ms: new Date(mon).setHours(24 * (g.day - 1) + g.h, g.m), minutes: g.minutes }));
      return { from: `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, "0")}-${String(mon.getDate()).padStart(2, "0")}`, clients: this.split(700, 190, 520), total_min: 1410, gaps } as never;
    }
    if (cmd === "fill_gap") this.gaps.shift();
    if (cmd === "listen") {
      this.call("quick", { index: 1 });
      return { said: "now switching to juno foods", snapshot: this.snap() } as never;
    }
    if (cmd === "accept_suggestion") {
      this.close();
      this.open = { client_id: a.clientId, type_id: "build", mode: "attended", task: "", planned_min: null, start: a.sinceMs ?? now, pausedAt: null, pausedMs: 0 };
    }
    switch (cmd) {
      case "start":
        this.close();
        this.open = { ...a.args, task: a.args.task ?? "", planned_min: a.args.planned_min ?? null, start: now, pausedAt: null, pausedMs: 0 };
        break;
      case "quick": {
        const q = this.quick[a.index];
        if (q && !(this.open && this.open.client_id === q.client_id && this.open.type_id === q.type_id)) {
          this.close();
          this.open = { ...q, task: "", planned_min: null, start: now, pausedAt: null, pausedMs: 0 };
        }
        break;
      }
      case "stop":
      case "abandon":
        this.close();
        break;
      case "toggle_pause":
        if (this.open) {
          if (this.open.pausedAt) {
            this.open.pausedMs += now - this.open.pausedAt;
            this.open.pausedAt = null;
          } else this.open.pausedAt = now;
        }
        break;
      case "set_settings":
        if (a.args?.theme) this.theme = a.args.theme;
        for (const k of Object.keys(this.flags)) if (a.args?.[k] != null) Object.assign(this.flags, { [k]: a.args[k] });
        if (a.args?.care) this.care = a.args.care;
        if (a.args?.on_return) this.onReturn = a.args.on_return;
        if (a.args?.close) this.closeAct = a.args.close;
        if (a.args?.look) this.look = a.args.look;
        if (a.args?.popcorn != null) this.popcorn = a.args.popcorn;
        break;
      case "set_size":
        this.size = a.size;
        break;
      case "folder_entries":
        return 0 as unknown as Snapshot;
      case "first_run":
        this.configured = true;
        this.user = a.user;
        break;
      case "add_item": {
        const id = String(a.name).toLowerCase().replace(/[^a-z0-9]+/g, "-");
        this.items.push({ kind: a.kind, id, name: a.name, excluded: false, archived: false, lane: null });
        break;
      }
      case "set_quick":
        this.quick = a.quick;
        break;
      case "relabel":
        if (this.open) Object.assign(this.open, Object.fromEntries(Object.entries(a.args).filter(([, v]) => v != null)));
        break;
      case "update_item": {
        const it = this.items.find((i) => i.id === a.args.id);
        if (it) {
          if (a.args.name) it.name = a.args.name;
          if (a.args.archived != null) it.archived = a.args.archived;
          if (a.args.excluded != null) it.excluded = a.args.excluded;
        }
        break;
      }
    }
    return this.snap();
  }
}
