//! PopFocus core. Everything here is pure logic plus plain file IO, so it is
//! tested on any OS. The Tauri shell (`src-tauri`) owns windows, tray, hotkeys
//! and the Windows idle and lock checks, and calls into this crate.

pub mod care;
pub mod files;
pub mod logger;
pub mod mcp;
pub mod place;
pub mod popup;
pub mod recent;
pub mod record;
pub mod suggest;
pub mod taxonomy;
pub mod totals;
pub mod tracker;
pub mod voice;
pub mod week;

pub use record::{LogRecord, CSV_HEADER};
pub use taxonomy::{Kind, Taxonomy};
pub use tracker::{Block, Closed, Event, Mode, PauseReason, StartSpec, Status, TickConfig, TickInput, Tracker};

/// Minutes to milliseconds.
pub const fn min_ms(m: i64) -> i64 {
    m * 60_000
}
