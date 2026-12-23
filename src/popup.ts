// The card in the corner. Opened by Rust when a break reminder is due and the
// person asked for pop-ups. It can run the guided minute itself, so saying yes
// never has to open the bucket.

import { call, inTauri, type Look, type Theme } from "./api";
import { bucketSvg, kernelsSvg } from "./bucket";
import { breathAt } from "./breathe";
import { CARE, type Reminder } from "./care";
import { paint, type TubColor } from "./tubs";

interface About { reminder: Reminder; theme: Theme; look: Look; tub: TubColor; practice: boolean }
const q = new URLSearchParams(location.search);
const about: About = (window as unknown as { __POPUP?: About }).__POPUP ?? {
  reminder: (q.get("r") as Reminder) ?? "water",
  theme: (q.get("theme") as Theme) ?? "light",
  look: (q.get("look") as Look) ?? "full",
  tub: (q.get("tub") as TubColor) ?? "blue",
  practice: true,
};

const STAYS_MS = 90_000, LOOK_S = 20;
const root = document.getElementById("popup")!;
const def = CARE.find((c) => c.id === about.reminder)!;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches || about.look === "simple";
document.documentElement.dataset.theme = about.theme;
document.documentElement.dataset.look = about.look;
paint(about.tub, about.theme);
document.body.classList.add("popup");

const W = 78, H = 84;
let frame = 0;
let answered = false;
let session: { kind: "breathe" | "look"; from: number } | null = null;
const opened = Date.now();

root.innerHTML = `<div class="card${still ? "" : " arrive"}">
    <div class="tub" data-tub>${bucketSvg(W, H, "pop", false, about.look === "simple" ? 0 : 0.8)}</div>
    ${still ? "" : `<div class="burst" data-burst></div>`}
    <div class="ask"><b data-ask>${def.ask}</b><span data-sub>${about.practice && inTauri ? "This is what one looks like" : def.sub || "One guided minute"}</span>
      <div class="acts" data-acts><button class="yes" data-do="go">${def.go}</button><button class="no" data-do="later">Later</button></div></div>
  </div>`;
const el = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;

function close() {
  if (inTauri) void call("close_popup").catch(() => {});
  else parent.postMessage({ popfocus: "popup-closed" }, "*");
}
/** Tell the bucket once, so its label clears too. */
function answer(later: boolean) {
  if (answered) return;
  answered = true;
  if (inTauri) void call("popup_done", { reminder: about.reminder, later, practice: about.practice }).catch(() => {});
}

root.addEventListener("click", (e) => {
  const what = (e.target as HTMLElement).closest<HTMLElement>("[data-do]")?.dataset.do;
  if (what === "later") return answer(true), close();
  if (what === "end") return close();
  if (what !== "go") return;
  answer(false);
  if (about.reminder !== "breathe" && about.reminder !== "look_away") return close();
  session = { kind: about.reminder === "breathe" ? "breathe" : "look", from: performance.now() };
  el("[data-acts]").innerHTML = `<button class="no" data-do="end">End</button>`;
});

setInterval(() => {
  if (session) {
    const t = (performance.now() - session.from) / 1000;
    const b = session.kind === "breathe" ? breathAt("sigh", t) : { word: t < LOOK_S ? "Look far away" : "Nicely done", left: Math.max(0, Math.ceil(LOOK_S - t)), air: 0, done: t >= LOOK_S };
    el("[data-ask]").textContent = b.word[0].toUpperCase() + b.word.slice(1);
    el("[data-sub]").textContent = b.done ? "" : String(b.left);
    if (!still) el("[data-tub]").style.transform = `scale(${1 + 0.16 * b.air})`;
    if (b.done) {
      session = null;
      setTimeout(close, 1800);
    }
    return;
  }
  // A few kernels as it arrives, then it holds still.
  const burst = root.querySelector<HTMLElement>("[data-burst]");
  if (burst) {
    frame++;
    if (frame % 3 === 0) burst.innerHTML = frame < 30 ? kernelsSvg(frame / 3, W) : "";
  }
  if (!answered && Date.now() - opened > STAYS_MS) {
    answered = true; // no answer is fine, and changes nothing
    close();
  }
}, 80);

if (inTauri) void call("popup_ready").catch(() => {});
