import { playChime, type Chime } from "../src/chime";
import { askClaude } from "./ask-claude";
import { APPS, LISTS, NEEDS, SOURCES } from "./compare-data";
import { hero, hm } from "./hero";
import { MANUAL } from "./manual";
import { ticket, tub } from "./tub";
import { arcSvg, pileSvg } from "../src/bucket";
import { TUBS, tubOf, type TubColor } from "../src/tubs";

declare const __APP_VERSION__: string;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const arrow = `<svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true"><path d="M0 7h17M11 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="3"/></svg>`;
hero();

// A popped edge where one colour meets the next.
document.querySelectorAll<HTMLElement>("[data-edge]").forEach((s, n) => {
  const c = s.dataset.edge === "now" ? "var(--now, var(--sky))" : s.dataset.edge!;
  let dots = "", x = 0, i = 0;
  while (x < 2600) {
    const r = 20 + ((i * 7 + n * 5) % 5) * 4;
    dots += `<circle cx="${x}" cy="${46 - ((i * 3 + n) % 3) * 4}" r="${r}"/>`;
    x += r * 1.35;
    i++;
  }
  s.insertAdjacentHTML("afterbegin", `<svg class="edge" preserveAspectRatio="xMinYMax slice" viewBox="0 0 2600 46" style="fill:${c}" aria-hidden="true">${dots}</svg>`);
});

// ---------- the real window ----------
const parts = JSON.parse($("parts").textContent!) as { css: string; app: string; popup: string };
const sheet = [...document.styleSheets[document.styleSheets.length - 1].cssRules].filter((r) => r instanceof CSSFontFaceRule).map((r) => r.cssText.match(/url\("(data:[^"]+)"\)/)?.[1] ?? "");
// On a phone the demo's card goes under the tub, so both fit.
const css = `${parts.css} .narrow .coach[aria-label="Demo"] { left: 14px !important; top: 336px !important; }`.replace("@@Regular@@", sheet[0]).replace("@@Bold@@", sheet[1]);
const demo = {
  clients: ["Cove Hotel", "Juno Foods", "North Clinic", "Personal"], types: ["Retainer", "Build", "Recruiting", "Admin", "Learning"], excluded: ["Personal", "Learning"],
  quick: [["Cove Hotel", "Retainer", "attended"], ["Juno Foods", "Build", "attended"], ["North Clinic", "Build", "supervising"], ["Juno Foods", "Recruiting", "attended"]],
  task: "Handbook edits", user: "You", folder: "C:\\Users\\you\\Documents\\Hours", size: innerWidth <= 620 ? "compact" : "full",
};
const frameDoc = (id: string, js: string, set: string) => `<!doctype html><html lang="en"${innerWidth <= 620 ? ' class="narrow"' : ""}><head><meta charset="utf-8"><title>PopFocus</title><style>${css}</style></head><body><main id="${id}"></main><script>${set}</${"script"}><script>${js}</${"script"}></body></html>`;
const appF = $<HTMLIFrameElement>("app-frame"), popF = $<HTMLIFrameElement>("pop-frame");
appF.className = "full";
let state = { size: "full", theme: "light", popup: false, chime: "none" as Chime, volume: 60, demo: false, tub: "blue" as TubColor };
let started = false;
new IntersectionObserver(([e], o) => {
  if (!e.isIntersecting || started) return;
  started = true;
  o.disconnect();
  appF.srcdoc = frameDoc("app", parts.app, `window.__DEMO=${JSON.stringify(demo)}`);
}, { rootMargin: "900px" }).observe($("try"));
const send = (m: object) => appF.contentWindow?.postMessage({ popfocus: "do", ...m }, "*");

function popup(reminder: string) {
  popF.hidden = false;
  popF.srcdoc = frameDoc("popup", parts.popup, `window.__POPUP=${JSON.stringify({ reminder, theme: state.theme, look: "full", tub: state.tub, practice: true })}`);
}
addEventListener("message", (e) => {
  const d = e.data as { popfocus?: string; reminder?: string } & typeof state;
  if (e.source === appF.contentWindow) {
    if (d.popfocus === "state") {
      state = d;
      appF.className = d.size + (d.demo ? " demo" : "");
      wear(d.tub);
    } else if (d.popfocus === "popup") popup(d.reminder ?? "water");
    else if (d.popfocus === "popup-close") hidePopup();
  } else if (e.source === popF.contentWindow && d.popfocus === "popup-closed") {
    hidePopup();
    send({ event: { kind: "care_done" } });
  }
});
function hidePopup() {
  popF.hidden = true;
  popF.srcdoc = "";
}

// Every color here is one the app has, read from the app's own list.
$("tubs").innerHTML = TUBS.map((t) => `<button data-v="${t.id}" aria-pressed="false" aria-label="${t.name}" style="--s1:${t.light}">${tub(56, 0)}<span>${t.name}</span></button>`).join("");
function wear(id: TubColor) {
  $("tubs").querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === id)));
}
wear("blue");
$("tubs").addEventListener("click", (e) => {
  const v = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset.v as TubColor | undefined;
  if (!v) return;
  wear(v);
  send({ settings: { tub_color: v } });
  $("said").innerHTML = `<b>${tubOf(v).name} it is.</b> The same seven are in the app, under Settings, Look. Simple style has no stripes, so no color either.`;
});

