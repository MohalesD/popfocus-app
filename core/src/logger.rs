//! Writes each entry to two files in the log folder:
//! `popfocus-time-log.csv` and `PopFocus-log.md`.
//!
//! Each write is atomic: the new file is written to a temp file in the same
//! folder and renamed over the old one, so a crash or a Drive sync never sees a
//! half row. If the write fails (Excel has the CSV open, the folder is gone),
//! the entry goes to a pending queue on the user's own disk and is retried, so
//! nothing is lost. Past rows are never rewritten.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::record::{LogRecord, CSV_HEADER};

pub const CSV_NAME: &str = "popfocus-time-log.csv";
/// The name before 0.7.0. A folder that has this file keeps using it, so a log
/// never splits in two and nothing that reads it breaks.
pub const OLD_CSV_NAME: &str = "poprouser-time-log.csv";
pub const MD_NAME: &str = "PopFocus-log.md";

pub struct Logger {
    pub folder: PathBuf,
    /// JSON-lines file of entries waiting to be written.
    pub pending_path: PathBuf,
}

#[derive(Debug)]
pub enum LogOutcome {
    Written,
    /// Saved to the pending queue; the string says why the folder write failed.
    Queued(String),
}

fn csv_line(fields: &[&str]) -> String {
    let mut w = csv::WriterBuilder::new()
        .terminator(csv::Terminator::CRLF)
        .from_writer(vec![]);
    w.write_record(fields).expect("in-memory write");
    String::from_utf8(w.into_inner().expect("flush")).expect("utf8")
}

pub fn header_line() -> String {
    csv_line(&CSV_HEADER)
}

/// Write `path` = old contents + `extra`, through a temp file and a rename.
fn atomic_append(path: &Path, header_if_new: Option<&str>, extra: &str) -> std::io::Result<()> {
    let dir = path.parent().ok_or_else(|| std::io::Error::other("no parent folder"))?;
    if !dir.is_dir() {
        return Err(std::io::Error::new(std::io::ErrorKind::NotFound, "log folder is missing"));
    }
    let mut content = match fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            header_if_new.map(|h| h.as_bytes().to_vec()).unwrap_or_default()
        }
        Err(e) => return Err(e),
    };
    if !content.is_empty() && !content.ends_with(b"\n") {
        content.extend_from_slice(b"\r\n");
    }
    content.extend_from_slice(extra.as_bytes());
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("log");
    let tmp = dir.join(format!(".{name}.{}.tmp", std::process::id()));
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(&content)?;
        f.sync_all()?;
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(())
}

/// The CSV in this folder: the old name if it's there, the new one if not.
pub fn csv_in(folder: &Path) -> PathBuf {
    let old = folder.join(OLD_CSV_NAME);
    if old.is_file() { old } else { folder.join(CSV_NAME) }
}

impl Logger {
    pub fn new(folder: PathBuf, pending_path: PathBuf) -> Self {
        Logger { folder, pending_path }
    }

    pub fn csv_path(&self) -> PathBuf {
        csv_in(&self.folder)
    }

    pub fn md_path(&self) -> PathBuf {
        self.folder.join(MD_NAME)
    }

    /// Check the folder exists and accepts a file. Used by first run and Settings.
    pub fn check_writable(folder: &Path) -> Result<(), String> {
        if !folder.is_dir() {
            return Err("That folder doesn't exist.".into());
        }
        let probe = folder.join(".popfocus-write-test");
        fs::write(&probe, b"ok").map_err(|e| format!("Can't write there: {e}"))?;
        let _ = fs::remove_file(&probe);
        Ok(())
    }

    fn write_now(&self, r: &LogRecord) -> std::io::Result<()> {
        // CSV first: it is the record of truth. The journal follows.
        atomic_append(&self.csv_path(), Some(&header_line()), &csv_line(&r.csv_fields()))?;
        atomic_append(&self.md_path(), Some("# PopFocus log\r\n\r\n"), &format!("{}\r\n", r.md))
    }

    pub fn pending(&self) -> Vec<LogRecord> {
        fs::read_to_string(&self.pending_path)
            .map(|s| s.lines().filter_map(|l| serde_json::from_str(l).ok()).collect())
            .unwrap_or_default()
    }

    fn save_pending(&self, items: &[LogRecord]) -> std::io::Result<()> {
        if items.is_empty() {
            match fs::remove_file(&self.pending_path) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
                _ => return Ok(()),
            }
        }
        let body: String = items
            .iter()
            .map(|r| serde_json::to_string(r).expect("serializable") + "\n")
            .collect();
        if let Some(p) = self.pending_path.parent() {
            fs::create_dir_all(p)?;
        }
        let tmp = self.pending_path.with_extension("tmp");
        fs::write(&tmp, body)?;
        fs::rename(tmp, &self.pending_path)
    }

    /// Write queued entries in order. Stops at the first failure so order holds.
    pub fn flush_pending(&self) -> Result<usize, String> {
        let mut q = self.pending();
        let mut done = 0;
        while let Some(r) = q.first() {
            if let Err(e) = self.write_now(r) {
                self.save_pending(&q).map_err(|e| e.to_string())?;
                return Err(e.to_string());
            }
            q.remove(0);
            done += 1;
        }
        self.save_pending(&q).map_err(|e| e.to_string())?;
        Ok(done)
    }

    /// Log one entry. Anything already queued goes first, so rows stay in order.
    pub fn log(&self, r: LogRecord) -> LogOutcome {
        let queued_before = !self.pending().is_empty();
        if !queued_before {
            match self.write_now(&r) {
                Ok(()) => return LogOutcome::Written,
                Err(e) => {
                    return match self.save_pending(std::slice::from_ref(&r)) {
                        Ok(()) => LogOutcome::Queued(e.to_string()),
                        Err(q) => LogOutcome::Queued(format!("{e}; could not queue either: {q}")),
                    };
                }
            }
        }
        let mut q = self.pending();
        q.push(r);
        if let Err(e) = self.save_pending(&q) {
            return LogOutcome::Queued(format!("could not queue: {e}"));
        }
        match self.flush_pending() {
            Ok(_) => LogOutcome::Written,
            Err(e) => LogOutcome::Queued(e),
        }
    }
}
