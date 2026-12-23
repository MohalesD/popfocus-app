// Tooltips. Anything with data-tip explains itself when the mouse rests on it
// or the keyboard lands on it (never on click alone). One bubble, kept inside
// the window, never in the way of a click.

const OPEN_MS = 350;
const SLOW_MS = 900;

/** Where the bubble goes: above if it fits, else below; always inside the window. */
export function placeTip(a: { left: number; top: number; width: number; height: number }, b: { w: number; h: number }, win: { w: number; h: number }, inside = false) {
  const gap = 7, edge = 4;
  const left = Math.max(edge, Math.min(win.w - b.w - edge, a.left + a.width / 2 - b.w / 2));
  let top = inside ? a.top + a.height - b.h - 8 : a.top - b.h - gap;
  if (top < edge) top = a.top + a.height + gap;
  return { left: Math.round(left), top: Math.round(Math.max(edge, Math.min(win.h - b.h - edge, top))) };
}

let bubble: HTMLDivElement | null = null;
let anchor: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export function hideTip() {
  clearTimeout(timer);
  anchor = null;
  bubble?.remove();
  bubble = null;
}

function show(el: HTMLElement) {
  if (!el.isConnected || !el.dataset.tip) return hideTip();
  bubble?.remove();
  bubble = document.createElement("div");
  bubble.className = "tip";
  bubble.setAttribute("role", "tooltip");
  bubble.textContent = el.dataset.tip;
  bubble.style.maxWidth = `${Math.min(230, window.innerWidth - 12)}px`;
  document.body.appendChild(bubble);
  const r = el.getBoundingClientRect();
  const p = placeTip(r, { w: bubble.offsetWidth, h: bubble.offsetHeight }, { w: window.innerWidth, h: window.innerHeight }, "tipInside" in el.dataset);
  bubble.style.left = `${p.left}px`;
  bubble.style.top = `${p.top}px`;
}

export function setupTips(root: HTMLElement) {
  root.addEventListener("mouseover", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (el === anchor) return;
    hideTip();
    if (!el) return;
    anchor = el;
    timer = setTimeout(() => show(el), "tipInside" in el.dataset ? SLOW_MS : OPEN_MS);
  });
  root.addEventListener("mouseleave", hideTip);
  root.addEventListener("mousedown", hideTip);
  root.addEventListener("scroll", hideTip, true);
  root.addEventListener("focusin", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (el && (e.target as HTMLElement).matches(":focus-visible")) {
      hideTip();
      anchor = el;
      show(el);
    }
  });
  root.addEventListener("focusout", hideTip);
}
