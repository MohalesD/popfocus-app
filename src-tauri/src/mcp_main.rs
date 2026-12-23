//! Loads the log for the Claude connector. The protocol is in core/src/mcp.rs.

use std::io::{BufRead, Write};
use std::path::PathBuf;

use chrono::Local;
use popfocus_core::logger::csv_in;
use popfocus_core::mcp::{handle, Context};
use popfocus_core::week::read_rows;
use popfocus_core::Taxonomy;

use crate::store::{load_json, Config, Paths, Saved};

fn data_dir() -> Option<PathBuf> {
    if let Ok(d) = std::env::var("POPFOCUS_DATA") {
        return Some(d.into());
    }
    let base = if cfg!(windows) { std::env::var_os("APPDATA").map(PathBuf::from) } else { std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")) };
    base.map(|b| b.join("com.poprouser.popfocus"))
}

fn load(version: &str) -> Result<Context, String> {
    let paths = Paths::new(data_dir().ok_or("Can't find PopFocus's settings.")?);
    let cfg: Config = load_json(&paths.config()).ok_or("Open PopFocus once first, so it knows where your log is.")?;
    let folder = cfg.log_folder.ok_or("PopFocus has no log folder yet.")?;
    let tax: Taxonomy = load_json(&paths.taxonomy()).unwrap_or_default();
    let rows = read_rows(&csv_in(&folder), &tax).map_err(|e| format!("Couldn't read the log: {e}"))?;
    let running = load_json::<Saved>(&paths.state()).filter(|s| chrono::Utc::now().timestamp_millis() - s.last_seen_ms < 60_000).and_then(|s| s.tracker.open).map(|b| {
        let min = b.elapsed_ms(chrono::Utc::now().timestamp_millis()) / 60_000;
        format!("{} / {}, {min} min{}", tax.name_of(&b.client_id), tax.name_of(&b.type_id), if b.is_paused() { ", paused" } else { "" })
    });
    Ok(Context { rows, tax, today: Local::now().date_naive(), week_plan_h: cfg.week_plan_h, running, version: version.into() })
}

pub fn serve(version: &str) {
    let mut out = std::io::stdout();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { return };
        if line.trim().is_empty() {
            continue;
        }
        if let Some(reply) = handle(&line, &|| load(version), version) {
            if writeln!(out, "{reply}").and_then(|_| out.flush()).is_err() {
                return;
            }
        }
    }
}
