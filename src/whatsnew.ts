// "What's new" reads the changelog itself, so the two can't disagree.
import changelog from "../docs/changelog.md?raw";

/** Bullets of the newest entry, without Markdown marks. */
export function latest(md: string = changelog): { version: string; items: string[] } {
  const m = md.match(/^## (\d+\.\d+\.\d+)[^\n]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m);
  if (!m) return { version: "", items: [] };
  return { version: m[1], items: [...m[2].matchAll(/^- (.+)$/gm)].map((x) => x[1].replace(/\*\*|`/g, "")) };
}
