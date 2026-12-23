// What a break reminder sounds like: a pop, a handful of popcorn, or a soft
// bell. All three are made here with a few oscillators: no files, no network.

export type Chime = "none" | "pop" | "popcorn" | "bell";
export const CHIMES: { id: Chime; name: string; note: string }[] = [
  { id: "none", name: "None", note: "Quiet. The label still turns gold." },
  { id: "pop", name: "Pop", note: "One soft pop." },
  { id: "popcorn", name: "Popcorn", note: "A small handful, popping." },
  { id: "bell", name: "Bell", note: "One gentle bell that fades." },
];

/** 0 to 100 on the slider. Even 100 stays well under full scale. */
export const chimeGain = (v: number) => 0.9 * (Math.min(100, Math.max(0, v)) / 100) ** 1.6;

/** A kernel: a quick upward chirp with a breath of noise on its front edge. */
function pop(c: BaseAudioContext, out: AudioNode, at: number, hz: number, level: number) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(hz, at);
  o.frequency.exponentialRampToValueAtTime(hz * 2.6, at + 0.05);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + 0.13);

  const len = Math.floor(c.sampleRate * 0.03);
  const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-6 * i) / len);
  const n = c.createBufferSource(), f = c.createBiquadFilter(), ng = c.createGain();
  n.buffer = buf;
  f.type = "bandpass";
  f.frequency.value = hz * 4;
  f.Q.value = 0.8;
  ng.gain.value = level * 0.35;
  n.connect(f).connect(ng).connect(out);
  n.start(at);
}

/** A small bell: a few partials, slow to speak and slow to leave. The high ones fade first. */
function bell(c: BaseAudioContext, out: AudioNode, at: number) {
  const parts: [number, number, number][] = [[1, 0.3, 2.6], [2.0, 0.12, 1.8], [2.76, 0.07, 1.1], [4.1, 0.025, 0.6]];
  for (const [ratio, level, lasts] of parts) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = "sine";
    o.frequency.value = 587.33 * ratio; // D5
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + lasts);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + lasts + 0.05);
  }
}

/** Uneven on purpose: a rush, then stragglers. */
const HANDFUL: [number, number, number][] = [
  [0, 340, 0.3], [0.13, 420, 0.36], [0.2, 300, 0.26], [0.31, 480, 0.34], [0.37, 360, 0.28], [0.52, 440, 0.3], [0.74, 320, 0.24], [1.05, 400, 0.2],
];

export function schedule(c: BaseAudioContext, out: AudioNode, kind: Exclude<Chime, "none">, at: number) {
  if (kind === "pop") pop(c, out, at, 360, 0.42);
  else if (kind === "bell") bell(c, out, at);
  else for (const [t, hz, level] of HANDFUL) pop(c, out, at + t, hz, level);
}

let ctx: AudioContext | null = null;
let rest: ReturnType<typeof setTimeout> | undefined;
export function playChime(kind: Chime, volume: number) {
  if (kind === "none") return;
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    const g = ctx.createGain();
    g.gain.value = chimeGain(volume);
    g.connect(ctx.destination);
    schedule(ctx, g, kind, ctx.currentTime + 0.03);
    clearTimeout(rest);
    rest = setTimeout(() => void ctx?.suspend(), 4000); // let the laptop rest
  } catch { /* no audio device */ }
}
