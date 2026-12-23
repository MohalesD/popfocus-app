// The first screen: a day of popcorn. One kernel is two minutes. A ticket sets
// the flavor; Pour sorts the heap into one pile per client.
import { ticket, tub } from "./tub";

export interface Flavor { name: string; type: string; tint: string; edge: string; counted: boolean }
export const FLAVORS: Flavor[] = [
  { name: "Cove Hotel", type: "Retainer", tint: "#ff9d45", edge: "#8a3f00", counted: true },
  { name: "Juno Foods", type: "Build", tint: "#62d9b1", edge: "#0b5f49", counted: true },
  { name: "North Clinic", type: "Supervising agents", tint: "#c9adff", edge: "#4a2b8c", counted: true },
  { name: "Lunch", type: "Not counted", tint: "#ffa3c2", edge: "#8f2650", counted: false },
];
/** The day it plays until someone presses a ticket: [flavor, minutes]. */
const SCRIPT: [number, number][] = [[0, 74], [1, 48], [0, 26], [2, 62], [3, 40], [1, 84], [2, 56], [0, 90]];
const PER = 2, TOTAL = 240, START = 9 * 60;

interface K { f: number; v: number; rot: number; x0: number; y0: number; x: number; y: number; x1: number; y1: number; t0: number; dur: number; up: number; done: boolean }

export const hm = (m: number) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, "0")}`;
const clockAt = (m: number) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, "0")} ${m < 720 ? "AM" : "PM"}`;

