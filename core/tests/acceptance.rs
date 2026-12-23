//! Spec acceptance tests that don't need Windows. Numbers refer to spec v4,
//! section 13 and section 17 (docs/SPEC.md).

use chrono::{FixedOffset, NaiveDate, TimeZone};
use popfocus_core::logger::{Logger, LogOutcome, CSV_NAME};
use popfocus_core::record::{Extras, LogRecord, RetroSpec};
use popfocus_core::taxonomy::Kind;
use popfocus_core::totals;
use popfocus_core::*;

const T0: i64 = 1_763_734_504_000; // 2025-11-21T14:15:04Z = 09:15:04 -05:00
fn ny() -> FixedOffset {
    FixedOffset::west_opt(5 * 3600).unwrap()
}

fn setup() -> (tempfile::TempDir, Logger, Taxonomy, String, String) {
    let dir = tempfile::tempdir().unwrap();
    let log = Logger::new(dir.path().join("logs"), dir.path().join("state").join("pending.jsonl"));
    std::fs::create_dir_all(&log.folder).unwrap();
    let mut tax = Taxonomy::starter();
    let c = tax.add(Kind::Client, "MARLOW", 0).unwrap();
    let t = tax.add(Kind::Type, "Retainer", 0).unwrap();
    (dir, log, tax, c, t)
}

fn spec(c: &str, t: &str, mode: Mode, planned: Option<u32>) -> StartSpec {
    StartSpec { client_id: c.into(), type_id: t.into(), mode, task: String::new(), planned_min: planned }
}

fn rec(c: &Closed, tax: &Taxonomy) -> LogRecord {
    LogRecord::from_closed(c, tax, &Extras::default(), "Mo", "0.1.0", "timer", &ny())
}

fn tick(now: i64, idle_ms: i64, locked: bool, last: i64) -> TickInput {
    TickInput { now, idle_ms, locked, last_tick_ms: last }
}

fn rows(log: &Logger) -> Vec<csv::StringRecord> {
    let mut r = csv::Reader::from_path(log.folder.join(CSV_NAME)).unwrap();
    r.records().map(|x| x.unwrap()).collect()
}

#[test]
fn t01_one_minute_block_writes_matching_csv_and_md() {
    let (_d, log, tax, c, t) = setup();
    let mut tr = Tracker::default();
    tr.start(spec(&c, &t, Mode::Attended, Some(1)), T0);
    let closed = tr.stop(T0 + 60_000).unwrap();
    assert_eq!(closed.status, Status::Completed);
    let r = rec(&closed, &tax);
    assert!(matches!(log.log(r), LogOutcome::Written));
    let rs = rows(&log);
    assert_eq!(rs.len(), 1);
    assert_eq!(&rs[0][1], "2025-11-21T09:15:04-05:00");
    assert_eq!(&rs[0][2], "2025-11-21T09:16:04-05:00");
    assert_eq!(&rs[0][4], "1.0");
    let md = std::fs::read_to_string(log.md_path()).unwrap();
    assert!(md.contains("- [x] 2025-11-21 09:15 | 1 min planned, 1:00 elapsed, 0 min paused | MARLOW / Retainer | attended"));
    let header = std::fs::read_to_string(log.csv_path()).unwrap();
    assert!(header.starts_with("date,start_iso,end_iso,planned_min,elapsed_min,paused_min,status,client,client_id,work_type,type_id,project,billable,lane,mode,task,source,user,app_version\r\n"));
}

#[test]
fn t02_sleep_pauses_and_is_excluded_from_elapsed() {
    let (_d, _log, _tax, c, t) = setup();
    let mut tr = Tracker::default();
    let cfg = TickConfig::default();
    tr.start(spec(&c, &t, Mode::Attended, None), T0);
    let before = T0 + 10 * 60_000;
    tr.tick(tick(before, 0, false, before - 1000), &cfg);
    // Machine sleeps 3 minutes: next tick arrives 3 min later.
    let after = before + 3 * 60_000;
    let ev = tr.tick(tick(after, 0, false, before), &cfg);
    assert!(ev.contains(&Event::AutoPaused { reason: PauseReason::Sleep }));
    assert!(ev.contains(&Event::Returned { has_block: true }));
    tr.resume(after);
    let closed = tr.stop(after + 60_000).unwrap();
    assert!(closed.paused_ms >= 3 * 60_000);
    assert_eq!(closed.elapsed_ms, 11 * 60_000);
}

