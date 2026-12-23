//! The block state machine.
//!
//! The model (spec v4, decision D1): you are always "on" one client and work
//! type, or on nothing. Switching closes the current block and opens the next in
//! one action, so there is never a stop-then-start gap. A planned length is
//! optional: when set, an alarm fires at that point but the clock keeps running.
//!
//! All times are Unix epoch milliseconds, so the clock is computed from the wall
//! clock and never drifts while the machine sleeps or the window is throttled.

use serde::{Deserialize, Serialize};

use crate::min_ms;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Attended,
    Supervising,
}

impl Mode {
    pub fn as_str(self) -> &'static str {
        match self {
            Mode::Attended => "attended",
            Mode::Supervising => "supervising",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// Stopped on purpose, within plan (or no plan).
    Completed,
    /// Thrown away by the user (still logged, so nothing silently disappears).
    Abandoned,
    /// Ran past its planned length by more than a minute.
    Overtime,
    /// Closed because the user switched to another client or work type.
    Switched,
    /// Entered after the fact.
    Retro,
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Completed => "completed",
            Status::Abandoned => "abandoned",
            Status::Overtime => "overtime",
            Status::Switched => "switched",
            Status::Retro => "retro",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PauseReason {
    User,
    Idle,
    Lock,
    Sleep,
}

/// What the caller asks for when opening a block.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct StartSpec {
    pub client_id: String,
    pub type_id: String,
    pub mode: Mode,
    #[serde(default)]
    pub task: String,
    #[serde(default)]
    pub planned_min: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Block {
    pub client_id: String,
    pub type_id: String,
    pub mode: Mode,
    pub task: String,
    pub planned_min: Option<u32>,
    pub started_ms: i64,
    /// Pause time already closed out.
    pub paused_ms: i64,
    /// Set while paused: when the current pause began.
    pub paused_since: Option<i64>,
    /// When the last pause ended. A backdated switch never reaches past it.
    #[serde(default)]
    pub resumed_ms: i64,
    pub pause_reason: Option<PauseReason>,
    pub alarm_fired: bool,
    /// Working time at the last drift nudge, so nudges come every N working minutes.
    pub nudged_at_elapsed_ms: i64,
}

impl Block {
    fn new(spec: StartSpec, now: i64) -> Self {
        Block {
            client_id: spec.client_id,
            type_id: spec.type_id,
            mode: spec.mode,
            task: spec.task,
            planned_min: spec.planned_min,
            started_ms: now,
            paused_ms: 0,
            paused_since: None,
            resumed_ms: now,
            pause_reason: None,
            alarm_fired: false,
            nudged_at_elapsed_ms: 0,
        }
    }

    pub fn is_paused(&self) -> bool {
        self.paused_since.is_some()
    }

    pub fn paused_total_ms(&self, now: i64) -> i64 {
        self.paused_ms + self.paused_since.map(|p| (now - p).max(0)).unwrap_or(0)
    }

    /// Working time: wall time since start, minus every pause.
    pub fn elapsed_ms(&self, now: i64) -> i64 {
        (now - self.started_ms - self.paused_total_ms(now)).max(0)
    }
}

/// A block that has been closed and is ready to be written to the log.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Closed {
    pub client_id: String,
    pub type_id: String,
    pub mode: Mode,
    pub task: String,
    pub planned_min: Option<u32>,
    pub start_ms: i64,
    pub end_ms: i64,
    pub elapsed_ms: i64,
    pub paused_ms: i64,
    pub status: Status,
}

/// Something the shell should react to (show the window, play the alarm...).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Event {
    AutoPaused { reason: PauseReason },
    /// The planned length was reached.
    Alarm,
    /// "Still on this client?" after N working minutes on the same block.
    Nudge,
    /// The person is back at the keyboard after being away (idle, locked or asleep).
    /// `has_block` tells the UI whether to ask "What are you on?" or "Resume?".
    Returned { has_block: bool },
}

