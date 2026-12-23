//! Totals for the tray and the window, computed from the CSV itself so every
//! view agrees with what the Friday close will read.

use std::collections::BTreeMap;
use std::path::Path;

use chrono::{Datelike, Duration, NaiveDate};
use serde::Serialize;

use crate::taxonomy::Taxonomy;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Totals {
    pub today_min: f64,
    pub week_min: f64,
    /// (display name, minutes), largest first. Excluded items left out.
    pub today_by_client: Vec<(String, f64)>,
    pub week_by_client: Vec<(String, f64)>,
    pub week_by_type: Vec<(String, f64)>,
    pub week_retro_min: f64,
    pub week_supervising_min: f64,
    /// Minutes logged to excluded clients or types this week (shown, not counted).
    pub week_excluded_min: f64,
}

/// Monday of the week containing `d`.
pub fn week_start(d: NaiveDate) -> NaiveDate {
    d - Duration::days(d.weekday().num_days_from_monday() as i64)
}

fn sorted(m: BTreeMap<String, f64>) -> Vec<(String, f64)> {
    let mut v: Vec<_> = m.into_iter().filter(|(_, x)| x.abs() > 0.05).collect();
    v.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal).then(a.0.cmp(&b.0)));
    v
}

pub fn compute(csv_path: &Path, tax: &Taxonomy, today: NaiveDate) -> Result<Totals, String> {
    let mut t = Totals::default();
    let mut rdr = match csv::Reader::from_path(csv_path) {
        Ok(r) => r,
        Err(e) => {
            if let csv::ErrorKind::Io(io) = e.kind() {
                if io.kind() == std::io::ErrorKind::NotFound {
                    return Ok(t);
                }
            }
            return Err(e.to_string());
        }
    };
    let headers = rdr.headers().map_err(|e| e.to_string())?.clone();
    let col = |name: &str| headers.iter().position(|h| h == name);
    let (Some(c_date), Some(c_el), Some(c_cid), Some(c_tid)) =
        (col("date"), col("elapsed_min"), col("client_id"), col("type_id"))
    else {
        return Err("The CSV header is missing columns PopFocus needs.".into());
    };
    let (c_client, c_type, c_source, c_mode) = (col("client"), col("work_type"), col("source"), col("mode"));
    let wk = week_start(today);
    let wk_end = wk + Duration::days(6);

    let mut today_c = BTreeMap::new();
    let mut week_c = BTreeMap::new();
    let mut week_t = BTreeMap::new();

    for rec in rdr.records() {
        let Ok(rec) = rec else { continue };
        let Some(date) = rec.get(c_date).and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok()) else {
            continue;
        };
        if date < wk.min(today) || date > wk_end.max(today) {
            continue;
        }
        let Some(min) = rec.get(c_el).and_then(|m| m.trim().parse::<f64>().ok()) else { continue };
        let cid = rec.get(c_cid).unwrap_or("");
        let tid = rec.get(c_tid).unwrap_or("");
        let in_week = date >= wk && date <= wk_end;
        if tax.is_excluded(cid) || tax.is_excluded(tid) {
            if in_week {
                t.week_excluded_min += min;
            }
            continue;
        }
        let cname = tax.get(cid).map(|i| i.name.clone()).unwrap_or_else(|| {
            c_client.and_then(|c| rec.get(c)).unwrap_or(cid).to_string()
        });
        let tname = tax.get(tid).map(|i| i.name.clone()).unwrap_or_else(|| {
            c_type.and_then(|c| rec.get(c)).unwrap_or(tid).to_string()
        });
        if date == today {
            t.today_min += min;
            *today_c.entry(cname.clone()).or_insert(0.0) += min;
        }
        if in_week {
            t.week_min += min;
            *week_c.entry(cname).or_insert(0.0) += min;
            *week_t.entry(tname).or_insert(0.0) += min;
            if c_source.and_then(|c| rec.get(c)) == Some("retro") {
                t.week_retro_min += min;
            }
            if c_mode.and_then(|c| rec.get(c)) == Some("supervising") {
                t.week_supervising_min += min;
            }
        }
    }
    t.today_by_client = sorted(today_c);
    t.week_by_client = sorted(week_c);
    t.week_by_type = sorted(week_t);
    Ok(t)
}

/// "1.5 h" style, for compact displays.
pub fn hours(min: f64) -> String {
    format!("{:.1} h", min / 60.0)
}
