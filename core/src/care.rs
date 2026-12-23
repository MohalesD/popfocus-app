//! Breaks: gentle health reminders, each off until turned on.
//!
//! Started from Recruiter OS (R-88 "gentle reminders": breathe, a 5-minute walk,
//! look away, quiet hours soon). Recruiter OS can only guess from the clock.
//! PopFocus knows when hands are on the keyboard, so these count real time at
//! the screen, and a real break (5 idle minutes, a lock or sleep) resets the
//! ones it already took care of.

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

use crate::min_ms;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Reminder {
    LookAway,
    Stretch,
    Walk,
    Water,
    Breathe,
    WrapUp,
}

/// What the person switched on. `None` means off. Everything starts off.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct CarePlan {
    pub look_away_min: Option<u32>,
    pub stretch_min: Option<u32>,
    pub walk_min: Option<u32>,
    pub water_min: Option<u32>,
    pub breathe_min: Option<u32>,
    /// Minute of the day (0 to 1439) for "wrap up what's open".
    pub wrap_up_at: Option<u32>,
    /// No reminders inside quiet hours. May cross midnight; equal ends mean none.
    pub quiet_start: u32,
    pub quiet_end: u32,
    /// Wait while another app is using the microphone.
    pub hold_on_calls: bool,
}

impl Default for CarePlan {
    fn default() -> Self {
        CarePlan {
            look_away_min: None,
            stretch_min: None,
            walk_min: None,
            water_min: None,
            breathe_min: None,
            wrap_up_at: None,
            quiet_start: 21 * 60,
            quiet_end: 7 * 60,
            hold_on_calls: true,
        }
    }
}

impl CarePlan {
    pub fn validate(&self) -> Result<(), String> {
        for m in [self.look_away_min, self.stretch_min, self.walk_min, self.water_min, self.breathe_min].into_iter().flatten() {
            if !(10..=480).contains(&m) {
                return Err("Reminders run every 10 to 480 minutes.".into());
            }
        }
        for t in [self.wrap_up_at.unwrap_or(0), self.quiet_start, self.quiet_end] {
            if t > 1439 {
                return Err("Pick a time of day.".into());
            }
        }
        Ok(())
    }

    fn every(&self, r: Reminder) -> Option<u32> {
        match r {
            Reminder::LookAway => self.look_away_min,
            Reminder::Stretch => self.stretch_min,
            Reminder::Walk => self.walk_min,
            Reminder::Water => self.water_min,
            Reminder::Breathe => self.breathe_min,
            Reminder::WrapUp => None,
        }
    }

    pub fn is_quiet(&self, minute: u32) -> bool {
        let (s, e) = (self.quiet_start, self.quiet_end);
        if s == e {
            false
        } else if s < e {
            minute >= s && minute < e
        } else {
            minute >= s || minute < e
        }
    }
}

/// When two are due together the bigger break wins; it covers the smaller one.
const ORDER: [Reminder; 5] = [Reminder::Walk, Reminder::Stretch, Reminder::Breathe, Reminder::Water, Reminder::LookAway];
/// Two reminders never come closer together than this.
const MIN_GAP_MS: i64 = min_ms(10);
/// Away this long counts as a real break.
const BREAK_MS: i64 = min_ms(5);
/// Input within this window counts as being at the screen.
const ACTIVE_MS: i64 = 60_000;

#[derive(Clone, Debug, Default)]
pub struct Care {
    /// Screen time since each reminder last fired, in `ORDER`.
    since_ms: [i64; 5],
    last_shown_ms: Option<i64>,
    wrapped_on: Option<NaiveDate>,
}

pub struct CareInput {
    pub now: i64,
    pub last_tick_ms: i64,
    pub idle_ms: i64,
    pub locked: bool,
    pub today: NaiveDate,
    pub minute_of_day: u32,
    /// On a call: keep counting, but wait to ask until it ends.
    pub hold: bool,
}

fn slot(r: Reminder) -> Option<usize> {
    ORDER.iter().position(|o| *o == r)
}

impl Care {
    fn reset(&mut self, r: Reminder) {
        if let Some(i) = slot(r) {
            self.since_ms[i] = 0;
        }
    }

    /// Run once a second. Returns at most one reminder.
    pub fn tick(&mut self, input: &CareInput, plan: &CarePlan) -> Option<Reminder> {
        let dt = input.now - input.last_tick_ms;
        let slept = dt > 90_000;
        if input.locked || slept || input.idle_ms >= BREAK_MS {
            // They stepped away: eyes, legs and back all got their break.
            for r in [Reminder::LookAway, Reminder::Stretch, Reminder::Walk] {
                self.reset(r);
            }
            return None;
        }
        if input.idle_ms >= ACTIVE_MS {
            return None;
        }
        for (i, r) in ORDER.iter().enumerate() {
            // Off means no head start when it's switched on later.
            self.since_ms[i] = if plan.every(*r).is_some() { self.since_ms[i] + dt.max(0) } else { 0 };
        }
        if input.hold || plan.is_quiet(input.minute_of_day) || self.last_shown_ms.is_some_and(|t| input.now - t < MIN_GAP_MS) {
            return None;
        }
        if let Some(at) = plan.wrap_up_at {
            let m = input.minute_of_day;
            if m >= at && m < at + 60 && self.wrapped_on != Some(input.today) {
                self.wrapped_on = Some(input.today);
                self.last_shown_ms = Some(input.now);
                return Some(Reminder::WrapUp);
            }
        }
        for (i, r) in ORDER.iter().enumerate() {
            let Some(every) = plan.every(*r) else { continue };
            if self.since_ms[i] >= min_ms(every as i64) {
                self.reset(*r);
                if matches!(r, Reminder::Walk | Reminder::Stretch | Reminder::Breathe) {
                    self.reset(Reminder::LookAway);
                }
                if *r == Reminder::Walk {
                    self.reset(Reminder::Stretch);
                }
                self.last_shown_ms = Some(input.now);
                return Some(*r);
            }
        }
        None
    }

    /// "Later": bring it back after ten more minutes at the screen.
    pub fn snooze(&mut self, r: Reminder, plan: &CarePlan) {
        if let (Some(i), Some(every)) = (slot(r), plan.every(r)) {
            self.since_ms[i] = (min_ms(every as i64) - min_ms(10)).max(0);
        }
        if r == Reminder::WrapUp {
            self.wrapped_on = None; // the 10 minute gap spaces it
        }
    }
}