export function hero() {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const box = $("top"), canvas = $<HTMLCanvasElement>("corn"), g = canvas.getContext("2d")!;
  const tickets = $("tickets"), piles = $("piles"), pourBtn = $("pour");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  tickets.innerHTML = FLAVORS.map((f, i) => `<button class="ticket" data-i="${i}" style="--c:${f.tint}" aria-pressed="false"><span class="k">${i + 1}</span><span class="n">${f.name}<small>${f.type}</small></span><span class="t">0:00</span></button>`).join("");
  const stand = $("herotub");
  stand.querySelector(".lab")!.outerHTML = ticket("");
  let level = -1;
  const btns = [...tickets.querySelectorAll<HTMLElement>(".ticket")];

  let W = 0, H = 0, pile = 0, cell = 20, dpr = 1;
  let ks: K[] = [], heap: number[] = [], cur = 0, hands = false, poured = false, raf = 0, seen = true, nextAt = 0;
  let sprites: HTMLCanvasElement[][] = [];

  function sprite(f: Flavor, v: number) {
    const s = Math.ceil(cell * 1.5 * dpr), c = document.createElement("canvas");
    c.width = c.height = s;
    const x = c.getContext("2d")!, r = s * 0.24, m = s / 2;
    // A popped kernel: one big puff, smaller ones crowding one side of it, and a bit of hull showing.
    const q = (n: number) => ((v * 37 + n * 53) % 17) / 17;
    x.lineWidth = Math.max(1.5, s * 0.045);
    x.strokeStyle = f.edge;
    const puffs: number[][] = [];
    const n = 3 + (v % 3);
    for (let i = 0; i < n; i++) {
      const a = v * 1.7 + (i / n) * 4.6 + q(i) * 0.7, d = r * (0.85 + q(i + 3) * 0.35);
      puffs.push([m + Math.cos(a) * d, m + Math.sin(a) * d, r * (0.55 + q(i + 7) * 0.4)]);
    }
    puffs.push([m - Math.cos(v * 1.7 + 2.3) * r * 0.2, m - Math.sin(v * 1.7 + 2.3) * r * 0.2, r * 1.12]);
    for (const [a, b, p] of puffs) { x.beginPath(); x.arc(a, b, p, 0, 6.3); x.stroke(); }
    for (const [a, b, p] of puffs) {
      x.fillStyle = f.tint;
      x.beginPath(); x.arc(a, b, p, 0, 6.3); x.fill();
    }
    x.fillStyle = "#fff";
    x.globalAlpha = 0.6;
    for (const [a, b, p] of puffs) { x.beginPath(); x.arc(a - p * 0.16, b - p * 0.2, p * 0.62, 0, 6.3); x.fill(); }
    x.globalAlpha = 1;
    // Creases between puffs, then the hull.
    x.lineCap = "round";
    x.lineWidth = Math.max(1, s * 0.028);
    const [cx, cy, cr] = puffs[puffs.length - 1];
    for (let i = 0; i < 2; i++) { const a = v + i * 2.4; x.beginPath(); x.arc(cx, cy, cr * (0.72 - i * 0.2), a, a + 1.1); x.stroke(); }
    x.fillStyle = f.edge;
    x.beginPath(); x.ellipse(cx + cr * 0.35, cy + cr * 0.4, r * 0.3, r * 0.17, v, 0, 6.3); x.fill();
    return c;
  }

  const cols = () => Math.max(6, Math.floor(W / cell));
  /** Where the next kernel comes to rest: the lowest of a few nearby columns, so it heaps without a grid look. */
  function slot(): [number, number] {
    const n = cols(), mid = n / 2;
    let best = 0, low = Infinity;
    for (let i = 0; i < 5; i++) {
      const c = Math.floor(Math.random() * n), h = heap[c] + Math.abs(c - mid) / n * 1.4;
      if (h < low) { low = h; best = c; }
    }
    const row = heap[best]++;
    return [(best + 0.5 + (row % 2 ? 0.3 : -0.2)) * (W / n), H - (row + 0.42) * cell * 0.86];
  }
  function add(now: number, at?: DOMRect) {
    const [x1, y1] = slot(), b = box.getBoundingClientRect();
    const from = (at ?? btns[cur].getBoundingClientRect());
    const x0 = from.left - b.left + 30 + Math.random() * Math.max(20, from.width - 60), y0 = from.top - b.top + 10;
    ks.push({ f: cur, v: Math.floor(Math.random() * 6), rot: Math.random() * 6.3, x0, y0, x: x0, y: y0, x1, y1, t0: now, dur: 900 + Math.random() * 350, up: 70 + Math.random() * 110, done: false });
  }
  function settle(k: K) { k.x = k.x1; k.y = k.y1; k.done = true; }

  const scripted = (i: number) => { let m = i * PER; for (const [f, len] of SCRIPT) { if (m < len) return f; m -= len; } return 0; };
  const minutes = () => FLAVORS.map((_, f) => ks.filter((k) => k.f === f).length * PER);

  function paint() {
    const m = minutes(), left = ks.length >= TOTAL;
    btns.forEach((b, i) => {
      b.setAttribute("aria-pressed", String(!left && i === cur));
      b.querySelector(".t")!.textContent = hm(m[i]);
    });
    $("now-on").textContent = poured ? "Poured" : left ? "Day's done" : FLAVORS[cur].name;
    $("now-at").textContent = clockAt(START + ks.length * PER);
    box.style.setProperty("--flav", FLAVORS[cur].tint);
    // The tub counts what's counted, so lunch pops outside it.
    const fill = m.reduce((a, x, i) => a + (FLAVORS[i].counted ? x : 0), 0) / 420, near = Math.round(fill * 40) / 40;
    if (near !== level) { level = near; stand.querySelector(".in")!.innerHTML = tub(176, near); }
    stand.querySelector(".ins")!.innerHTML = `<b>${hm(m[cur])}</b><span>${FLAVORS[cur].name}</span>`;
    stand.classList.toggle("gone", poured);
    pourBtn.textContent = poured ? "Pop again" : "Pour the day";
  }

  function size() {
    const b = box.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    W = b.width; H = b.height;
    pile = piles.getBoundingClientRect().height;
    canvas.width = W * dpr; canvas.height = H * dpr;
    cell = Math.max(13, Math.min(40, Math.sqrt((W * pile * 0.46) / TOTAL)));
    sprites = FLAVORS.map((f) => Array.from({ length: 6 }, (_, v) => sprite(f, v)));
    heap = Array(cols()).fill(0);
    for (const k of ks) { [k.x1, k.y1] = slot(); settle(k); }
    if (poured) sort(0);
    draw();
  }

  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const s = cell * 1.5;
    for (const k of ks) {
      g.save();
      g.translate(k.x, k.y);
      g.rotate(k.rot);
      g.drawImage(sprites[k.f][k.v], -s / 2, -s / 2, s, s);
      g.restore();
    }
  }

  function sort(now: number) {
    const m = minutes(), used = FLAVORS.map((_, i) => i).filter((i) => m[i] > 0);
    const slotW = W / used.length, across = Math.max(3, Math.min(Math.floor((slotW * 0.88) / cell), Math.ceil(Math.max(...m) / PER / ((pile * (W < 620 ? 0.44 : 0.56)) / (cell * 0.86)))));
    piles.innerHTML = "";
    used.forEach((f, i) => {
      const mine = ks.filter((k) => k.f === f), cx = slotW * (i + 0.5);
      mine.forEach((k, j) => {
        const row = Math.floor(j / across), col = j % across;
        k.x0 = k.x; k.y0 = k.y;
        k.x1 = cx + (col - (across - 1) / 2 + (row % 2 ? 0.22 : -0.22)) * cell;
        k.y1 = H - (row + 0.45) * cell * 0.86;
        k.t0 = now + i * 160 + j * 5; k.dur = 850; k.up = 120 + Math.random() * 60; k.done = false;
        if (still || !now) settle(k);
      });
      const el = document.createElement("div");
      el.style.left = `${cx}px`;
      el.style.bottom = `${Math.min(pile - 30, Math.ceil(mine.length / across) * cell * 0.86 + cell * 0.6)}px`;
      el.innerHTML = `${W < 620 ? FLAVORS[f].name.split(" ")[0] : FLAVORS[f].name}<br>${hm(m[f])}`;
      piles.append(el);
    });
    setTimeout(() => poured && piles.classList.add("on"), still || !now ? 0 : 1500);
    $("pour-said").textContent = "Poured: " + used.map((f) => `${FLAVORS[f].name} ${hm(m[f])}`).join(", ");
  }

  function step(now: number) {
    raf = 0;
    let busy = false;
    if (!poured && ks.length < TOTAL) {
      busy = true;
      if (now >= nextAt) {
        nextAt = now + 95;
        if (!hands) cur = scripted(ks.length);
        add(now);
        paint();
      }
    }
    for (const k of ks) {
      if (k.done) continue;
      const t = (now - k.t0) / k.dur;
      if (t < 0) { busy = true; continue; }
      if (t >= 1) { settle(k); continue; }
      busy = true;
      k.x = k.x0 + (k.x1 - k.x0) * t;
      k.y = k.y0 + (k.y1 - k.y0) * t * t - Math.sin(Math.PI * Math.min(1, t * 1.25)) * k.up * (1 - t * 0.6);
      k.rot += 0.09;
    }
    draw();
    if (busy && seen) go();
  }
  const go = () => { if (!raf) raf = requestAnimationFrame(step); };

  function fill(n: number) {
    while (ks.length < n) { if (!hands) cur = scripted(ks.length); add(0); settle(ks[ks.length - 1]); }
  }
  function press(i: number) {
    hands = true;
    cur = i;
    if (poured || ks.length >= TOTAL) again();
    if (still) fill(Math.min(TOTAL, ks.length + 15));
    paint();
    if (still) draw(); else go();
  }
  function again() {
    ks = []; poured = false;
    heap = Array(cols()).fill(0);
    piles.classList.remove("on");
  }
  tickets.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(".ticket");
    if (b) press(Number(b.dataset.i));
  });
  pourBtn.addEventListener("click", () => {
    if (poured) {
      hands = false;
      again();
      if (still) fill(TOTAL);
    } else {
      if (!hands || ks.length < 90) fill(TOTAL); // finish the day first
      poured = true;
      sort(performance.now());
    }
    paint();
    if (still) draw(); else go();
  });

  size();
  fill(still ? TOTAL : 136);
  paint();
  draw();
  let was = `${W}x${H}`;
  new ResizeObserver(() => { const b = box.getBoundingClientRect(); if (`${b.width}x${b.height}` !== was) { was = `${b.width}x${b.height}`; size(); } }).observe(box);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && !still) go(); }).observe(box);
}