#[test]
fn t03_attended_idle_pauses_backdated_to_when_idle_began() {
    let (_d, _log, _tax, c, t) = setup();
    let mut tr = Tracker::default();
    let cfg = TickConfig::default();
    tr.start(spec(&c, &t, Mode::Attended, None), T0);
    let last_input = T0 + 20 * 60_000;
    let at5 = last_input + 5 * 60_000;
    let ev = tr.tick(tick(at5, 5 * 60_000, false, at5 - 1000), &cfg);
    assert_eq!(ev, vec![Event::AutoPaused { reason: PauseReason::Idle }]);
    assert_eq!(tr.open.as_ref().unwrap().paused_since, Some(last_input));
    // Still away at 6 min: nothing new.
    assert!(tr.tick(tick(at5 + 60_000, 6 * 60_000, false, at5 + 59_000), &cfg).is_empty());
    assert_eq!(tr.open.as_ref().unwrap().elapsed_ms(at5 + 60_000), 20 * 60_000);
}

#[test]
fn t04_supervising_six_minutes_idle_keeps_running() {
    let (_d, _log, _tax, c, t) = setup();
    let mut tr = Tracker::default();
    let cfg = TickConfig::default();
    tr.start(spec(&c, &t, Mode::Supervising, None), T0);
    let now = T0 + 30 * 60_000;
    let ev = tr.tick(tick(now, 6 * 60_000, false, now - 1000), &cfg);
    assert!(ev.is_empty());
    assert!(!tr.open.as_ref().unwrap().is_paused());
    // 20 minutes idle does pause.
    let ev = tr.tick(tick(now + 14 * 60_000, 20 * 60_000, false, now + 14 * 60_000 - 1000), &cfg);
    assert_eq!(ev, vec![Event::AutoPaused { reason: PauseReason::Idle }]);
}

#[test]
fn t05_past_plan_logs_overtime_and_alarm_fires_once() {
    let (_d, _log, _tax, c, t) = setup();
    let mut tr = Tracker::default();
    let cfg = TickConfig { drift_ms: None, ..TickConfig::default() };
    tr.start(spec(&c, &t, Mode::Attended, Some(25)), T0);
    let at = T0 + 25 * 60_000;
    assert_eq!(tr.tick(tick(at, 0, false, at - 1000), &cfg), vec![Event::Alarm]);
    assert!(tr.tick(tick(at + 1000, 0, false, at), &cfg).is_empty());
    let closed = tr.stop(T0 + 29 * 60_000).unwrap();
    assert_eq!(closed.status, Status::Overtime);
    assert_eq!(closed.elapsed_ms, 29 * 60_000);
    // Within a minute of plan is still completed.
    tr.start(spec(&c, &t, Mode::Attended, Some(25)), T0);
    assert_eq!(tr.stop(T0 + 25 * 60_000 + 30_000).unwrap().status, Status::Completed);
}

#[test]
fn t06_comma_and_quote_round_trip() {
    let (_d, log, tax, c, t) = setup();
    let mut tr = Tracker::default();
    let mut s = spec(&c, &t, Mode::Attended, None);
    s.task = "Memo, \"Fields\" v2".into();
    tr.start(s, T0);
    let closed = tr.stop(T0 + 120_000).unwrap();
    log.log(rec(&closed, &tax));
    let rs = rows(&log);
    assert_eq!(&rs[0][15], "Memo, \"Fields\" v2");
    assert_eq!(rs[0].len(), 19);
}

#[test]
fn t07_retro_is_tagged_and_counted() {
    let (_d, log, tax, c, t) = setup();
    let r = RetroSpec { client_id: c.clone(), type_id: t.clone(), mode: Mode::Attended, task: "call".into(), start_ms: T0, minutes: 45 };
    let lr = LogRecord::from_closed(&r.to_closed(), &tax, &Extras::default(), "Mo", "0.1.0", "retro", &ny());
    assert_eq!(lr.status, "retro");
    log.log(lr);
    let rs = rows(&log);
    assert_eq!(&rs[0][16], "retro");
    let tot = totals::compute(&log.csv_path(), &tax, NaiveDate::from_ymd_opt(2025, 11, 21).unwrap()).unwrap();
    assert_eq!(tot.today_min, 45.0);
    assert_eq!(tot.week_retro_min, 45.0);
}

