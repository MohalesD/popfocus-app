import data from "./claude-data.json";

// What PopFocus hands over is its real answer about a made-up week (site/sample-week.py).
// What Claude says is what Claude Code replied to it on December 23, 2026, lightly tidied.
type Line = [string, string, string?];
interface Ask { id: keyof typeof data; cmd: string; say: string; tools: string; title: string; reply: string }
const ASKS: Ask[] = [
  { id: "week", cmd: "/popfocus:week", say: "Where did my week go?", tools: "friday_close", title: "Week of December 14",
    reply: "<p>You tracked 32.4 of 40 planned hours, a floor rather than a total. Cove Hotel took 14.7, Juno Foods 11.5 and North Clinic 6.2.</p><p>Supervising was 35%. Untracked gaps came to 5.5 hours, lunches included. The biggest were Thursday, 10:30 to 12:10, and Tuesday, 12:30 to 2:05.</p>" },
  { id: "gaps", cmd: "/popfocus:gaps", say: "What did I forget to log?", tools: "friday_close", title: "Untracked gaps",
    reply: "<p>Likeliest misses:</p><ul><li>Thursday, 10:30 to 12:10</li><li>Tuesday, 12:30 to 2:05</li></ul><p>The other three look like lunch, but check. PopFocus can't show work before your first entry of the day or after your last.</p>" },
  { id: "invoice", cmd: "/popfocus:invoice", say: "Cove Hotel, last week. Notes for the invoice.", tools: "entries", title: "Cove Hotel, December 14 to 18",
    reply: "<p>Retainer work (handbook, holiday pay policy, exit interview prep, call with the GM): 8.1 hours</p><p>Onboarding portal, build and fixes: 6.7 hours</p><p><b>Total: 14.7 hours</b></p><p>The two lines add to 14.8 because of rounding. I kept the log's own total.</p>" },
  { id: "agents", cmd: "", say: "How much of that week was me watching AI agents?", tools: "friday_close", title: "Supervising",
    reply: "<p>You spent 11.3 of 32.4 tracked hours supervising AI agents, about 35%. Tracked time is a floor: 5.5 hours of gaps went untracked.</p>" },
];
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")}`; };
const lines: Record<Ask["id"], () => Line[]> = {
  week: () => { const g = data.week.got; return [...g.by_client.map((c): Line => [c.name, String(c.hours)]), ["Supervising", String(g.supervising_hours), "sub"], ["Gaps", String(g.untracked_gap_hours), "sub"], ["Tracked", `${g.total_hours} of ${g.plan_hours}`, "sum"]]; },
  gaps: () => [...data.gaps.got.gaps.map((g): Line => [`${day(g.date)} ${clock(g.from)} to ${clock(g.to)}`, `${g.minutes} min`]), ["Untracked", `${data.gaps.got.untracked_gap_hours} h`, "sum"]],
  invoice: () => [...[...data.invoice.got.entries].reverse().map((e): Line => [`${day(e.start.slice(0, 10))} ${e.task}`, String(e.hours)]), ["Total", String(data.invoice.got.total_hours), "sum"]],
  agents: () => { const g = data.agents.got; return [["Supervising", String(g.supervising_hours)], ["Share of the week", `${g.supervising_percent}%`], ["Tracked", String(g.total_hours), "sum"]]; },
};

export function askClaude($: (id: string) => HTMLElement, still: boolean) {
  $("ask-list").innerHTML = ASKS.map((a, i) => `<li><button data-i="${i}" aria-pressed="false"><span>${a.say}</span>${a.cmd ? `<code>${a.cmd}</code>` : "<small>Or just ask it like this</small>"}</button></li>`).join("");
  let run = 0;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  async function show(i: number, now = still) {
    const me = ++run, a = ASKS[i], chat = $("ask-chat"), slip = $("ask-slip");
    $("ask-list").querySelectorAll("button").forEach((b, n) => b.setAttribute("aria-pressed", String(n === i)));
    chat.innerHTML = `<div class="you"><span class="sr">You: </span>${a.cmd && a.id !== "invoice" ? `<code>${a.cmd}</code>` : a.say}</div><div class="call"><i></i>Claude asks PopFocus for <code>${a.tools}</code></div><div class="them"><span class="sr">Claude: </span>${a.reply}</div>`;
    slip.innerHTML = `<div class="paper"><b class="shop">PopFocus</b><span class="t">${a.title}</span><dl>${lines[a.id]().map(([k, v, c]) => `<div class="${c ?? ""}"><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl><span class="t">Read from your file. Nothing changed.</span></div>`;
    $("ask-raw").textContent = JSON.stringify(data[a.id].got, null, 2);
    const steps = [chat.children[1], slip.firstElementChild!, chat.children[2]] as HTMLElement[];
    if (now) return;
    steps.forEach((s) => s.classList.add("off"));
    for (const [n, ms] of [350, 700, 900].entries()) {
      await wait(ms);
      if (me !== run) return;
      steps[n].classList.remove("off");
      steps[n].classList.add("in");
    }
  }
  $("ask-list").addEventListener("click", (e) => {
    const i = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset.i;
    if (i !== undefined) show(Number(i));
  });
  show(0, true);
}
