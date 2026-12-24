import { describe, expect, it } from "vitest";
import { clock, fill, initials, shortClock } from "./format";

describe("clock", () => {
  it("shows m:ss under an hour and h:mm:ss over", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(47 * 60000 + 12000)).toBe("47:12");
    expect(clock(3600000 + 47 * 60000 + 12000)).toBe("1:47:12");
    expect(clock(-5)).toBe("0:00");
  });
  it("short clock for the icon size", () => {
    expect(shortClock(47 * 60000)).toBe("47m");
    expect(shortClock(107 * 60000)).toBe("1h47");
  });
});

describe("fill", () => {
  it("tracks the plan when there is one", () => {
    expect(fill(25 * 60000, 50)).toBe(0.5);
    expect(fill(90 * 60000, 50)).toBe(1);
  });
  it("cycles each hour with no plan", () => {
    expect(fill(30 * 60000, null)).toBe(0.5);
    expect(fill(60 * 60000, null)).toBe(1);
    expect(fill(90 * 60000, null)).toBe(0.5);
  });
});

describe("initials", () => {
  it("abbreviates names", () => {
    expect(initials("Green Heron")).toBe("GH");
    expect(initials("MARLOW")).toBe("MAR");
    expect(initials("")).toBe("");
  });
});

import { abbrClient, abbrType } from "./bucket";
describe("ticket labels", () => {
  it("keep client tickets distinct and short", () => {
    expect(abbrClient("MARLOW")).toBe("MARLOW");
    expect(abbrClient("Green Heron")).toBe("GREEN");
    expect(abbrClient("Pinewood")).toBe("PIN");
    expect(abbrClient("Northwind Global Partners")).toBe("NGP");
  });
  it("keep work types readable", () => {
    expect(abbrType("Build")).toBe("Build");
    expect(abbrType("BD")).toBe("BD");
    expect(abbrType("Retainer")).toBe("Ret.");
    expect(abbrType("Talent ARM")).toBe("T ARM");
  });
});

import { readFileSync } from "node:fs";
import { breathAt, PATTERNS, type PatternId } from "./breathe";
import { placeTip } from "./tips";
import { latest } from "./whatsnew";
import { volumeToGain } from "./ambience";

describe("version", () => {
  it("is the same everywhere, so a build can always be told apart", () => {
    const v = JSON.parse(readFileSync("package.json", "utf8")).version;
    expect(JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).version).toBe(v);
    for (const f of ["src-tauri/Cargo.toml", "core/Cargo.toml"]) expect(readFileSync(f, "utf8").match(/^version = "(.+)"/m)![1]).toBe(v);
    const top = latest(readFileSync("docs/changelog.md", "utf8"));
    expect(top.version).toBe(v);
    expect(top.items.length).toBeGreaterThan(0);
  });
});

describe("installer", () => {
  it("keeps the names an upgrade looks things up by", () => {
    // 0.7.0 changed the publisher, so it couldn't find the copy it was replacing. Changing any of
    // these strands everyone's installed copy (publisher, productName) or their settings (identifier).
    const c = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
    expect([c.bundle.publisher, c.productName, c.identifier]).toEqual(["Mohales Deis", "PopFocus", "com.poprouser.popfocus"]);
  });
});

describe("breathing", () => {
  it("settles, fills, empties and ends on a whole breath near a minute", () => {
    expect(breathAt("box", 1).word).toBe("shoulders down");
    expect(breathAt("box", 3 + 4.1)).toMatchObject({ word: "hold", air: 1 });
    expect(breathAt("box", 3 + 12.1)).toMatchObject({ word: "hold", air: 0 });
    for (const id of Object.keys(PATTERNS) as PatternId[]) {
      expect(breathAt(id, 3 + 59).done).toBe(false);
      expect(breathAt(id, 3 + 80).done).toBe(true);
      for (let t = 3; t < 63; t += 0.1) {
        const a = breathAt(id, t).air;
        expect(a >= 0 && a <= 1).toBe(true);
      }
    }
  });
});

describe("tips", () => {
  it("stay inside the window at every corner", () => {
    const win = { w: 270, h: 330 }, b = { w: 230, h: 60 };
    for (const [left, top] of [[0, 0], [250, 0], [0, 310], [250, 310], [120, 160]]) {
      const p = placeTip({ left, top, width: 20, height: 20 }, b, win);
      expect(p.left).toBeGreaterThanOrEqual(0);
      expect(p.left + b.w).toBeLessThanOrEqual(win.w);
      expect(p.top).toBeGreaterThanOrEqual(0);
      expect(p.top + b.h).toBeLessThanOrEqual(win.h);
    }
  });
});

describe("sound", () => {
  it("is never loud", () => expect(volumeToGain(100)).toBeLessThanOrEqual(0.6));
});

