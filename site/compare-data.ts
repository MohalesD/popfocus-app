// What each app does, from its own public pages on December 22, 2026.
// 1 = yes, .5 = partly or on some plans, 0 = no, null = looked and didn't find it.

export const APPS = [
  { id: "pf", name: "PopFocus", s1: "#f5c02e" },
  { id: "toggl", name: "Toggl Track", s1: "#e96f9b" },
  { id: "clockify", name: "Clockify", s1: "#5490cd" },
  { id: "rize", name: "Rize", s1: "#9a72e8" },
  { id: "timing", name: "Timing for Windows", s1: "#2fa37c" },
] as const;

type Cell = [number | null, string];
export interface Need { id: string; ask: string; row: string; cells: [Cell, Cell, Cell, Cell, Cell] }
export const NEEDS: Need[] = [
  { id: "local", ask: "No account, no cloud", row: "Where your hours live", cells: [
    [1, "A file in your folder. No account, no server."], [0, "Your Toggl account online. Its activity records stay on your PC for 30 days unless you turn on Auto mode."], [0, "Your Clockify account online."], [0, "Tracks on your PC, then syncs to its cloud."], [0.5, "On your PC, unless you turn on sync."]] },
  { id: "free", ask: "Free for one person", row: "Price for one person", cells: [
    [1, "Free. A private build, not a store product."], [1, "Free plan. Paid from $9 a month."], [1, "Free plan, up to 5 people. Paid from $3.99 a month."], [0, "7-day trial, then from $9.99 a month."], [0, "30-day trial, then from $9 a month."]] },
  { id: "forget", ask: "Catches me when I forget", row: "When you walk away", cells: [
    [1, "Pauses itself, back to when you stopped. Asks when you return."], [1, "Idle detection asks what to do with the time."], [1, "Idle detection after a time you set."], [1, "Records by itself, so there's no timer to forget."], [1, "Records by itself, so there's no timer to forget."]] },
  { id: "auto", ask: "Works out the client for me", row: "Working out the client", cells: [
    [0.5, "Suggests one from the window's title. You say yes."], [1, "Auto-tracker rules and suggested entries."], [0.5, "Lists the apps you used. You turn them into entries."], [1, "Sorts your time into clients and projects by itself."], [1, "Records by itself, then helps you sort it."]] },
  { id: "agents", ask: "Tracks supervising AI agents", row: "Supervising AI agents", cells: [
    [1, "Its own mode: waits 20 quiet minutes, not 5, and logs it in its own column."], [null, ""], [null, ""], [null, ""], [null, ""]] },
  { id: "breaks", ask: "Reminds me to take breaks", row: "Breaks", cells: [
    [1, "Six kinds, counted from real screen time, held while you're on a call."], [0.5, "Pomodoro work and break timer."], [0.5, "Pomodoro notifications on Windows."], [1, "Smart break reminders."], [null, ""]] },
  { id: "share", ask: "Stays out of screen shares", row: "On a screen share", cells: [
    [1, "Hidden from shares, recordings and screenshots, by default."], [null, ""], [null, ""], [null, ""], [null, ""]] },
  { id: "claude", ask: "Lets me ask Claude", row: "Asking Claude about your hours", cells: [
    [1, "Included. Reads your file on your PC and can't change it."], [1, "Every plan. Can read, start and log time."], [0.5, "Has a help page for it, marked coming soon."], [0.5, "Pro plan and up, $23.99 a month."], [0.5, "Connect plan, $16 a month. Runs on your PC."]] },
  { id: "phone", ask: "Works on my phone", row: "Phone", cells: [
    [0, "No. Windows only."], [1, "iPhone and Android apps."], [1, "iPhone and Android apps."], [0.5, "A mobile web page, in beta."], [0.5, "A web app that syncs with your PC."]] },
  { id: "bill", ask: "Makes invoices", row: "Invoices", cells: [
    [0, "No. It gives you a clean spreadsheet."], [1, "Yes, from logged hours."], [0.5, "On paid plans."], [null, ""], [0.5, "Tracks what's billed and exports reports for invoices."]] },
  { id: "boss", ask: "Shows me the whole team", row: "Seeing the team", cells: [
    [0, "No, on purpose. People share their own files."], [1, "Team reports."], [1, "Team reports and approvals."], [1, "Team plan, two seats or more."], [0.5, "Team totals only."]] },
];

export const LISTS: { name: string; ids: string[] }[] = [
  { name: "The list PopFocus was built for", ids: ["local", "free", "forget", "agents", "breaks", "share", "claude"] },
  { name: "An agency that bills clients", ids: ["auto", "phone", "bill", "boss", "claude"] },
  { name: "Everything", ids: NEEDS.map((n) => n.id) },
];

export const SOURCES: [string, [string, string][]][] = [
  ["Toggl", [["pricing", "https://toggl.com/pricing"], ["activity records", "https://docs.toggl.com/my-activity"], ["Claude connector", "https://toggl.com/ai/mcp"], ["Pomodoro", "https://toggl.com/features/pomodoro-timer"], ["invoices", "https://toggl.com/team-size/freelancers"], ["auto-tracker", "https://toggl.com/features/automated-time-tracker"]]],
  ["Clockify", [["pricing", "https://clockify.me/pricing"], ["Windows app", "https://clockify.me/windows-time-tracking"], ["idle and Pomodoro", "https://clockify.me/help/track-time-and-expenses/idle-detection-reminders"], ["AI connector", "https://clockify.me/help/integrations-and-add-ons/use-clockify-mcp-server-to-connect-to-ai-agent"]]],
  ["Rize", [["pricing", "https://rize.io/pricing"], ["Windows", "https://rize.io/guides/rize-for-windows"], ["what syncs", "https://rize.io/guides/privacy-and-security"], ["connector", "https://docs.rize.io/mcp"]]],
  ["Timing", [["Windows", "https://timingapp.com/windows"], ["connector", "https://timingapp.com/help/mcp"]]],
];
