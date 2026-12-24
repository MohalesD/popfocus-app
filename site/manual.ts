// The manual itself: [title, words people might type, body].
const k = (s: string) => s.split(" ").map((x) => `<kbd>${x}</kbd>`).join(" ");
const play = (id: string, name: string) => `<button class="b two" data-chime="${id}">${name}</button>`;

export const MANUAL: [string, string, string][] = [
  ["Install it", "setup download smartscreen warning windows update upgrade first run", `
    <ol><li><a href="#install">Download the installer</a> and run it. It installs for you only and needs no admin password.</li>
    <li>Windows shows a blue "Windows protected your PC" box, because the installer isn't signed. Choose <b>More info</b>, then <b>Run anyway</b>. It asks once.</li>
    <li>Type your name, pick a folder for your log, and import a preset if someone gave you one.</li></ol>
    <p>Updating? Run the new installer on top of the old one. Your clients, settings and hours stay. No need to uninstall first.</p>`],
  ["Track your first hour", "start ticket client switch begin timer tap", `
    <p>Tap a ticket in the rim, or press ${k("1")} to ${k("6")}. The clock starts. Tap another ticket when you change clients: the first block closes and the next opens at the same second, so there are no gaps and no overlaps. You never have to press stop.</p>
    <p>Want a client that isn't on a ticket? Open the panel with the three dots, then <b>Switch</b>. You can add a task name, plan 25, 50 or 90 minutes, or make a new client with <b>+ New</b>.</p>`],
  ["Read the tub", "popcorn fill level target spill simple gauge hours", `
    <p>The tub fills with today's counted hours. Full means your daily target, which starts at 8 hours. Past that, popcorn spills over the sides.</p>
    <p>Anything marked "not counted", like Personal, is still logged and leaves the tub alone. Prefer less show? <b>Settings, Look, Simple</b> swaps the popcorn for one thin line.</p>`],
  ["Try your settings with Demo", "demo test preview try sample walkthrough show example hear sound", `
    <p>Press <b>Demo</b> at the bottom of <b>Breaks</b> or <b>Settings</b>. It plays the settings you have right now, about 5 seconds each: your tub, every break you ticked, the sound and the card if you chose them, the small button, and what happens when time runs out.</p>
    <dl><dt>Go faster</dt><dd>Press <b>Next</b>, click the tub, or use the arrow keys.</dd><dt>Hold one</dt><dd>Press the pause button on the card.</dd><dt>Stop</dt><dd>Press <b>Stop</b> or ${k("Esc")}.</dd></dl>
    <p>It runs on a practice tub, so nothing is logged and your real clock keeps going. Then change something, press Demo again, and compare.</p>`],
  ["Change how it looks, and know it saved", "color colour theme dark light stripes red blue mint lilac rose butter cheddar save saved autosave look style", `
    <p><b>Settings, Look</b> has light or dark, Full or Simple, and seven tub colors: blue, classic red, cheddar, butter, mint, lilac and rose. Simple has no stripes, so the colors go away with it.</p>
    <p>There's no save button to look for. Every change saves itself, and the bottom of the panel turns green and says <b>Saved</b> with a tick.</p>`],
  ["Make it small, and work from there", "shrink icon small bucket button hover point switch ticket recent yes no answer pause theme settings tiny", `
    <p>The line button shrinks the tub to a small one. It stays small until you click it.</p>
    <dl><dt>Switch</dt><dd>Point at the small tub. Your last three tickets come out beside it. One click switches, and it stays small. Very long names take two lines, so then you may see two.</dd>
    <dt>Answer</dt><dd>When it asks something, the buttons are on the tub. <b>Yes</b> never opens it. <b>No</b> opens it only when there's something to pick.</dd>
    <dt>Start something new</dt><dd>Click the tub to open it, then pick any ticket or press the three dots.</dd></dl>
    <p>One button stays on the small tub. It's <b>Pause</b> to begin with. When nothing's running it becomes a play button that starts your last client again. Change it to <b>Theme</b>, <b>Settings</b> or <b>None</b> under <b>Settings, Window and startup</b>.</p>`],
  ["When you walk away", "idle pause lock sleep return welcome back away lunch", `
    <p>After 5 quiet minutes PopFocus pauses, and moves the pause back to when you stopped. Locking the PC or closing the lid pauses it too. When you're back, the label turns gold and asks. Press <b>Yes</b> to pick up where you were, even on the small tub.</p>
    <p>Supervising agents gets 20 quiet minutes, because watching isn't typing. Turn it on for a ticket in <b>Settings, Tickets</b>.</p>
    <p>Choose how loudly it asks in <b>Settings, Getting your attention</b>: just ask, open up, or don't ask.</p>`],
  ["Breaks, pop-ups and sounds", "water breathe stretch walk eyes look away reminder popup notification sound bell pop popcorn alert quiet hours call volume health", `
    <p>Open <b>Breaks</b> and tick what you want: look away, stretch, take a walk, drink water, breathe, wrap up. Each has its own pace, counted from time at the screen. Stepping away counts as a break.</p>
    <p>By default only the label turns gold. If you miss it, there are two louder choices, together or alone:</p>
    <dl><dt>Pop up in the corner</dt><dd>A small card above the clock for up to 90 seconds, even while the tub is hidden. It never takes your typing. Breathing and resting your eyes run right on the card.</dd>
    <dt>Play a sound</dt><dd><span class="row">${play("pop", "Pop")}${play("popcorn", "Popcorn")}${play("bell", "Bell")}</span></dd></dl>
    <p>Pop-ups and sounds wait too: while another app is using your microphone, and during quiet hours, which start as 9 PM to 7 AM.</p>`],
  ["Fix time you forgot", "past retro forgot missed wrong client correct gap edit mistake", `
    <dl><dt>Wrong client right now</dt><dd>Open the panel and change what the running block is.</dd>
    <dt>Forgot to start</dt><dd>${k("Ctrl Alt L")} opens <b>Past</b> from anywhere. Enter the minutes and the client. These rows are marked <code>retro</code>.</dd>
    <dt>Holes in the week</dt><dd><b>Pour the week</b> lists the gaps, with one tap each to fill them or say it wasn't work.</dd></dl>`],
  ["Pour the week", "friday total report week summary client copy", `
    <p>On the <b>Now</b> tab, press <b>Pour the week</b>. The tub tips and your hours land in piles by client, with a button to copy the totals. It offers by itself once, on Friday after 3 PM. You can turn that off.</p>`],
  ["Let it suggest the ticket", "suggest window title guess automatic drift privacy", `
    <p>Off until you turn it on in <b>Settings, Getting your attention</b>. PopFocus reads the title of the window in front, on your PC only. When it looks like another client, the label asks, for example, "Juno Foods?". <b>Switch</b> moves the time over from when that work began. No keeps it quiet for half an hour, then for the day.</p>
    <p>It can only offer clients on your list. Titles are never saved. What it learns is kept as numbers nobody can read back, and <b>Forget them</b> clears those.</p>`],
  ["Switch by voice", "voice speak talk microphone say ctrl alt s speech", `
    <p>Turn it on in <b>Settings, Voice and Claude</b>. Press ${k("Ctrl Alt S")} and say "now switching to Cove Hotel", "ticket two", "pause", "resume" or "stop". Windows does the listening on your PC, only after you press. It knows your list and those words, and nothing else.</p>`],
  ["Ask Claude about your hours", "claude mcp connector ai agent desktop code ask week command slash today gaps invoice terminal", `
    <p>In <b>Settings, Voice and Claude</b>, press the button for the Claude you use. It copies the setup for you.</p>
    <dl><dt>Claude Code</dt><dd>Paste it in a terminal and press Enter.</dd><dt>Claude Desktop</dt><dd>Settings, Developer, Edit Config. Paste, save, and restart Claude.</dd></dl>
    <p><b>Then start a new conversation.</b> Claude loads its tools when a conversation opens, so one that's already open won't see PopFocus.</p>
    <p>In Claude Code, type <code>/</code> and pick one of these. Or skip them and ask in your own words, anywhere you've connected it.</p>
    <dl><dt><code>/popfocus:today</code></dt><dd>What you're on, and today by client.</dd><dt><code>/popfocus:week</code></dt><dd>This week against your plan, and what stands out.</dd><dt><code>/popfocus:gaps</code></dt><dd>Stretches you didn't log, with days and times.</dd><dt><code>/popfocus:invoice</code></dt><dd>One client's work, written up for a bill.</dd></dl>
    <p>To check it's connected, type <code>/mcp</code> in Claude Code. PopFocus should be on the list.</p>
    <p>Claude can read your log and can't change it. What it reads goes to your own Claude account. <a href="#claude">See it work.</a></p>`],
  ["Hide it, share your screen, or quit", "zoom screen share screenshot capture tray close quit hide x exit", `
    <p>PopFocus is invisible in screen shares, recordings and screenshots, including your own screenshot tool. Untick <b>Hide from screen shares</b> in <b>Settings, Window and startup</b> when you want a picture of it.</p>
    <p>The red x asks: <b>Hide</b> keeps it running in the tray by the clock, <b>Quit</b> logs what's running and closes it. Right-click the tray icon for today's totals.</p>`],
  ["Find and use your file", "csv excel spreadsheet log folder columns file export markdown", `
    <p>Two files live in the folder you picked. <code>popfocus-time-log.csv</code> has one row per block and opens in Excel or Google Sheets. <code>PopFocus-log.md</code> is the same thing to read.</p>
    <p>The columns, always in this order:</p><pre>date, start_iso, end_iso, planned_min, elapsed_min, paused_min, status, client, client_id, work_type, type_id, project, billable, lane, mode, task, source, user, app_version</pre>
    <p>Is the file open in Excel? PopFocus keeps the entry and writes it when Excel lets go. Nothing is lost.</p>`],
  ["Set up a teammate", "team preset import share list combine user", `
    <ol><li>Give them the installer and your preset file, which holds only names of clients and work types.</li>
    <li>They import it at first run, or later in <b>Settings, Your log, Import a file</b>.</li>
    <li>They type their own name. It goes in the <code>user</code> column of every row.</li>
    <li>On Friday, collect the files and put the rows in one sheet. The columns already match.</li></ol>`],
  ["Every key", "keyboard shortcut keys hotkey escape space ctrl", `
    <dl><dt>${k("1")} to ${k("6")}</dt><dd>Switch to that ticket</dd><dt>${k("Space")}</dt><dd>Pause or resume</dd><dt>${k("Esc")}</dt><dd>Close whatever's open</dd><dt>${k("Esc Esc")}</dt><dd>Abandon this block</dd>
    <dt>${k("Ctrl Alt P")}</dt><dd>Show or hide PopFocus, from anywhere</dd><dt>${k("Ctrl Alt L")}</dt><dd>Log past time, from anywhere</dd><dt>${k("Ctrl Alt S")}</dt><dd>Say a client, from anywhere, once voice is on</dd></dl>`],
  ["If something's off", "problem bug troubleshoot broken missing lost not working help uninstall remove", `
    <dl><dt>Can't find it</dt><dd>${k("Ctrl Alt P")}, or click the popcorn icon in the tray. It may be under the small arrow.</dd>
    <dt>Not in my screenshot</dt><dd>That's the privacy setting. See "Hide it, share your screen, or quit".</dd>
    <dt>"An entry is waiting"</dt><dd>The log is open somewhere else. Close it and give it 30 seconds.</dd>
    <dt>A shortcut does nothing</dt><dd>Another app has it. Settings, Window and startup says which one failed.</dd>
    <dt>Reminders never come</dt><dd>Check quiet hours, and whether an app is holding your microphone. The Breaks tab names it.</dd>
    <dt>Remove it</dt><dd>Windows Settings, Apps, PopFocus, Uninstall. Your log folder isn't touched.</dd></dl>`],
];