import type { Snapshot } from "./api";
import { advance, STEPS } from "./tour";
describe("walkthrough", () => {
  it("moves on only when the person has done the step", () => {
    const q = [0, 1].map((i) => ({ index: i, client_id: "c" + i, type_id: "t" }));
    const at = (open: object | null, size = "full") => ({ quick: q, open, size }) as unknown as Snapshot;
    expect(advance(0, at(null), false)).toBe(0);
    expect(advance(1, at(null), false)).toBe(1);
    expect(advance(1, at({ client_id: "c0", type_id: "t" }), false)).toBe(2);
    expect(advance(2, at({ client_id: "c0", type_id: "t" }), false)).toBe(2);
    expect(advance(3, at({ paused: true }), false)).toBe(4);
    expect(advance(4, at(null, "icon"), true)).toBe(4);
    expect(advance(4, at(null, "full"), true)).toBe(5);
    expect(advance(STEPS.length, at(null), false)).toBe(STEPS.length);
  });
});

import { demoSteps } from "./demo";
import { Mock } from "./mock";
import { TUBS } from "./tubs";
describe("demo", () => {
  const with_ = (p: Partial<Snapshot>) => demoSteps({ ...new Mock().snap(), ...p });
  const none = { look_away_min: null, stretch_min: null, walk_min: null, water_min: null, breathe_min: null, wrap_up_at: null, quiet_start: 0, quiet_end: 0, hold_on_calls: true };
  const cares = (p: Partial<Snapshot>) => with_(p).flatMap((s) => (s.event?.kind === "care" ? [s.event.reminder] : []));

  it("shows the breaks that are on, and only those", () => {
    expect(cares({ care: { ...none, water_min: 60, breathe_min: 120 } })).toEqual(["water", "breathe"]);
    expect(with_({ care: { ...none, breathe_min: 120 } }).some((s) => s.breathe)).toBe(true);
  });
  it("still shows one when every break is off, and says they are off", () => {
    const s = with_({ care: none }).find((x) => x.event?.kind === "care")!;
    expect(s.title).toContain("off");
  });
  it("opens the card and names the sound only when they are chosen", () => {
    const quiet = with_({ popup: false, chime: "none" }), loud = with_({ popup: true, chime: "bell" });
    expect(quiet.some((s) => s.popup)).toBe(false);
    expect(quiet.find((s) => s.event?.kind === "care")!.text).toContain("both are off");
    expect(loud.filter((s) => s.event?.kind === "care").every((s) => s.popup)).toBe(true);
    expect(loud.find((s) => s.popup)!.text).toContain("bell");
  });
  it("leaves out what is switched off", () => {
    const kinds = with_({ suggest: false, pour: false, drift_min: null, on_return: "off" }).map((s) => s.event?.kind ?? (s.pour ? "pour" : ""));
    for (const k of ["suggest", "pour", "nudge", "returned"]) expect(kinds).not.toContain(k);
  });
  it("runs on a copy: the real bucket is not touched", () => {
    const real = new Mock(), before = JSON.stringify([real.open, real.todayMin]);
    const m = new Mock();
    m.practice(real.snap());
    m.stage(1.22, false);
    expect(m.snap().today_live_min / 480).toBeCloseTo(1.22, 1);
    expect(JSON.stringify([real.open, real.todayMin])).toBe(before);
  });
});

describe("the small bucket", () => {
  it("has the same room beside it here and in Rust", () => {
    const n = (file: string, re: RegExp) => Number(readFileSync(file, "utf8").match(re)![1]);
    expect(n("src/main.ts", /const PAD = (\d+);/)).toBe(n("src-tauri/src/lib.rs", /const PAD: f64 = (\d+)\.0;/));
  });
  it("offers what you were on just before, never what you're on", () => {
    const m = new Mock();
    const names = () => m.snap().recent.map((q) => `${q.client}/${q.work_type}`);
    expect(names()).toEqual(["Juno Foods/Build", "North Clinic/Build", "North Clinic/BD"]);
    m.call("quick", { index: 2 });
    expect(names()[0]).toBe("Cove Hotel/Retainer");
    const back = m.snap().recent[0];
    m.call("start", { args: back });
    expect(m.snap().open?.client).toBe("Cove Hotel");
    expect(names()[0]).toBe("North Clinic/Build");
  });
});

describe("tub colors", () => {
  it("are the same list here and in Rust", () => {
    const body = readFileSync("src-tauri/src/store.rs", "utf8").match(/enum TubColor \{([\s\S]*?)\}/)![1];
    expect([...body.matchAll(/^    ([A-Z]\w+),/gm)].map((m) => m[1].toLowerCase())).toEqual(TUBS.map((t) => t.id));
  });
});

describe("the walkthrough", () => {
  it("runs before there are any tickets", () => {
    const m = new Mock();
    m.practice({ ...new Mock().snap(), quick: [] });
    expect(m.call("set_size", { size: "full" }).size).toBe("full");
    m.call("quick", { index: 0 });
    expect(m.snap().open?.client).toBe("Acme");
    expect(m.snap().totals.today_by_client).toHaveLength(1);
  });
});
