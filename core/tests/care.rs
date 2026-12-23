use chrono::NaiveDate;
use popfocus_core::care::{Care, CareInput, CarePlan, Reminder};

const NOON: u32 = 12 * 60;

struct Sim {
    care: Care,
    now: i64,
    minute: u32,
    hold: bool,
}
impl Sim {
    fn new() -> Self {
        Sim { care: Care::default(), now: 1_000_000_000, minute: NOON, hold: false }
    }
    /// Run `mins` minutes of one-second ticks; returns (minute offset, reminder).
    fn run(&mut self, mins: i64, idle_ms: i64, locked: bool, plan: &CarePlan) -> Vec<(i64, Reminder)> {
        let mut out = vec![];
        for s in 1..=mins * 60 {
            let last = self.now;
            self.now += 1000;
            let input = CareInput {
                now: self.now,
                last_tick_ms: last,
                idle_ms,
                locked,
                today: NaiveDate::from_ymd_opt(2026, 12, 21).unwrap(),
                minute_of_day: (self.minute + (s / 60) as u32) % 1440,
                hold: self.hold,
            };
            if let Some(r) = self.care.tick(&input, plan) {
                out.push((s / 60, r));
            }
        }
        self.minute = (self.minute + mins as u32) % 1440;
        out
    }
}

#[test]
fn everything_is_off_until_turned_on() {
    assert!(Sim::new().run(600, 0, false, &CarePlan::default()).is_empty());
}

#[test]
fn look_away_counts_screen_time() {
    let plan = CarePlan { look_away_min: Some(20), ..Default::default() };
    assert_eq!(Sim::new().run(61, 0, false, &plan), vec![(20, Reminder::LookAway), (40, Reminder::LookAway), (60, Reminder::LookAway)]);
}

#[test]
fn a_real_break_resets_eyes_and_legs_but_not_water() {
    let plan = CarePlan { look_away_min: Some(20), water_min: Some(60), ..Default::default() };
    let mut s = Sim::new();
    s.run(19, 0, false, &plan);
    s.run(6, 6 * 60_000, false, &plan);
    assert!(s.run(19, 0, false, &plan).is_empty());
    let mut s = Sim::new();
    let only_water = CarePlan { water_min: Some(60), ..Default::default() };
    s.run(50, 0, false, &only_water);
    s.run(6, 0, true, &only_water);
    assert_eq!(s.run(11, 0, false, &only_water), vec![(10, Reminder::Water)]);
}

#[test]
fn the_bigger_break_wins_and_covers_the_smaller() {
    let plan = CarePlan { look_away_min: Some(30), walk_min: Some(60), stretch_min: Some(60), ..Default::default() };
    let got = Sim::new().run(89, 0, false, &plan);
    assert_eq!(got, vec![(30, Reminder::LookAway), (60, Reminder::Walk)]);
}

#[test]
fn never_two_within_ten_minutes() {
    let plan = CarePlan { look_away_min: Some(10), water_min: Some(15), breathe_min: Some(12), ..Default::default() };
    let got = Sim::new().run(240, 0, false, &plan);
    assert!(got.len() > 5);
    assert!(got.windows(2).all(|w| w[1].0 - w[0].0 >= 10));
}

#[test]
fn quiet_hours_hold_reminders_and_cross_midnight() {
    let plan = CarePlan { look_away_min: Some(20), ..Default::default() };
    let mut s = Sim::new();
    s.minute = 21 * 60 + 5;
    assert!(s.run(300, 0, false, &plan).is_empty());
    assert!(plan.is_quiet(23 * 60) && plan.is_quiet(60) && !plan.is_quiet(NOON));
}

#[test]
fn wrap_up_comes_once_and_later_brings_it_back() {
    let plan = CarePlan { wrap_up_at: Some(17 * 60), ..Default::default() };
    let mut s = Sim::new();
    s.minute = 16 * 60 + 50;
    assert_eq!(s.run(20, 0, false, &plan), vec![(10, Reminder::WrapUp)]);
    s.care.snooze(Reminder::WrapUp, &plan);
    assert_eq!(s.run(40, 0, false, &plan).len(), 1);
}

#[test]
fn later_comes_back_in_ten_minutes() {
    let plan = CarePlan { water_min: Some(60), ..Default::default() };
    let mut s = Sim::new();
    s.run(60, 0, false, &plan);
    s.care.snooze(Reminder::Water, &plan);
    assert_eq!(s.run(12, 0, false, &plan), vec![(10, Reminder::Water)]);
}

#[test]
fn bad_plans_are_refused() {
    assert!(CarePlan { water_min: Some(3), ..Default::default() }.validate().is_err());
    assert!(CarePlan { quiet_start: 2000, ..Default::default() }.validate().is_err());
    assert!(CarePlan::default().validate().is_ok());
}

#[test]
fn a_call_holds_the_reminder_until_it_ends() {
    let plan = CarePlan { look_away_min: Some(20), ..Default::default() };
    let mut s = Sim::new();
    s.hold = true;
    assert!(s.run(45, 0, false, &plan).is_empty());
    s.hold = false;
    assert_eq!(s.run(2, 0, false, &plan).len(), 1);
}
