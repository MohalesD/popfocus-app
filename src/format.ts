// Small pure helpers, unit tested in format.test.ts.

/** 47:12 under an hour, 1:47:12 over. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Compact clock for the icon size: 47m, 1h47. */
export function shortClock(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}

export function hours(min: number): string {
  return `${(min / 60).toFixed(1)} h`;
}

/**
 * How full the bucket is, 0..1. With a plan: share of the plan done. Without:
 * fills over each hour, then starts again, so it still shows movement.
 */
export function fill(elapsedMs: number, plannedMin: number | null): number {
  if (plannedMin && plannedMin > 0) return Math.min(1, elapsedMs / (plannedMin * 60000));
  const hourMs = 3600000;
  const r = (elapsedMs % hourMs) / hourMs;
  return elapsedMs > 0 && r === 0 ? 1 : r;
}

/** Today as YYYY-MM-DD and now as HH:MM, local, for the retro form defaults. */
export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function localTime(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** First letters for the icon size: "Green Heron" -> "GH". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
  return parts
    .slice(0, 3)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}
