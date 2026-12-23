// The Playthings card: 1200 by 552, drawn with the app's own tub, ticket and popcorn.
//   node site/card.mjs <where-to-save.png>   (needs Playwright)
import { build } from "esbuild";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "..");
const { chromium } = createRequire(import.meta.url)("playwright");
const b64 = (p) => readFileSync(resolve(root, p)).toString("base64");
const js = (await build({ entryPoints: [resolve(here, "card.ts")], bundle: true, write: false, format: "iife" })).outputFiles[0].text;
const face = (n, w, d, f) => `@font-face{font-family:${n};font-weight:${w};src:url(data:font/${f};base64,${d})}`;
const css = `${face("Bagel", 400, b64("site/BagelFatOne-latin.woff2"), "woff2")}${face("Atkinson", 400, b64("public/fonts/AtkinsonHyperlegible-Regular.ttf"), "ttf")}${face("Atkinson", 700, b64("public/fonts/AtkinsonHyperlegible-Bold.ttf"), "ttf")}
*{box-sizing:border-box}:root{--navy:#1e4974;--ink:#14314e;--s1:#d23a28}
body{margin:0;width:1200px;height:552px;overflow:hidden;position:relative;background:#9bd7ff;color:var(--ink);font:27px/1.32 Atkinson}
h1{position:absolute;left:58px;top:112px;margin:0;font:400 104px/1 Bagel;letter-spacing:-.01em}
p{position:absolute;left:62px;top:236px;margin:0;width:480px}
.floor{position:absolute;left:-14px;bottom:-22px;width:640px;height:64px;transform:scale(1.98);transform-origin:0 100%}.floor svg{position:absolute;bottom:0}.air{left:0;top:0}
.stage{position:absolute;left:716px;top:126px;width:176px;height:200px;transform:scale(1.98);transform-origin:0 0}
.stage>*{position:absolute}.hold,.hold div,.hold svg{position:absolute;top:0;left:0}.hold svg{overflow:visible}
.b-s2{fill:#fff}.b-s1 polygon{fill:var(--s1)}.b-out{stroke:var(--navy)}.b-rim{fill:#fff;stroke:var(--navy)}
.corn circle{fill:#fff6e2;stroke:var(--navy);stroke-width:.6}.corn circle.butter{fill:#fdc362;stroke:none;opacity:.85}.corn .corn-bed{fill:#f3e3c3}
.lab{left:26px;top:28px;width:124px;height:84px;display:grid;align-content:center;text-align:center;line-height:1.1}
.lab svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.lab path{fill:#fff;stroke:var(--navy)}
.ins{position:relative;display:grid}.ins b{font-size:15px}.ins .n{font-size:33px;font-weight:700}.ins span{font-size:12px}
.tk{top:-41px;height:46px;width:42px;background:#fff;border:2px solid var(--navy);border-top:3px dotted var(--navy);text-align:center;font-size:9.5px;line-height:1.15;padding-top:4px}
.tk b{display:block}.tk.on{background:#fdc362}`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 552 } });
await p.setContent(`<!doctype html><style>${css}</style><h1>PopFocus</h1><p>Counts your hours by client, and speaks up when you forget to switch.</p><div class="floor back"></div><div class="stage"></div><div class="floor front"></div><script>${js}</script>`);
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: process.argv[2] });
await b.close();