#[test]
fn t08_excluded_minutes_never_count_toward_plan() {
    let (_d, log, tax, c, t) = setup();
    let personal = tax.list(Kind::Client).into_iter().find(|i| i.name == "Personal").unwrap().id.clone();
    let mut tr = Tracker::default();
    tr.start(spec(&personal, &t, Mode::Attended, None), T0);
    log.log(rec(&tr.stop(T0 + 30 * 60_000).unwrap(), &tax));
    tr.start(spec(&c, &t, Mode::Attended, None), T0 + 31 * 60_000);
    log.log(rec(&tr.stop(T0 + 61 * 60_000).unwrap(), &tax));
    let tot = totals::compute(&log.csv_path(), &tax, NaiveDate::from_ymd_opt(2025, 11, 21).unwrap()).unwrap();
    assert_eq!(tot.week_min, 30.0);
    assert_eq!(tot.week_excluded_min, 30.0);
    assert_eq!(tot.week_by_client, vec![("MARLOW".to_string(), 30.0)]);
}

#[test]
fn t10_missing_folder_queues_instead_of_crashing_then_flushes() {
    let (_d, log, tax, c, t) = setup();
    std::fs::remove_dir_all(&log.folder).unwrap();
    let mut tr = Tracker::default();
    tr.start(spec(&c, &t, Mode::Attended, None), T0);
    let out = log.log(rec(&tr.stop(T0 + 60_000).unwrap(), &tax));
    assert!(matches!(out, LogOutcome::Queued(_)));
    assert_eq!(log.pending().len(), 1);
    std::fs::create_dir_all(&log.folder).unwrap();
    assert_eq!(log.flush_pending().unwrap(), 1);
    assert_eq!(rows(&log).len(), 1);
    assert!(log.pending().is_empty());
}

#[test]
fn t11_two_blocks_ending_in_the_same_second_both_land() {
    let (_d, log, tax, c, t) = setup();
    let mut tr = Tracker::default();
    tr.start(spec(&c, &t, Mode::Attended, None), T0);
    let a = tr.stop(T0 + 60_000).unwrap();
    tr.start(spec(&c, &t, Mode::Supervising, None), T0);
    let b = tr.stop(T0 + 60_000).unwrap();
    log.log(rec(&a, &tax));
    log.log(rec(&b, &tax));
    assert_eq!(rows(&log).len(), 2);
}

#[test]
fn t12_new_client_gets_stable_id_that_survives_a_reload() {
    let (d, _log, mut tax, _c, _t) = setup();
    let id = tax.add(Kind::Client, "Green Heron", 5).unwrap();
    assert_eq!(id, "green-heron");
    let p = d.path().join("taxonomy.json");
    std::fs::write(&p, serde_json::to_string(&tax).unwrap()).unwrap();
    let back: Taxonomy = serde_json::from_str(&std::fs::read_to_string(&p).unwrap()).unwrap();
    assert!(back.is_active("green-heron", Kind::Client));
    assert_eq!(tax.list(Kind::Client)[0].id, "green-heron"); // most recent first
}

#[test]
fn t13_rename_keeps_old_rows_grouped() {
    let (_d, log, mut tax, c, t) = setup();
    let mut tr = Tracker::default();
    tr.start(spec(&c, &t, Mode::Attended, None), T0);
    log.log(rec(&tr.stop(T0 + 60 * 60_000).unwrap(), &tax));
    tax.rename(&c, "Marlow Group").unwrap();
    tr.start(spec(&c, &t, Mode::Attended, None), T0 + 61 * 60_000);
    log.log(rec(&tr.stop(T0 + 91 * 60_000).unwrap(), &tax));
    let tot = totals::compute(&log.csv_path(), &tax, NaiveDate::from_ymd_opt(2025, 11, 21).unwrap()).unwrap();
    assert_eq!(tot.week_by_client, vec![("Marlow Group".to_string(), 90.0)]);
    assert_eq!(tax.get(&c).unwrap().aliases, vec!["MARLOW".to_string()]);
}

#[test]
fn t14_user_column_and_column_order() {
    let (_d, _log, tax, c, t) = setup();
    let mut tr = Tracker::default();
    tr.start(spec(&c, &t, Mode::Attended, None), T0);
    let closed = tr.stop(T0 + 60_000).unwrap();
    let a = LogRecord::from_closed(&closed, &tax, &Extras::default(), "Mo", "0.1.0", "timer", &ny());
    let b = LogRecord::from_closed(&closed, &tax, &Extras::default(), "Devon", "0.1.0", "timer", &ny());
    assert_eq!(a.csv_fields()[17], "Mo");
    assert_eq!(b.csv_fields()[17], "Devon");
    assert_eq!(a.csv_fields().len(), CSV_HEADER.len());
}

