# How PopFocus was built

I direct the work and AI coding agents write most of the code, to my specs, tests and reviews. These are the decisions that shaped the app, and the mistakes worth keeping.

## Decisions

**Always on something.** The first spec was a countdown timer that asked you to log each block. But the real problem was switching: people jump between clients and forget to press anything. So the default became one continuous clock, and switching is a single action.

**Tauri instead of Electron.** It runs all day beside video calls, browsers and coding agents. Tauri uses the web engine Windows already has, which keeps the installer under 2 MB.

**All logic in one tested place.** `core/` has no window and no Windows calls, so every rule can be tested anywhere. The shell only passes events to it.

**The log is append-only.** Past rows are never rewritten. Each write goes to a temporary file that replaces the old one, so a crash can't leave half a row. If Excel has the file open, the entry waits and is written later.

**A prompt never moves the window.** It may change what's on the label. It may not resize, move, focus or un-hide the tub.

**Hidden from screen shares by default.** An always-on-top window full of client names is a leak waiting to happen.

**Suggestions can't become surveillance.** Reading window titles is close to monitoring, so it's off until you turn it on. Titles are never saved. The words it learns are kept as one-way numbers, and one button clears them.

**Voice is a closed list.** It uses the speech engine inside Windows, only after a key press, and only knows your clients and a few commands. It can't write down anything else you say.

**Claude gets a window, not a key.** The MCP server is read-only and speaks over standard input and output. There's no port to open and nothing to secure.

**The manual runs the app.** The window on the manual page is the app's own code, so the manual can't describe a version that doesn't exist.

## Mistakes

**It shipped before anyone had run it on Windows.** It was built in the cloud, on Linux. The first install had no visible way to close it, and its tray menu vanished before you could click it. There's now a script that clicks through the real app on real Windows before each release.

**Every build said 0.1.0.** Five of them. Bugs that were already fixed got reported again. Now a test fails unless every file agrees on the version.

**A helpful prompt resized the window.** The tub grew back to full size when you returned to your desk, and nobody could see why. That's where "a prompt never moves the window" comes from.

**The AI's invoice didn't add up.** The first time Claude wrote invoice notes from the log, two rounded lines came to 14.8 hours and the log said 14.7. The tool now hands over its own exact total, and the command tells Claude to use it.
