# PopFocus

**A popcorn tub that sits on your Windows desktop and counts your hours by client.**

![PopFocus: a red striped popcorn tub with client tickets in the rim and a running clock on its label](docs/images/card.png)

[**Install for Windows**](https://github.com/MohalesD/popfocus-app/releases/latest) · [Try it in your browser](https://mohales-deis.vercel.app/playthings/popfocus/) · [MIT license](LICENSE)

I work for several clients and kept forgetting to press start. So this one stays on top, switches client in one tap, and speaks up when you've drifted. The tub fills with popcorn as the day goes. On Friday you pour it out, one pile per client.

![The PopFocus window: the tub on the left, with today's hours and tickets in a panel beside it](docs/images/window.png)

## What it does

- **One tap to switch.** Up to six tickets, one for each client and kind of work. The old block closes and the new one opens at the same second.
- **It notices when you leave.** Idle, lock or sleep pauses it and counts back to when you really stopped.
- **It knows about AI agents.** Watching an agent work is work. Supervising mode waits longer before it pauses, and gets its own column in the log.
- **Ask Claude about your hours.** A built-in, read-only MCP server.
- **It has manners.** Hidden from screen shares, and quiet while you're on a call.
- **Also:** break reminders, voice switching, seven tub colors, light and dark, and a Simple look with no popcorn at all.

## Your hours stay yours

No account, no server, no telemetry, and the app makes no network calls. Your log is a CSV file in a folder you pick, with a copy of your settings beside it, so picking that folder again brings everything back. If you connect Claude, the parts of the log it reads go to your own Claude account.

## Install

Windows 10 or 11. Download `PopFocus-setup.exe` from the [latest release](https://github.com/MohalesD/popfocus-app/releases/latest) and run it. It needs no admin password.

The installer isn't code-signed, so Windows will say it protected your PC. Choose **More info**, then **Run anyway**. Each release lists a checksum if you want to check the file first.

## Connect Claude (MCP)

MCP (Model Context Protocol) is the standard way to give an AI assistant a tool. In PopFocus, open **Settings, Voice and Claude** and press the button for the Claude you use. It copies the setup with the right path in it. For Claude Code, it looks like this:

```bash
claude mcp add popfocus --scope user -- "C:\Users\you\AppData\Local\PopFocus\popfocus.exe" --mcp
```

Then **start a new conversation**, because Claude loads its tools when one opens.

| In Claude Code, type | You get |
|---|---|
| `/popfocus:today` | What you're on, and today by client |
| `/popfocus:week` | This week against your plan, and what stands out |
| `/popfocus:gaps` | Stretches you didn't log, with days and times |
| `/popfocus:invoice` | One client's work, written up for a bill |

Or ask in your own words: "How much of last week was me watching agents?"

Behind those are four read-only tools: `hours`, `entries`, `friday_close` and `now`. The server speaks over standard input and output, so it opens no port. It's in [`core/src/mcp.rs`](core/src/mcp.rs).

## Build it yourself

You need Node 22 and stable Rust. On Windows, Tauri also needs the Microsoft C++ Build Tools.

```bash
npm install
npm run tauri dev
```

```bash
npm test
```

```bash
cargo test --manifest-path core/Cargo.toml
```

To look at the window without Windows, run `npm run dev` and open `http://localhost:1420/?demo=running&size=full`. It uses made-up data.

| Folder | What's in it |
|---|---|
| `core/` | All the logic, in Rust, with no window: tracking, the log, totals, suggestions, the MCP server |
| `src-tauri/` | The Windows shell: window, tray, shortcuts, idle and lock |
| `src/` | What you see: plain TypeScript and CSS, no framework |
| `site/` | The manual, built from the app's own code so the two can't drift apart |

[How it was built](docs/HOW_IT_WAS_BUILT.md) has the design decisions, and the mistakes that shaped them.

## Contributing

Issues and forks are welcome. It's a small tool I use every day, so I'll say no to things that need an account or a server. Run the tests above before you open a pull request.

## Credit

Created by **[Mohales Deis](https://www.linkedin.com/in/mohalesdeis)** in Miami, December 2026, working with Claude Code. Inspired by the client work I do at my company, Poprouser.

Copyright (c) 2026 Mohales Deis. [MIT license](LICENSE): use it, change it, share it, sell it. Just keep the copyright notice with it. Other people's work inside it is credited in [THIRD_PARTY.md](THIRD_PARTY.md). PopFocus isn't affiliated with Anthropic.