#[test]
fn s17_switch_writes_one_closed_row_and_opens_next_with_no_gap() {
    let (_d, _log, mut tax, c, t) = setup();
    let other = tax.add(Kind::Client, "Green Heron", 1).unwrap();
    let mut tr = Tracker::default();
    tr.start(spec(&c, &t, Mode::Attended, None), T0);
    let sw = T0 + 17 * 60_000;
    let closed = tr.start(spec(&other, &t, Mode::Attended, None), sw).unwrap();
    assert_eq!(closed.status, Status::Switched);
    assert_eq!(closed.end_ms, sw);
    let open = tr.open.as_ref().unwrap();
    assert_eq!(open.started_ms, sw);
    assert_eq!(open.client_id, other);
}

#[test]
fn s17_wake_with_no_block_asks_what_you_are_on() {
    let mut tr = Tracker::default();
    let cfg = TickConfig::default();
    tr.tick(tick(T0, 10 * 60_000, true, T0 - 1000), &cfg);
    let ev = tr.tick(tick(T0 + 1000, 0, false, T0), &cfg);
    assert_eq!(ev, vec![Event::Returned { has_block: false }]);
}

#[test]
fn s17_drift_nudge_every_n_working_minutes() {
    let (_d, _log, _tax, c, t) = setup();
    let mut tr = Tracker::default();
    let cfg = TickConfig { drift_ms: Some(50 * 60_000), ..TickConfig::default() };
    tr.start(spec(&c, &t, Mode::Supervising, None), T0);
    let n = T0 + 50 * 60_000;
    assert_eq!(tr.tick(tick(n, 0, false, n - 1000), &cfg), vec![Event::Nudge]);
    assert!(tr.tick(tick(n + 1000, 0, false, n), &cfg).is_empty());
    let n2 = T0 + 100 * 60_000;
    assert_eq!(tr.tick(tick(n2, 0, false, n2 - 1000), &cfg), vec![Event::Nudge]);
}

#[test]
fn paused_block_closes_at_pause_start_not_hours_later() {
    let (_d, _log, _tax, c, t) = setup();
    let mut tr = Tracker::default();
    tr.start(spec(&c, &t, Mode::Attended, None), T0);
    tr.pause(T0 + 60 * 60_000, T0 + 60 * 60_000, PauseReason::Idle);
    let closed = tr.stop(T0 + 15 * 3_600_000).unwrap();
    assert_eq!(closed.end_ms, T0 + 60 * 60_000);
    assert_eq!(closed.elapsed_ms, 60 * 60_000);
}

#[test]
fn negative_retro_correction_subtracts() {
    let (_d, log, tax, c, t) = setup();
    for m in [60, -15] {
        let r = RetroSpec { client_id: c.clone(), type_id: t.clone(), mode: Mode::Attended, task: String::new(), start_ms: T0, minutes: m };
        log.log(LogRecord::from_closed(&r.to_closed(), &tax, &Extras::default(), "Mo", "0.1.0", "retro", &ny()));
    }
    let tot = totals::compute(&log.csv_path(), &tax, NaiveDate::from_ymd_opt(2025, 11, 21).unwrap()).unwrap();
    assert_eq!(tot.today_min, 45.0);
}

#[test]
fn week_runs_monday_to_sunday() {
    let fri = NaiveDate::from_ymd_opt(2025, 11, 21).unwrap();
    assert_eq!(totals::week_start(fri), NaiveDate::from_ymd_opt(2025, 11, 17).unwrap());
    let sun = NaiveDate::from_ymd_opt(2025, 11, 23).unwrap();
    assert_eq!(totals::week_start(sun), NaiveDate::from_ymd_opt(2025, 11, 17).unwrap());
    let _ = ny().with_ymd_and_hms(2025, 11, 21, 0, 0, 0);
}

#[test]
fn example_preset_imports_with_exclusions() {
    let preset: Taxonomy = serde_json::from_str(include_str!("../../presets/example.json")).unwrap();
    let mut tax = Taxonomy::starter();
    let added = tax.import(&preset, 10);
    assert_eq!(added, 6); // Personal, Admin and Learning are already in the starter list
    assert!(tax.is_active("green-heron", Kind::Client));
    assert!(tax.is_excluded("learning"));
    assert!(tax.is_excluded("personal"));
}