/// One observation of the machine, gathered by the shell once per tick.
#[derive(Clone, Copy, Debug)]
pub struct TickInput {
    pub now: i64,
    /// Milliseconds since the last keyboard or mouse input.
    pub idle_ms: i64,
    pub locked: bool,
    /// When the previous tick ran. A big gap means the machine was asleep.
    pub last_tick_ms: i64,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct TickConfig {
    pub idle_attended_ms: i64,
    pub idle_supervising_ms: i64,
    /// None turns the drift nudge off.
    pub drift_ms: Option<i64>,
    /// A tick gap longer than this is treated as sleep.
    pub sleep_gap_ms: i64,
    /// Input within this window counts as "back".
    pub active_ms: i64,
}

impl Default for TickConfig {
    fn default() -> Self {
        TickConfig {
            idle_attended_ms: min_ms(5),
            idle_supervising_ms: min_ms(20),
            drift_ms: Some(min_ms(50)),
            sleep_gap_ms: 90_000,
            active_ms: 5_000,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Tracker {
    pub open: Option<Block>,
    /// True while the person is away (idle past the attended threshold, locked or asleep).
    #[serde(default)]
    pub away: bool,
}

impl Tracker {
    /// Open a block. If one is already open it is closed as `switched` (or
    /// `overtime`) and returned, so switching is a single action with no gap:
    /// the old block's end is exactly the new block's start.
    pub fn start(&mut self, spec: StartSpec, now: i64) -> Option<Closed> {
        let closed = self.close(now, Status::Switched);
        self.open = Some(Block::new(spec, now));
        self.away = false;
        closed
    }

    /// Switch as of `at`, when the new work really began. The old block ends
    /// there and the new one starts there: still no gap and no overlap.
    /// Never earlier than the running block's start or its last resume.
    pub fn start_from(&mut self, spec: StartSpec, at: i64, now: i64) -> Option<Closed> {
        let floor = self.open.as_ref().map(|b| b.started_ms.max(b.resumed_ms)).unwrap_or(i64::MIN);
        self.start(spec, at.max(floor).min(now))
    }

    /// Stop on purpose.
    pub fn stop(&mut self, now: i64) -> Option<Closed> {
        self.close(now, Status::Completed)
    }

    pub fn abandon(&mut self, now: i64) -> Option<Closed> {
        self.close(now, Status::Abandoned)
    }

    fn close(&mut self, now: i64, status: Status) -> Option<Closed> {
        let b = self.open.take()?;
        // A block that is paused ended, in practice, when the pause began.
        // Without this, "left at 6pm, switched at 9am" would write an end time
        // of 9am the next day.
        let end = b.paused_since.unwrap_or(now).min(now).max(b.started_ms);
        let elapsed = b.elapsed_ms(end);
        let paused = b.paused_total_ms(end);
        let status = match status {
            Status::Completed | Status::Switched => match b.planned_min {
                Some(p) if elapsed > min_ms(p as i64) + 60_000 => Status::Overtime,
                _ => status,
            },
            s => s,
        };
        Some(Closed {
            client_id: b.client_id,
            type_id: b.type_id,
            mode: b.mode,
            task: b.task,
            planned_min: b.planned_min,
            start_ms: b.started_ms,
            end_ms: end,
            elapsed_ms: elapsed,
            paused_ms: paused,
            status,
        })
    }

    /// Pause, optionally backdated (`at` earlier than now). Returns false if
    /// there is nothing running.
    pub fn pause(&mut self, at: i64, now: i64, reason: PauseReason) -> bool {
        match self.open.as_mut() {
            Some(b) if !b.is_paused() => {
                b.paused_since = Some(at.clamp(b.started_ms, now));
                b.pause_reason = Some(reason);
                true
            }
            _ => false,
        }
    }

    pub fn resume(&mut self, now: i64) -> bool {
        match self.open.as_mut() {
            Some(b) => match b.paused_since.take() {
                Some(p) => {
                    b.paused_ms += (now - p).max(0);
                    b.resumed_ms = now;
                    b.pause_reason = None;
                    self.away = false;
                    true
                }
                None => false,
            },
            None => false,
        }
    }

    pub fn toggle_pause(&mut self, now: i64) -> bool {
        let paused = self.open.as_ref().map(|b| b.is_paused());
        match paused {
            Some(true) => self.resume(now),
            Some(false) => self.pause(now, now, PauseReason::User),
            None => false,
        }
    }

    /// Change the client or work type of the open block without closing it
    /// (fixing a wrong pick). Start time stays the same.
    pub fn relabel(&mut self, client_id: Option<String>, type_id: Option<String>, mode: Option<Mode>, task: Option<String>) -> bool {
        match self.open.as_mut() {
            Some(b) => {
                if let Some(c) = client_id {
                    b.client_id = c;
                }
                if let Some(t) = type_id {
                    b.type_id = t;
                }
                if let Some(m) = mode {
                    b.mode = m;
                }
                if let Some(t) = task {
                    b.task = t;
                }
                true
            }
            None => false,
        }
    }

    /// Run once a second. Applies sleep, lock and idle auto-pauses and reports
    /// the alarm, the drift nudge and the person coming back.
    pub fn tick(&mut self, input: TickInput, cfg: &TickConfig) -> Vec<Event> {
        let mut events = Vec::new();
        let now = input.now;

        // 1. Sleep: the previous tick was long ago. Pause from the last tick.
        if now - input.last_tick_ms > cfg.sleep_gap_ms {
            self.away = true;
            if self.pause(input.last_tick_ms, now, PauseReason::Sleep) {
                events.push(Event::AutoPaused { reason: PauseReason::Sleep });
            }
        }

        // 2. Lock: pause from when input stopped (usually seconds ago).
        if input.locked {
            self.away = true;
            if self.pause(now - input.idle_ms, now, PauseReason::Lock) {
                events.push(Event::AutoPaused { reason: PauseReason::Lock });
            }
        }

        // 3. Idle: threshold depends on the mode. Backdate to when idle began.
        if !input.locked {
            let threshold = match self.open.as_ref().map(|b| b.mode) {
                Some(Mode::Supervising) => cfg.idle_supervising_ms,
                _ => cfg.idle_attended_ms,
            };
            if input.idle_ms >= cfg.idle_attended_ms && self.open.is_none() {
                self.away = true;
            }
            if input.idle_ms >= threshold {
                self.away = true;
                if self.pause(now - input.idle_ms, now, PauseReason::Idle) {
                    events.push(Event::AutoPaused { reason: PauseReason::Idle });
                }
            }
        }

        // 4. Back: fresh input, unlocked, after being away.
        if self.away && !input.locked && input.idle_ms < cfg.active_ms {
            self.away = false;
            let has_block = self.open.is_some();
            // A block paused by hand stays paused, and so does anything else
            // until the person says so: the Returned prompt offers Resume.
            events.push(Event::Returned { has_block });
        }

        // 5. Alarm and drift nudge, only while running.
        if let Some(b) = self.open.as_mut() {
            if !b.is_paused() {
                let elapsed = b.elapsed_ms(now);
                if let Some(p) = b.planned_min {
                    if !b.alarm_fired && elapsed >= min_ms(p as i64) {
                        b.alarm_fired = true;
                        events.push(Event::Alarm);
                    }
                }
                if let Some(d) = cfg.drift_ms {
                    if elapsed - b.nudged_at_elapsed_ms >= d {
                        b.nudged_at_elapsed_ms = elapsed;
                        events.push(Event::Nudge);
                    }
                }
            }
        }

        events
    }
}
