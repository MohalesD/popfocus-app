import { bucketSvg, moundSvg, spillSvg, stubSvg } from "../src/bucket";

let ids = 0;
/** The app's own drawing at its own size, scaled. */
export const tub = (w: number, fill: number) => {
  const sp = spillSvg(176, 200, fill, 44), m = moundSvg(176, fill);
  return `<div class="hold" style="width:${w}px;height:${Math.round((w * 200) / 176)}px"><div style="transform:scale(${w / 176})">${m ? `<div style="top:-30px">${m}</div>` : ""}<div>${bucketSvg(176, 200, `t${ids++}`, false, Math.min(1, fill))}</div>${sp.svg ? `<div style="left:-44px">${sp.svg}</div>` : ""}</div></div>`;
};
/** The app's own ticket label, notches and all. It sits where the app puts it (124 by 84, at 26, 28). */
export const ticket = (inner: string, cls = "") => `<div class="lab${cls}">${stubSvg(124, 84).replace("<svg ", '<svg preserveAspectRatio="none" ')}<div class="ins">${inner}</div></div>`;
