//! One log entry, rendered as a CSV row (what the Friday close reads) and a
//! Markdown line (the human-readable journal).

use chrono::{DateTime, FixedOffset, TimeZone};
use serde::{Deserialize, Serialize};

use crate::taxonomy::Taxonomy;
use crate::tracker::{Closed, Mode, Status};

/// Column order is a contract with every reader. Never reorder; only append.
pub const CSV_HEADER: [&str; 19] = [
    "date", "start_iso", "end_iso", "planned_min", "elapsed_min", "paused_min", "status", "client",
    "client_id", "work_type", "type_id", "project", "billable", "lane", "mode", "task", "source",
    "user", "app_version",
];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LogRecord {
    pub date: String,
    pub start_iso: String,
    pub end_iso: String,
    pub planned_min: String,
    pub elapsed_min: String,
    pub paused_min: String,
    pub status: String,
    pub client: String,
    pub client_id: String,
    pub work_type: String,
    pub type_id: String,
    pub project: String,
    pub billable: String,
    pub lane: String,
    pub mode: String,
    pub task: String,
    pub source: String,
    pub user: String,
    pub app_version: String,
    /// The Markdown journal line for the same entry.
    pub md: String,
}

/// Optional per-entry fields, blank unless switched on in Settings.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Extras {
    pub project: String,
    pub billable: String,
}

pub fn fmt_min(ms: i64) -> String {
    format!("{:.1}", ms as f64 / 60_000.0)
}

fn mmss(ms: i64) -> String {
    let neg = ms < 0;
    let s = ms.abs() / 1000;
    format!("{}{}:{:02}", if neg { "-" } else { "" }, s / 60, s % 60)
}

pub fn to_local<Tz: TimeZone>(ms: i64, tz: &Tz) -> DateTime<FixedOffset> {
    tz.timestamp_millis_opt(ms).single().expect("valid timestamp").fixed_offset()
}

impl LogRecord {
    pub fn from_closed<Tz: TimeZone>(
        c: &Closed,
        tax: &Taxonomy,
        extras: &Extras,
        user: &str,
        version: &str,
        source: &str,
        tz: &Tz,
    ) -> LogRecord {
        let start = to_local(c.start_ms, tz);
        let end = to_local(c.end_ms, tz);
        let client = tax.name_of(&c.client_id);
        let work_type = tax.name_of(&c.type_id);
        // Lane rolls up from the client first, then the work type.
        let lane = tax
            .lane_of(&c.client_id)
            .or_else(|| tax.lane_of(&c.type_id))
            .unwrap_or_default();
        let planned = c.planned_min.map(|p| p.to_string()).unwrap_or_default();
        let task = sanitize_task(&c.task);

        let check = if c.status == Status::Abandoned { "[ ]" } else { "[x]" };
        let plan_txt = match c.planned_min {
            Some(p) => format!("{p} min planned"),
            None => "no plan".to_string(),
        };
        let md = format!(
            "- {check} {} | {plan_txt}, {} elapsed, {} min paused | {client} / {work_type} | {} | \"{}\" | {}",
            start.format("%Y-%m-%d %H:%M"),
            mmss(c.elapsed_ms),
            (c.paused_ms as f64 / 60_000.0).round() as i64,
            c.mode.as_str(),
            task.replace('"', "'"),
            c.status.as_str()
        );

        LogRecord {
            date: start.format("%Y-%m-%d").to_string(),
            start_iso: start.to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
            end_iso: end.to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
            planned_min: planned,
            elapsed_min: fmt_min(c.elapsed_ms),
            paused_min: fmt_min(c.paused_ms),
            status: c.status.as_str().to_string(),
            client,
            client_id: c.client_id.clone(),
            work_type,
            type_id: c.type_id.clone(),
            project: extras.project.clone(),
            billable: extras.billable.clone(),
            lane,
            mode: c.mode.as_str().to_string(),
            task,
            source: source.to_string(),
            user: user.to_string(),
            app_version: version.to_string(),
            md,
        }
    }

    pub fn csv_fields(&self) -> [&str; 19] {
        [
            &self.date, &self.start_iso, &self.end_iso, &self.planned_min, &self.elapsed_min,
            &self.paused_min, &self.status, &self.client, &self.client_id, &self.work_type,
            &self.type_id, &self.project, &self.billable, &self.lane, &self.mode, &self.task,
            &self.source, &self.user, &self.app_version,
        ]
    }
}

/// Task labels are single-line and at most 40 characters.
pub fn sanitize_task(t: &str) -> String {
    let one_line: String = t.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    one_line.trim().chars().take(40).collect()
}

/// A retro entry: time done away from the timer, or a correction (negative minutes).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RetroSpec {
    pub client_id: String,
    pub type_id: String,
    pub mode: Mode,
    #[serde(default)]
    pub task: String,
    pub start_ms: i64,
    /// Negative for a correction that takes time off.
    pub minutes: i64,
}

impl RetroSpec {
    pub fn to_closed(&self) -> Closed {
        let dur = crate::min_ms(self.minutes);
        Closed {
            client_id: self.client_id.clone(),
            type_id: self.type_id.clone(),
            mode: self.mode,
            task: self.task.clone(),
            planned_min: None,
            start_ms: self.start_ms,
            end_ms: self.start_ms + dur.max(0),
            elapsed_ms: dur,
            paused_ms: 0,
            status: Status::Retro,
        }
    }
}
