// Builds the manual page into one HTML file: site/popfocus.html.
// The bucket in the page is the app's real window code (src/), bundled with its
// browser stand-in and run in a frame, so the page can't drift from the app.
//   node site/build.mjs
import { build, transform } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
const version = JSON.parse(read("package.json")).version;

const raw = { name: "raw", setup(b) {
  b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.replace(/\?raw$/, "")), namespace: "raw" }));
  b.onLoad({ filter: /.*/, namespace: "raw" }, (a) => ({ contents: readFileSync(a.path, "utf8"), loader: "text" }));
} };
const js = async (entry) => {
  const r = await build({ entryPoints: [resolve(root, entry)], bundle: true, write: false, minify: true, format: "iife", target: "es2022", plugins: [raw], define: { __APP_VERSION__: JSON.stringify(version) } });
  return r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
};

// Where the public copy lives. Change it here and nowhere else.
const REPO = "https://github.com/MohalesD/popfocus-app";
const SIBLINGS = [["MoSnip", "mosnip"], ["PC Vitals", "pc-vitals"]].map(([n, u]) => `<li><a href="https://mohales-deis.vercel.app/playthings/${u}/">${n}</a></li>`).join("");
const fonts = { Regular: 0, Bold: 0 };
const data = (w) => `data:font/ttf;base64,${readFileSync(resolve(root, `public/fonts/AtkinsonHyperlegible-${w}.ttf`)).toString("base64")}`;
let appCss = read("src/styles.css");
for (const w of Object.keys(fonts)) appCss = appCss.replace(`/fonts/AtkinsonHyperlegible-${w}.ttf`, `@@${w}@@`);

appCss = (await transform(appCss, { loader: "css", minify: true })).code; // also drops the notes in it
const [app, popup, page] = await Promise.all([js("src/main.ts"), js("src/popup.ts"), js("site/page.ts")]);
// Parts the page puts together for its frames. JSON in a script tag, with < escaped.
const parts = JSON.stringify({ css: appCss, app, popup }).replace(/</g, "\\u003c");
const html = read("site/template.html")
  .replaceAll("{{VERSION}}", version)
  .replaceAll("{{YES}}", '<svg class="sym yes" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path d="M5.5 12.5l4.5 4.5 8.5-10"/></svg>')
  .replaceAll("{{NO}}", '<svg class="sym no" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><rect x="1.5" y="1.5" width="21" height="21"/><path d="M7 7l10 10M17 7L7 17"/></svg>')
  .replaceAll("{{SIBLINGS}}", SIBLINGS)
  .replaceAll("{{REPO}}", REPO)
  .replace("{{ICON}}", () => `data:image/png;base64,${readFileSync(resolve(root, "src-tauri/icons/64x64.png")).toString("base64")}`)
  .replace("{{CSS}}", () => read("site/page.css").replace("@@Regular@@", data("Regular")).replace("@@Bold@@", data("Bold")).replace("@@Bagel@@", `data:font/woff2;base64,${readFileSync(resolve(here, "BagelFatOne-latin.woff2")).toString("base64")}`))
  .replace("{{PARTS}}", () => parts)
  .replace("{{JS}}", () => page);
// The page is public: no real client names, private links or folders from the test data.
let names = "";
try { names = JSON.parse(read("presets/mo-preset.json")).items.filter((i) => i.kind === "client" && i.id !== "personal").map((i) => i.name.replace(/\s+/g, ".?") + "|").join(""); } catch { /* a public checkout has no private list */ }
const leak = html.match(new RegExp(`${names}my drive|github\\.com(?!/MohalesD/popfocus-app\\b)`, "i"));
if (leak) throw new Error(`"${leak[0]}" is in the page, and the page is public.`);
if (/[\u2013\u2014]/.test(html)) throw new Error("There's a long dash in the page.");
writeFileSync(resolve(here, "popfocus.html"), html);
console.log(`site/popfocus.html, ${(html.length / 1024).toFixed(0)} KB, version ${version}`);
