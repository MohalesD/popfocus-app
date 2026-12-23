import { pileSvg } from "../src/bucket";
import { ticket, tub } from "./tub";

const $ = (s: string) => document.querySelector<HTMLElement>(s)!;
const tickets = [["1", "COVE", "Ret."], ["2", "JUNO", "Build"], ["3", "NORTH", "Build"]];
/** One kernel in the air: x and y in tub pixels, size, turn. */
const flying = [[-34, 44, 1.5, 20], [-58, 2, 1.1, 70], [-22, -34, 1.2, 140], [188, 8, 1.6, 200], [214, -30, 1.1, 30], [200, 62, 1.2, 100], [164, -44, 1, 10]];
$(".stage").innerHTML =
  tickets.map(([n, c, w], i) => `<div class="tk${i ? "" : " on"}" style="left:${20 + i * 47}px"><b>${n}</b><b>${c}</b>${w}</div>`).join("") +
  tub(176, 0.5) + ticket(`<b>Cove Hotel</b><span class="n">47:15</span><span>Retainer</span>`) +
  flying.map(([x, y, k, a], i) => `<div style="left:${x}px;top:${y}px;transform:scale(${k}) rotate(${a}deg)">${pileSvg(1, 1, i + 40, false)}</div>`).join("");
// A drift of the same popcorn for the tub to stand in: back rows first, one low row in front of its base.
const row = (seed: number, x: number, up: number) => pileSvg(49, 49, seed, false).replace('style="', `style="left:${x}px;bottom:${up}px;`);
$(".back").innerHTML = [30, 24, 18, 12, 6, 0].map((up, i) => row(i + 1, i % 2 ? -6 : 0, up)).join("");
$(".front").innerHTML = [6, 0].map((up, i) => row(i + 20, i % 2 ? -3 : -9, up)).join("");