const care = (reminder: string) => ({ event: { kind: "care", reminder } });
const MOMENTS: { name: string; say: string; go: () => void }[] = [
  { name: "Shrink it, then switch", say: "<b>Point at the small tub.</b> Your last three tickets come out beside it. One click switches, and the tub stays tiny. Click the tub itself to open it again.", go: () => send({ size: "icon", pause: false, peek: true }) },
  { name: "Answer it while it's small", say: "<b>Yes and No are right on the tub.</b> It asks now and then if you're still on the same thing. Yes keeps it small. No opens it, so you can pick what you're really doing.", go: () => send({ size: "icon", pause: false, event: { kind: "nudge" } }) },
  { name: "Walk away for a while", say: "<b>It paused itself.</b> In the app it notices after 5 quiet minutes and counts back to when you stopped. Now you're back, so the label asks.", go: () => send({ size: "compact", pause: true, event: { kind: "returned", has_block: true } }) },
  { name: "A water reminder", say: "<b>The label turns gold.</b> That's all it does unless you ask for more.", go: () => send({ size: "compact", ...care("water") }) },
  { name: "Miss it? Pop up and ring", say: "<b>For when you're deep in something.</b> A card in the corner and a gentle bell. Both are off until you choose them on the Breaks tab.", go: () => { send({ settings: { popup: true, chime: "bell" }, size: "icon", ...care("stretch") }); playChime("bell", 60); popup("stretch"); } },
  { name: "Breathe for a minute", say: "<b>Press Start on the card.</b> The tub breathes in and out with you.", go: () => { send({ size: "compact" }); popup("breathe"); } },
  { name: "Drift to another client", say: "<b>It noticed the window in front.</b> Say yes and the time counts from when that work began. Off until you turn it on.", go: () => send({ size: "compact", pause: false, event: { kind: "suggest", client_id: "juno-foods", client: "Juno Foods", reason: "Juno Foods is in the window's title", since_ms: Date.now() - 6 * 60_000 } }) },
  { name: "Run out of time", say: "<b>A planned block ended.</b> Click the tub to quiet it. The clock keeps going, and the extra is marked as overtime.", go: () => send({ size: "compact", pause: false, event: { kind: "alarm" } }) },
  { name: "Friday, after three", say: "<b>Pour the week.</b> Every client gets a pile. Below them are the gaps, one tap each.", go: () => send({ size: "full", act: "pour" }) },
  { name: "Press Demo", say: "<b>This is the Demo button.</b> It plays your own settings back, about 5 seconds each. Change something in Breaks or Settings, press Demo again, and see the difference.", go: () => send({ settings: { popup: true, chime: "popcorn" }, size: "full", tab: "breaks", act: "demo" }) },
  { name: "Change every setting", say: "<b>All of it works, and it saves itself.</b> Watch for the green tick. Try Look, then Simple, for a tub with no popcorn at all.", go: () => send({ size: "full", tab: "settings" }) },
];
$("moments").innerHTML = MOMENTS.map((m, i) => `<li><button data-i="${i}" aria-pressed="false">${m.name}${arrow}</button></li>`).join("");
$("moments").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("button");
  if (!b) return;
  $("moments").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  const m = MOMENTS[Number(b.dataset.i)];
  hidePopup();
  send({ reset: true });
  $("said").innerHTML = m.say;
  m.go();
  document.querySelector(".desk")!.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
});
const tick = () => ($("taskbar").textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
tick();
setInterval(tick, 20_000);

// ---------- a day ----------
interface Scene { at: string; h: string; p: string; c: string; fill: number; tub: TubColor; lab: string; ask?: boolean; pour?: boolean }
const lab = (a: string, n: string, s = "") => `<b>${a}</b>${n ? `<div class="num">${n}</div>` : ""}${s ? `<span>${s}</span>` : ""}`;
const SCENES: Scene[] = [
  { at: "9:02 AM", h: "One tap, and it's counting", c: "#9bd7ff", fill: 0.04, tub: "blue", lab: lab("Cove Hotel", "0:02"), p: "Six tickets stand in the rim, one for each client and kind of work. Tap one, or press its number. That's the whole ritual." },
  { at: "10:16 AM", h: "The phone rings, it's someone else", c: "#ffd23f", fill: 0.16, tub: "mint", lab: lab("Juno Foods", "0:01"), p: "Tap their ticket. The last block closes and the new one opens at the same second. No gap to explain, no overlap to untangle." },
  { at: "11:30 AM", h: "Agents build while you watch", c: "#c9adff", fill: 0.3, tub: "lilac", lab: lab("North Clinic", "0:31", "Supervising"), p: "Reviewing what an AI agent does is work, and it doesn't look like typing. Supervising mode waits 20 quiet minutes before it pauses, and logs that time in its own column." },
  { at: "12:44 PM", h: "You leave without telling it", c: "#ffa3c2", fill: 0.42, tub: "rose", lab: lab("North Clinic", "1:12", "Paused"), p: "Lunch happens. After 5 quiet minutes of ordinary work, or 20 of supervising, it pauses and counts back to when you really stopped. Locking the PC does it at once." },
  { at: "2:00 PM", h: "You share your screen", c: "#62d9b1", fill: 0.55, tub: "mint", lab: lab("Cove Hotel", "0:24", "Hidden from the call"), p: "Client A shouldn't see that client B has a ticket. PopFocus doesn't show up in shares, recordings or screenshots. Reminders wait until you're off the microphone." },
  { at: "3:20 PM", h: "Deep in it, and thirsty", c: "#ffd23f", fill: 0.7, tub: "cheddar", ask: true, lab: lab("Water break", "", "Have a sip"), p: "Breaks count your real time at the screen. The label turns gold. If you tend to look straight past it, add a card in the corner, a pop, or a soft bell." },
  { at: "4:45 PM", h: "You switched and forgot to say so", c: "#9bd7ff", fill: 0.86, tub: "blue", ask: true, lab: lab("Juno Foods?", "", "From 4:31 PM"), p: "It saw another client's name in the window's title, so it asks. Say yes and those 14 minutes go where they belong. The title itself is never saved." },
  { at: "7:40 PM", h: "Over the top", c: "#ff9d45", fill: 1.26, tub: "red", lab: lab("Today", "9:50"), p: "Past your daily target, the popcorn spills down the sides. Nobody nags you. You just can't miss it." },
  { at: "Friday", h: "Pour it out", c: "#ff8472", fill: 0, tub: "red", pour: true, lab: "", p: "The tub tips, the week lands in piles, and the holes in it are listed with one tap each. The billing file was already written, one row at a time, all week." },
];
$("scenes").innerHTML = SCENES.map((s, i) => `<article class="scene" data-i="${i}"><time>${s.at}</time><h3>${s.h}</h3><p>${s.p}</p></article>`).join("");
/** Friday: the tub tips and three clients land in piles. The app's own kernels and piles. */
function tipped() {
  const piles: [string, string, number[]][] = [["Cove Hotel", "17:40", [2, 4, 5, 6, 7, 8]], ["Juno Foods", "12:30", [2, 4, 6, 7]], ["North Clinic", "8:15", [2, 4, 6]]];
  const move = !still;
  return `<div class="tipped${move ? " go" : ""}"><div class="over">${tub(168, 0)}<div class="mouth">${pileSvg(5, 5, 9, false)}</div></div>${move ? `<div class="air">${arcSvg()}</div>` : ""}
    <div class="heaps">${piles.map(([n, h, k], i) => `<div><div class="heap">${k.map((n, r) => pileSvg(n, n, i + k.length - r, move)).join("")}</div><b>${h}</b><span>${n}</span></div>`).join("")}</div></div>`;
}
let shown = -1;
function scene(i: number) {
  if (i === shown) return;
  shown = i;
  const s = SCENES[i], big = $("bigtub");
  $("day").style.setProperty("--now", s.c);
  big.style.setProperty("--s1", tubOf(s.tub).light);
  $("now-time").innerHTML = `${s.at}<span>${s.h}</span>`;
  big.innerHTML = s.pour ? tipped() : `${tub(330, s.fill)}${ticket(s.lab, s.ask ? " ask" : "")}`;
  big.dataset.i = String(i);
  scenes.forEach((x, n) => x.classList.toggle("on", n === i));
}
const scenes = [...document.querySelectorAll<HTMLElement>(".scene")];
/**
 * The tub always belongs to the words you can read, going down or up. A moment
 * whose text is all on screen beats one that's cut off; between two like that,
 * the one closest to the tub wins. On a phone the tub is a band at the top, so
 * "closest" means the upper part of the space under it.
 */
function follow() {
  const st = document.querySelector(".standee")!.getBoundingClientRect(), band = innerWidth <= 820;
  const top = band ? Math.max(st.bottom, 65) : 65, line = band ? top + (innerHeight - top) * 0.36 : st.top + st.height / 2;
  const cost = scenes.map((x) => {
    const a = x.querySelector("h3")!.getBoundingClientRect().top, b = x.querySelector("p")!.getBoundingClientRect().bottom;
    const cut = Math.max(0, top - a) + Math.max(0, b - innerHeight);
    return Math.abs((a + b) / 2 - line) + (cut > 0 ? 10_000 + cut : 0);
  });
  const best = cost.indexOf(Math.min(...cost));
  // A few pixels of stickiness, so it can't flicker between two.
  if (shown < 0 || cost[best] < cost[shown] - 8) scene(best);
}
let due = 0;
const soon = () => { due ||= requestAnimationFrame(() => { due = 0; follow(); }); };
addEventListener("scroll", soon, { passive: true });
addEventListener("resize", soon);
follow();

askClaude($, still);

// ---------- compare ----------
const want = new Set(LISTS[0].ids);
$("asks").innerHTML = NEEDS.map((n) => `<li><button data-id="${n.id}">${n.ask}</button></li>`).join("");
$("lists").insertAdjacentHTML("beforeend", LISTS.map((l, i) => `<button data-i="${i}">${l.name}</button>`).join(""));
$("race").innerHTML = APPS.map((a) => `<div data-a="${a.id}" style="--s1:${a.s1}"><div class="score"></div><div class="tubhere"></div><div class="who">${a.name}</div></div>`).join("");
const levels = APPS.map(() => 0);
let anim = 0;
function race(jump = false) {
  document.querySelectorAll<HTMLElement>("#asks button").forEach((b) => b.setAttribute("aria-pressed", String(want.has(b.dataset.id!))));
  const n = want.size, got = APPS.map((_, i) => NEEDS.filter((x) => want.has(x.id)).reduce((t, x) => t + (x.cells[i][0] ?? 0), 0));
  const goal = got.map((g) => (n ? (g / n >= 1 ? 1.25 : (g / n) * 0.97) : 0)), from = [...levels], t0 = performance.now();
  document.querySelectorAll("#race .score").forEach((s, i) => (s.textContent = n ? `${String(got[i]).replace("0.5", got[i] < 1 ? "½" : "0.5").replace(/\.5$/, "½")}/${n}` : "0"));
  document.querySelectorAll<HTMLElement>("#lists button").forEach((b) => {
    const l = LISTS[Number(b.dataset.i)].ids;
    b.setAttribute("aria-pressed", String(l.length === n && l.every((x) => want.has(x))));
  });
  $("race-said").textContent = APPS.map((a, i) => `${a.name} ${got[i]} of ${n}`).join(", ");
  cancelAnimationFrame(anim);
  const w = innerWidth < 1080 ? 92 : 124;
  let last = 0;
  const step = (now: number) => {
    const k = jump || still ? 1 : Math.min(1, (now - t0) / 650);
    if (k === 1 || now - last > 45) {
      last = now;
      document.querySelectorAll("#race .tubhere").forEach((el, i) => {
        levels[i] = from[i] + (goal[i] - from[i]) * (1 - (1 - k) ** 3);
        el.innerHTML = tub(w, levels[i]);
      });
    }
    if (k < 1) anim = requestAnimationFrame(step);
  };
  step(performance.now());
}
$("asks").addEventListener("click", (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset.id;
  if (!id) return;
  want.has(id) ? want.delete(id) : want.add(id);
  race();
});
$("lists").addEventListener("click", (e) => {
  const i = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset.i;
  if (i === undefined) return;
  want.clear();
  LISTS[Number(i)].ids.forEach((x) => want.add(x));
  race();
});
race(true);
const mark = (v: number | null) => {
  const [k, d] = v === null ? ["dk", `<path d="M7 12h10" stroke-dasharray="3 4"/>`] : v === 1 ? ["yes", `<path d="M5.5 12.5l4.5 4.5 8.5-10"/>`] : v ? ["part", `<path d="M7 12h10"/>`] : ["no", `<path d="M7 7l10 10M17 7L7 17"/>`];
  return `<svg class="sym ${k}" width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">${k === "yes" || k === "dk" ? `<circle cx="12" cy="12" r="10.5"/>` : k === "part" ? `<path class="half" d="M12 1.5a10.5 10.5 0 0 0 0 21z"/><circle class="ring" cx="12" cy="12" r="10.5"/>` : `<rect x="1.5" y="1.5" width="21" height="21"/>`}${k === "part" ? "" : d}</svg>`;
};
const word = (v: number | null) => (v === null ? "Didn't find it" : v === 1 ? "Yes" : v ? "Partly" : "No");
$("table").innerHTML = `<caption class="sr">PopFocus next to four other trackers, from their public pages on December 22, 2026</caption><thead><tr role="row"><th scope="col">What matters</th>${APPS.map((a, i) => `<th scope="col" role="columnheader" data-r="${i}"${i ? "" : ' class="us"'}>${a.name}</th>`).join("")}</tr></thead><tbody>${NEEDS.map((n) => `<tr role="row"><th scope="row" role="rowheader">${n.row}</th>${n.cells.map(([v, t], i) => `<td role="cell" data-r="${i}"${i ? "" : ' class="us"'}><span class="mk">${mark(v)}${word(v)}</span>${t}</td>`).join("")}</tr>`).join("")}</tbody>`;
const rival = (i: number) => {
  $("table").dataset.on = String(i);
  document.querySelectorAll<HTMLElement>("#rivals button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.i === String(i))));
};
$("rivals").innerHTML = APPS.map((a, i) => (i ? `<button data-i="${i}">${a.name.replace(" for Windows", "").replace(" Track", "")}</button>` : "")).join("");
$("rivals").addEventListener("click", (e) => {
  const i = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset.i;
  if (i) rival(Number(i));
});
rival(1);
$("legend").innerHTML = ([1, 0.5, 0, null] as const).map((v) => `<span>${mark(v)}${word(v)}</span>`).join("");
$("src").innerHTML = `<p>Read from each company's own pages on December 22, 2026. Prices are per person per month, paid yearly. "Didn't find it" means we looked on their public pages and it wasn't there, not that it can't be done. Apps change, so check before you choose. ${SOURCES.map(([n, l]) => `<b>${n}:</b> ${l.map(([t, u]) => `<a href="${u}">${t}</a>`).join(", ")}.`).join(" ")}</p>`;

// ---------- teams ----------
const PEOPLE = [{ n: "Ana", look: "Full", cls: "", fill: 0.78, h: [610, 340, 0] }, { n: "Ben", look: "Simple", cls: "simple", fill: 0, h: [0, 480, 265] }, { n: "Cleo", look: "Dark", cls: "dark", fill: 0.5, h: [225, 0, 390] }];
const TEAMC = ["Cove Hotel", "Juno Foods", "North Clinic"], SHADE = ["#14314e", "#d9541e", "#9a72e8"];
$("people").innerHTML = PEOPLE.map((p) => `<div class="person ${p.cls}"><div class="mini">${tub(176, p.fill)}${ticket(`<b>${hm(p.h.reduce((a, b) => a + b))}</b><span>this week</span>`)}</div><b>${p.n}</b>${p.look}</div>`).join("") + `<div class="sheet"><h3>Friday's sheet</h3><div class="key">${PEOPLE.map((p, i) => `<span><i style="background:${SHADE[i]}"></i>${p.n}</span>`).join("")}</div>${TEAMC.map((c, i) => `<div class="r"><b>${c}</b><div class="tr">${PEOPLE.map((p, j) => (p.h[i] ? `<i data-w="${p.h[i] / 10}" style="background:${SHADE[j]}" title="${p.n} ${hm(p.h[i])}"></i>` : "")).join("")}</div><b data-t="${PEOPLE.reduce((t, p) => t + p.h[i], 0)}">0:00</b></div>`).join("")}<div class="row" style="margin-top:14px"><button class="b" id="stack" aria-pressed="false">Put the three files together</button></div></div>`;
$("stack").addEventListener("click", (e) => {
  const b = e.currentTarget as HTMLElement, on = b.getAttribute("aria-pressed") !== "true";
  b.setAttribute("aria-pressed", String(on));
  b.textContent = on ? "Take them apart" : "Put the three files together";
  document.querySelectorAll<HTMLElement>(".sheet .tr i").forEach((i) => (i.style.width = on ? `${i.dataset.w}%` : "0"));
  document.querySelectorAll<HTMLElement>(".sheet [data-t]").forEach((x) => (x.textContent = hm(on ? Number(x.dataset.t) : 0)));
});

$("foot-tub").innerHTML = tub(92, 0.9);

// ---------- manual ----------
const chev = `<svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true"><path d="M2 2l9 9 9-9" fill="none" stroke="currentColor" stroke-width="4"/></svg>`;
$("how").innerHTML = MANUAL.map(([t, , b], i) => `<details${i < 2 ? " open" : ""}><summary>${t}${chev}</summary><div class="in">${b.replaceAll("{{v}}", __APP_VERSION__)}</div></details>`).join("") + `<p class="none" hidden>Nothing matches that. Try one word, like "pause" or "file".</p>`;
const items = [...$("how").querySelectorAll("details")], none = $("how").querySelector<HTMLElement>(".none")!;
$("q").addEventListener("input", (e) => {
  const ws = (e.target as HTMLInputElement).value.toLowerCase().split(/\s+/).filter(Boolean);
  // Titles and keywords first; the full text only when those find nothing.
  const near = MANUAL.map(([t, w]) => ws.every((x) => `${t} ${w}`.toLowerCase().includes(x)));
  const far = items.map((d) => ws.every((x) => d.textContent!.toLowerCase().includes(x)));
  const hits = near.some(Boolean) ? near : far;
  items.forEach((d, i) => { d.hidden = !hits[i]; d.open = ws.length ? hits.filter(Boolean).length <= 3 : i < 2; });
  none.hidden = hits.some(Boolean);
});
$("how").addEventListener("click", (e) => {
  const c = (e.target as HTMLElement).closest<HTMLElement>("[data-chime]")?.dataset.chime as Chime | undefined;
  if (c) playChime(c, 60);
});
