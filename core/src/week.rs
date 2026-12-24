//! Reading the log back: rows, sums and the untracked gaps between them.

use std::collections::BTreeMap;
use std::path::Path;

use chrono::{DateTime, Datelike, FixedOffset, NaiveDate, Weekday};
use serde::Serialize;

use crate::taxonomy::{Item, Kind, Taxonomy};

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Row {
    pub date: NaiveDate,
    pub start: DateTime<FixedOffset>,
    pub end: DateTime<FixedOffset>,
    pub minutes: f64,
    pub client_id: String,
    pub client: String,
    pub type_id: String,
    pub work_type: String,
    pub mode: String,
    pub status: String,
    pub source: String,
    pub task: String,
}

/// Every readable row. A missing file is an empty log; a damaged row is skipped.
pub fn read_rows(csv_path: &Path, tax: &Taxonomy) -> Result<Vec<Row>, String> {
    let mut rdr = match csv::Reader::from_path(csv_path) {
        Ok(r) => r,
        Err(e) => {
            if let csv::ErrorKind::Io(io) = e.kind() {
                if io.kind() == std::io::ErrorKind::NotFound {
                    return Ok(vec![]);
                }
            }
            return Err(e.to_string());
        }
    };
    let head = rdr.headers().map_err(|e| e.to_string())?.clone();
    let mut out = vec![];
    for rec in rdr.records().flatten() {
        let get = |n: &str| head.iter().position(|h| h == n).and_then(|i| rec.get(i)).unwrap_or("").to_string();
        let (Ok(date), Ok(start), Ok(end), Ok(minutes)) = (
            NaiveDate::parse_from_str(&get("date"), "%Y-%m-%d"),
            DateTime::parse_from_rfc3339(&get("start_iso")),
            DateTime::parse_from_rfc3339(&get("end_iso")),
            get("elapsed_min").trim().parse::<f64>(),
        ) else {
            continue;
        };
        let name = |id: &str, was: String| tax.get(id).map(|i| i.name.clone()).unwrap_or(was);
        let (client_id, type_id) = (get("client_id"), get("type_id"));
        out.push(Row {
            date,
            start,
            end,
            minutes,
            client: name(&client_id, get("client")),
            work_type: name(&type_id, get("work_type")),
            client_id,
            type_id,
            mode: get("mode"),
            status: get("status"),
            source: get("source"),
            task: get("task"),
        });
    }
    Ok(out)
}

/// Clients and work types the log mentions and the list has lost, added back
/// under their old ids so past hours still belong to them. Returns how many.
pub fn rebuild(tax: &mut Taxonomy, rows: &[Row]) -> usize {
    let before = tax.items.len();
    // Newest first, so a renamed client comes back under its latest name.
    for r in rows.iter().rev() {
        for (kind, id, name) in [(Kind::Client, &r.client_id, &r.client), (Kind::Type, &r.type_id, &r.work_type)] {
            let taken = tax.items.iter().any(|i| &i.id == id || (i.kind == kind && i.name.eq_ignore_ascii_case(name)));
            if id.is_empty() || name.trim().is_empty() || taken {
                continue;
            }
            tax.items.push(Item {
                id: id.clone(),
                kind,
                name: name.clone(),
                archived: false,
                excluded: false,
                lane: None,
                aliases: vec![],
                last_used: r.end.timestamp_millis(),
            });
        }
    }
    tax.items.len() - before
}

/// The client, type and mode sets used most in the log's last 60 days, for quick tickets.
pub fn usual_pairs(rows: &[Row], n: usize) -> Vec<(String, String, String)> {
    let Some(last) = rows.iter().map(|r| r.date).max() else { return vec![] };
    let mut m: BTreeMap<(String, String), (f64, String)> = BTreeMap::new();
    for r in rows.iter().filter(|r| (last - r.date).num_days() <= 60 && !r.client_id.is_empty() && !r.type_id.is_empty()) {
        let e = m.entry((r.client_id.clone(), r.type_id.clone())).or_default();
        e.0 += r.minutes;
        e.1 = r.mode.clone();
    }
    let mut v: Vec<_> = m.into_iter().collect();
    v.sort_by(|a, b| b.1 .0.total_cmp(&a.1 .0));
    v.into_iter().take(n).map(|((c, t), (_, mode))| (c, t, mode)).collect()
}

/// Minutes per key, largest first. Rows marked "don't count" are left out.
pub fn sum_by(rows: &[Row], tax: &Taxonomy, key: impl Fn(&Row) -> String) -> Vec<(String, f64)> {
    let mut m: BTreeMap<String, f64> = BTreeMap::new();
    for r in rows.iter().filter(|r| counts(r, tax)) {
        *m.entry(key(r)).or_default() += r.minutes;
    }
    let mut v: Vec<_> = m.into_iter().filter(|(_, x)| x.abs() > 0.05).collect();
    v.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    v
}

pub fn counts(r: &Row, tax: &Taxonomy) -> bool {
    !tax.is_excluded(&r.client_id) && !tax.is_excluded(&r.type_id)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Gap {
    pub start_ms: i64,
    pub minutes: i64,
}

/// Untracked stretches between two logged blocks on the same weekday, 20
/// minutes to 4 hours long. Before the first block and after the last one is
/// never guessed at: PopFocus doesn't know when a day starts or ends.
pub fn gaps(rows: &[Row], from: NaiveDate, to: NaiveDate, dismissed: &[i64]) -> Vec<Gap> {
    let mut days: BTreeMap<NaiveDate, Vec<(i64, i64)>> = BTreeMap::new();
    for r in rows.iter().filter(|r| r.date >= from && r.date <= to && r.end > r.start) {
        if !matches!(r.date.weekday(), Weekday::Sat | Weekday::Sun) {
            days.entry(r.date).or_default().push((r.start.timestamp_millis(), r.end.timestamp_millis()));
        }
    }
    let mut out = vec![];
    for (_, mut spans) in days {
        spans.sort();
        let mut reach = spans[0].1;
        for (s, e) in spans {
            let min = (s - reach) / 60_000;
            if (20..=240).contains(&min) && !dismissed.contains(&reach) {
                out.push(Gap { start_ms: reach, minutes: min });
            }
            reach = reach.max(e);
        }
    }
    out
}
