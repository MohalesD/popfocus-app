// Sound under the work, made here (no files, no network). From Recruiter OS
// Ambience (R-87): brown, pink, rain, and a pad whose chord follows the hour.
// It only ever starts from a click, and never comes back playing.

export type Sound = "brown" | "pink" | "rain" | "pad";
export const SOUNDS: { id: Sound; name: string; note: string }[] = [
  { id: "brown", name: "Brown noise", note: "Deep and even, like a far-off waterfall." },
  { id: "pink", name: "Pink noise", note: "Softer than white noise. Masks chatter." },
  { id: "rain", name: "Rain", note: "Steady rain with the odd drop close by." },
  { id: "pad", name: "Soft pad", note: "A slow chord that changes with the time of day." },
];

/** Hz for the hour: warm at dawn, open by day, unresolved at dusk, low at night. */
export function chordForHour(h: number): number[] {
  if (h >= 5 && h < 9) return [196, 246.94, 293.66, 392];
  if (h >= 9 && h < 17) return [220, 277.18, 329.63, 440];
  if (h >= 17 && h < 20) return [196, 261.63, 293.66, 392];
  return [146.83, 174.61, 220, 293.66];
}
/** A gentle curve: the low end is usable and 100 is never loud. */
export const volumeToGain = (v: number) => 0.6 * (Math.min(100, Math.max(0, v)) / 100) ** 2;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let voice: { gain: GainNode; stop: () => void } | null = null;
let current: Sound | null = null;
export const playing = () => current;

function noise(c: AudioContext, kind: Exclude<Sound, "pad">) {
  const len = c.sampleRate * 12, fade = Math.floor(c.sampleRate / 4), total = len + fade;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = new Float32Array(total);
    let last = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < total; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === "brown") {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
    if (kind === "rain") {
      for (let k = 0; k < 50; k++) {
        const at = Math.floor(Math.random() * (total - 2000)), amp = 0.15 + Math.random() * 0.35;
        for (let j = 0; j < 1200; j++) d[at + j] += (Math.random() * 2 - 1) * amp * Math.exp(-j / 160);
      }
    }
    const out = buf.getChannelData(ch);
    // Fold the tail into the start so the loop has no seam.
    for (let i = 0; i < len; i++) {
      const t = i / fade;
      out[i] = i < fade ? d[i] * Math.sin((t * Math.PI) / 2) + d[len + i] * Math.cos((t * Math.PI) / 2) : d[i];
    }
  }
  return buf;
}

function start(c: AudioContext, out: AudioNode, s: Sound): () => void {
  if (s === "pad") {
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 900;
    f.connect(out);
    const oscs = chordForHour(new Date().getHours()).flatMap((hz, i) => [-4, 4].map((cents) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = i === 0 ? "triangle" : "sine";
      o.frequency.value = hz;
      o.detune.value = cents;
      g.gain.value = 0.09;
      o.connect(g).connect(f);
      o.start();
      return o;
    }));
    return () => oscs.forEach((o) => o.stop());
  }
  const src = c.createBufferSource();
  src.buffer = noise(c, s);
  src.loop = true;
  if (s === "rain") {
    const hp = c.createBiquadFilter(), lp = c.createBiquadFilter();
    hp.type = "highpass"; hp.frequency.value = 400;
    lp.type = "lowpass"; lp.frequency.value = 7000;
    src.connect(hp).connect(lp).connect(out);
  } else src.connect(out);
  src.start();
  return () => src.stop();
}

export function setVolume(v: number) {
  if (ctx && master) master.gain.setTargetAtTime(volumeToGain(v), ctx.currentTime, 0.1);
}

export function stopSound() {
  const v = voice, c = ctx;
  voice = null;
  current = null;
  if (!v || !c) return;
  v.gain.gain.setTargetAtTime(0, c.currentTime, 0.2);
  setTimeout(() => {
    v.stop();
    v.gain.disconnect();
    if (!voice) void c.suspend(); // let the laptop rest
  }, 1000);
}

export function playSound(s: Sound, volume: number) {
  stopSound();
  ctx ??= new AudioContext();
  void ctx.resume();
  if (!master) {
    master = ctx.createGain();
    master.connect(ctx.destination);
  }
  master.gain.value = volumeToGain(volume);
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(1, ctx.currentTime, 0.4);
  gain.connect(master);
  voice = { gain, stop: start(ctx, gain, s) };
  current = s;
}
