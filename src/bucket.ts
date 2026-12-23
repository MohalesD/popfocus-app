// Drawing for the bucket window: the bucket body, the ticket label that holds
// the clock, and the quick-switch tickets standing in the rim. Original art.
// Colors come from CSS variables, so light and dark need no redraw logic.

export const BUCKET = { w: 176, h: 200 };

/** Tapered body under a square rim; stripes converge toward the flat base. */
export function bucketSvg(w: number, h: number, id: string, alarm = false, fill = 0, popFrom = Infinity): string {
  const rimH = Math.max(10, h * 0.1);
  const topL = w * 0.03, topR = w * 0.97, botL = w * 0.17, botR = w * 0.83;
  const body = `M${topL},${rimH} L${topR},${rimH} L${botR},${h - 2} L${botL},${h - 2} Z`;
  const n = 9;
  let bands = "";
  for (let i = 0; i < n; i += 2) {
    const a = topL + ((topR - topL) * i) / n, b = topL + ((topR - topL) * (i + 1)) / n;
    const c = botL + ((botR - botL) * i) / n, d = botL + ((botR - botL) * (i + 1)) / n;
    bands += `<polygon points="${a},${rimH} ${b},${rimH} ${d},${h} ${c},${h}"/>`;
  }
  return `<svg class="bucket-svg${alarm ? " alarm" : ""}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <defs><clipPath id="clip-${id}"><path d="${body}"/></clipPath></defs>
    <path d="${body}" class="b-s2"/><g clip-path="url(#clip-${id})" class="b-s1">${bands}</g>
    <g clip-path="url(#clip-${id})">${popcornFill(w, h, rimH, fill, popFrom)}</g>
    <path d="${body}" class="b-out" fill="none" stroke-width="3" stroke-linejoin="miter"/>
    <rect x="1.5" y="1.5" width="${w - 3}" height="${rimH}" class="b-rim" stroke-width="3"/>
  </svg>`;
}

/** The label: a ticket stub with punched notches, drawn inside its own box. */
export function stubSvg(w: number, h: number): string {
  const r = Math.min(7, h / 7);
  const d = `M0,0 H${w} V${h / 2 - r} A${r},${r} 0 0 0 ${w},${h / 2 + r} V${h} H0 V${h / 2 + r} A${r},${r} 0 0 0 0,${h / 2 - r} Z`;
  return `<svg class="stub-svg" width="${w}" height="${h}" viewBox="-1 -1 ${w + 2} ${h + 2}" aria-hidden="true"><path d="${d}" stroke-width="2"/></svg>`;
}

/**
 * Short ticket labels that stay unambiguous next to the work type underneath:
 * up to 6 letters in full (MARLOW), the first word of a longer name when it
 * fits (Green Heron -> GREEN), initials otherwise, else the first 3 letters
 * (Pinewood -> PIN).
 */
export function abbrClient(name: string): string {
  const n = name.trim();
  if (n.length <= 6) return n.toUpperCase();
  const words = n.split(/\s+/);
  if (words.length > 1) return (words[0].length <= 6 ? words[0] : words.map((x) => x[0]).join("")).toUpperCase();
  return n.slice(0, 3).toUpperCase();
}
/** Build, Admin, BD stay whole; Talent ARM -> T ARM; Retainer -> Ret. */
export function abbrType(name: string): string {
  const n = name.trim();
  if (n.length <= 6) return n;
  const words = n.split(/\s+/);
  if (words.length > 1) return words.map((x) => (/^[A-Z]{2,}$/.test(x) ? x : x[0].toUpperCase())).join(" ");
  return n.slice(0, 3) + ".";
}

// Kernels pop up out of the rim when the alarm fires: three frames, 16-cell row.
// prettier-ignore
const POP_FRAMES = [
  ["......K.....K...", "..K.......K.....", "........K.....K."],
  ["...K.....K......", ".......K......K.", ".K..K......K...."],
  [".K......K...K...", ".....K.......K..", "...K.....K......"],
];
export function kernelsSvg(frame: number, w: number): string {
  const cell = w / 16;
  const rows = POP_FRAMES[frame % POP_FRAMES.length];
  let rects = "";
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === "K") rects += `<rect x="${x * cell}" y="${y * cell * 1.4}" width="${cell}" height="${cell}"/>`;
  }));
  return `<svg class="kernels" width="${w}" height="${cell * 4.2}" aria-hidden="true">${rects}</svg>`;
}

// ---------- popcorn ----------
// The tub fills from the bottom as today's counted hours add up. Kernels are
// laid out once in a fixed, seeded pattern (bottom row first), so the same
// level always looks the same and a rising level only adds kernels on top.

function rand(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

interface Kernel { x: number; y: number; r: number; a: number }

const layoutCache = new Map<string, Kernel[]>();
/** Kernel centers inside the body, sorted bottom row first. */
export function kernelLayout(w: number, h: number, rimH: number): Kernel[] {
  const key = `${w}x${h}`;
  const hit = layoutCache.get(key);
  if (hit) return hit;
  const k = w / 176;
  const rnd = rand(7);
  const out: Kernel[] = [];
  const stepY = 9 * k, stepX = 11 * k;
  for (let y = h - 4 * k, row = 0; y > rimH - 2; y -= stepY, row++) {
    for (let x = (row % 2 ? stepX / 2 : 0) + 2 * k; x < w; x += stepX) {
      out.push({ x: x + (rnd() - 0.5) * 5 * k, y: y + (rnd() - 0.5) * 4 * k, r: (4.2 + rnd() * 1.4) * k, a: rnd() * 6.28 });
    }
  }
  layoutCache.set(key, out);
  return out;
}

/** How many kernels show at a fill level of 0..1. */
export function kernelCount(w: number, h: number, fill: number): number {
  const rimH = Math.max(10, h * 0.1);
  const level = h - (h - rimH) * Math.max(0, Math.min(1, fill));
  return kernelLayout(w, h, rimH).filter((c) => c.y >= level).length;
}

function kernelAt(x: number, y: number, r: number, a: number, cls: string) {
  return kernel({ x, y, r, a }, cls);
}

function kernel(c: Kernel, cls: string) {
  // A puffed kernel: three cream lobes and a butter spot.
  const dx = Math.cos(c.a) * c.r * 0.7, dy = Math.sin(c.a) * c.r * 0.5;
  return `<g class="kernel${cls}" style="transform-origin:${c.x.toFixed(1)}px ${c.y.toFixed(1)}px">
    <circle cx="${(c.x - dx).toFixed(1)}" cy="${(c.y - dy).toFixed(1)}" r="${(c.r * 0.85).toFixed(1)}"/>
    <circle cx="${(c.x + dx).toFixed(1)}" cy="${(c.y + dy).toFixed(1)}" r="${(c.r * 0.8).toFixed(1)}"/>
    <circle cx="${c.x.toFixed(1)}" cy="${(c.y - c.r * 0.4).toFixed(1)}" r="${c.r.toFixed(1)}"/>
    <circle class="butter" cx="${(c.x + dx * 0.4).toFixed(1)}" cy="${(c.y + c.r * 0.3).toFixed(1)}" r="${(c.r * 0.38).toFixed(1)}"/></g>`;
}

function popcornFill(w: number, h: number, rimH: number, fill: number, popFrom: number): string {
  if (fill <= 0) return "";
  const level = h - (h - rimH) * Math.min(1, fill);
  const shown = kernelLayout(w, h, rimH).filter((c) => c.y >= level);
  if (!shown.length) return "";
  const base = `<rect class="corn-bed" x="0" y="${(level + 6).toFixed(1)}" width="${w}" height="${h}"/>`;
  return `<g class="corn">${base}${shown.map((c, i) => kernel(c, i >= popFrom ? " pop" : "")).join("")}</g>`;
}

// Everything below may poke past its own picture box (a kernel on the rim sits
// half above it), so these pictures never clip: a sliced kernel looks broken.

/** Past the daily target, popcorn heaps over the rim (up to 50% over). */
export function moundSvg(w: number, fill: number): string {
  const over = Math.max(0, Math.min(0.5, fill - 1)) / 0.5;
  if (over <= 0) return "";
  const k = w / 176, rnd = rand(11), hMax = 30 * k, peak = over * hMax;
  let kernels = "";
  for (let i = 0; i < 70 * over + 6; i++) {
    const x = w * (0.08 + rnd() * 0.84);
    const dome = Math.sqrt(Math.max(0, 1 - Math.pow((x / w - 0.5) / 0.46, 2)));
    const y = hMax + 4 - rnd() * peak * dome;
    kernels += kernel({ x, y, r: (4.2 + rnd() * 1.4) * k, a: rnd() * 6.28 }, "");
  }
  return `<svg class="mound" style="overflow:visible" width="${w}" height="${hMax + 10}" aria-hidden="true"><g class="corn">${kernels}</g></svg>`;
}

/**
 * Past the daily target, popcorn also spills over the rim corners and runs
 * down the outside walls, reaching the base at 150% of target. Returns an SVG
 * `pad` pixels wider than the bucket on each side, to sit at (left - pad, top).
 * Kernels come in a fixed order, so a growing spill only adds kernels;
 * `popFrom` marks the new ones so they pop in.
 */
export function spillSvg(w: number, h: number, fill: number, pad: number, popFrom = Infinity): { svg: string; count: number } {
  const over = Math.max(0, Math.min(0.5, fill - 1)) / 0.5;
  if (over <= 0) return { svg: "", count: 0 };
  const k = w / 176;
  const rimH = Math.max(10, h * 0.1);
  const all = spillLayout(w, h, rimH, k);
  const shown = all.filter((c) => c.t <= over);
  const kernels = shown.map((c, i) => kernelAt(c.x + pad, c.y, c.r, c.a, i >= popFrom ? " pop" : "")).join("");
  return {
    svg: `<svg class="spill" style="overflow:visible" width="${w + 2 * pad}" height="${h + 6}" aria-hidden="true"><g class="corn">${kernels}</g></svg>`,
    count: shown.length,
  };
}

interface Spilled { x: number; y: number; r: number; a: number; t: number }
const spillCache = new Map<string, Spilled[]>();
function spillLayout(w: number, h: number, rimH: number, k: number): Spilled[] {
  const key = `${w}x${h}`;
  const hit = spillCache.get(key);
  if (hit) return hit;
  const rnd = rand(23);
  const out: Spilled[] = [];
  const topL = w * 0.03, botL = w * 0.17;
  for (const side of [-1, 1]) {
    const sgn = (dx: number) => (side < 0 ? -dx : dx);
    const edge = side < 0 ? 0 : w;
    // 1. It bulges over the rim corner first: a clump that sticks out and up.
    for (let i = 0; i < 9; i++) {
      const x = edge + sgn(-6 * k + rnd() * 16 * k);
      out.push({ x, y: rimH * 0.5 + (rnd() - 0.6) * 14 * k, r: (4.2 + rnd() * 1.4) * k, a: rnd() * 6.28, t: 0.02 + i * 0.015 });
    }
    // 2. Then it runs down the outside of the wall, loose and wobbly, two kernels wide near the top.
    const n = 20;
    for (let i = 0; i < n; i++) {
      const t = (i + 1) / n;
      const yWall = rimH + (h - 8 - rimH) * t;
      const xWall = side < 0 ? topL + (botL - topL) * t : w - (topL + (botL - topL) * t);
      const drift = (3 + rnd() * 9 + Math.sin(t * 7 + side) * 4) * k;
      out.push({ x: xWall + sgn(drift), y: yWall + (rnd() - 0.5) * 8 * k, r: (3.8 + rnd() * 1.5) * k, a: rnd() * 6.28, t: 0.16 + t * 0.7 });
      if (t < 0.45) out.push({ x: xWall + sgn(drift + 7 * k), y: yWall + (rnd() - 0.5) * 8 * k, r: (3.6 + rnd() * 1.2) * k, a: rnd() * 6.28, t: 0.18 + t * 0.7 });
    }
    // 3. A pile at the base, two layers, spreading outward.
    for (let i = 0; i < 12; i++) {
      const layer = i < 8 ? 0 : 1;
      const spread = layer ? 4 + rnd() * 14 : 2 + rnd() * 30;
      const x = (side < 0 ? botL : w - botL) + sgn(spread * k);
      out.push({ x, y: h - (3 + layer * 7 + rnd() * 3) * k, r: (4.2 + rnd() * 1.2) * k, a: rnd() * 6.28, t: 0.86 + rnd() * 0.14 });
    }
  }
  out.sort((a, b) => a.t - b.t);
  spillCache.set(key, out);
  return out;
}

/** A loose pile of `n` kernels, `per` to a row, for the weekly pour. */
export function pileSvg(n: number, per: number, seed: number, drop: boolean): string {
  const rnd = rand(seed);
  const step = 13, rows = Math.max(1, Math.ceil(n / per));
  let out = "";
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / per), x = 8 + (i % per) * step + (r % 2 ? 5 : 0) + (rnd() - 0.5) * 3, y = 9 + r * 11 + (rnd() - 0.5) * 3;
    out += `<g${drop ? ` class="drop" style="animation-delay:${(500 + i * 28 + seed * 90).toFixed(0)}ms"` : ""}>${kernelAt(x, y, 5, rnd() * 6.28, "")}</g>`;
  }
  return `<svg style="overflow:visible" width="${per * step + 14}" height="${rows * 11 + 10}" aria-hidden="true"><g class="corn">${out}</g></svg>`;
}
/** Kernels in the air between the tipped tub and the panel. */
export function arcSvg(): string {
  const rnd = rand(5);
  let out = "";
  for (let i = 0; i < 22; i++) out += `<g class="fly" style="animation-delay:${250 + i * 45}ms;--dx:${(95 + rnd() * 70).toFixed(0)}px;--up:${(-30 - rnd() * 40).toFixed(0)}px">${kernelAt(12, 92, 4.6, rnd() * 6.28, "")}</g>`;
  return `<svg style="overflow:visible" width="240" height="200" aria-hidden="true"><g class="corn">${out}</g></svg>`;
}
