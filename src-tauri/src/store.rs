//! Settings and state files under the user's app data folder
//! (`%APPDATA%\com.poprouser.popfocus` on Windows). Each save is a temp file
//! plus a rename, so a crash never leaves half a file.

use std::fs;
use std::path::{Path, PathBuf};

use popfocus_core::care::CarePlan;
use popfocus_core::{Mode, Tracker};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

pub struct Paths {
    dir: PathBuf,
}

impl Paths {
    pub fn new(dir: PathBuf) -> Self {
        Paths { dir }
    }
    pub fn config(&self) -> PathBuf {
        self.dir.join("config.json")
    }
    pub fn taxonomy(&self) -> PathBuf {
        self.dir.join("taxonomy.json")
    }
    pub fn state(&self) -> PathBuf {
        self.dir.join("state.json")
    }
    pub fn habits(&self) -> PathBuf {
        self.dir.join("habits.json")
    }
    pub fn pending(&self) -> PathBuf {
        self.dir.join("pending.jsonl")
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SizeMode {
    Icon,
    #[default]
    Compact,
    Full,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    Light,
    Dark,
}

/// Full shows the stripes, popcorn and alarm animation; Simple drops all of
/// it for people who find decoration distracting.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Look {
    #[default]
    Full,
    Simple,
}

/// Back at the desk after being away. Quiet: the label asks, nothing moves.
/// Open: a hidden or small bucket opens itself (what v0.2 always did).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OnReturn {
    #[default]
    Quiet,
    Open,
    Off,
}

/// What the x on the rim does.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CloseAction {
    #[default]
    Ask,
    Hide,
    Quit,
}

/// The one button that stays on the small bucket.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SmallButton {
    #[default]
    Pause,
    Theme,
    Settings,
    None,
}

/// The tub's stripes. The colors themselves live in src/tubs.ts.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TubColor {
    #[default]
    Blue,
    Red,
    Cheddar,
    Butter,
    Mint,
    Lilac,
    Rose,
}

/// What a break reminder sounds like. Made in the window, no files.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Chime {
    #[default]
    None,
    Pop,
    Popcorn,
    Bell,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct QuickSwitch {
    pub client_id: String,
    pub type_id: String,
    pub mode: Mode,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub user: String,
    pub log_folder: Option<PathBuf>,
    pub size: SizeMode,
    pub theme: Theme,
    pub look: Look,
    pub popcorn: bool,
    pub pos: Option<(i32, i32)>,
    pub hide_from_capture: bool,
    pub drift_min: Option<u32>,
    pub idle_attended_min: u32,
    pub idle_supervising_min: u32,
    pub week_plan_h: u32,
    /// Fixed slots 1 to 6. An empty slot stays empty; later slots don't shift.
    pub quick: Vec<Option<QuickSwitch>>,
    pub last: Option<QuickSwitch>,
    pub on_return: OnReturn,
    pub close: CloseAction,
    pub care: CarePlan,
    /// Break reminders also open a small card in the corner. Off until turned on.
    pub popup: bool,
    pub chime: Chime,
    /// 0 to 100.
    pub chime_volume: u32,
    pub small_button: SmallButton,
    pub tub_color: TubColor,
    /// Guess the client from the window in front. Off until turned on.
    pub suggest: bool,
    pub voice: bool,
    /// Offer the weekly pour on Friday afternoon.
    pub pour: bool,
    /// Monday of the last week that was offered, so it asks once.
    pub poured: Option<chrono::NaiveDate>,
    /// Gaps marked "not work", by start time.
    pub gaps_dismissed: Vec<i64>,
    pub tour_done: bool,
    /// The work type last used with each client.
    pub usual_type: std::collections::BTreeMap<String, String>,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            user: String::new(),
            log_folder: None,
            size: SizeMode::Compact,
            theme: Theme::Light,
            look: Look::Full,
            popcorn: true,
            pos: None,
            hide_from_capture: true,
            drift_min: Some(50),
            idle_attended_min: 5,
            idle_supervising_min: 20,
            week_plan_h: 40,
            quick: vec![],
            last: None,
            on_return: OnReturn::Quiet,
            close: CloseAction::Ask,
            care: CarePlan::default(),
            popup: false,
            chime: Chime::None,
            chime_volume: 60,
            small_button: SmallButton::Pause,
            tub_color: TubColor::Blue,
            suggest: false,
            voice: false,
            pour: true,
            poured: None,
            gaps_dismissed: vec![],
            tour_done: false,
            usual_type: Default::default(),
        }
    }
}

#[derive(Serialize, Deserialize)]
pub struct Saved {
    pub tracker: Tracker,
    pub last_seen_ms: i64,
}

pub fn load_json<T: DeserializeOwned>(p: &Path) -> Option<T> {
    fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok())
}

pub fn save_json<T: Serialize>(p: &Path, v: &T) -> std::io::Result<()> {
    if let Some(d) = p.parent() {
        fs::create_dir_all(d)?;
    }
    let tmp = p.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_vec_pretty(v).map_err(std::io::Error::other)?)?;
    fs::rename(tmp, p)
}

/// A folder in Google Drive for desktop, if this PC has it.
pub fn suggested_folder() -> Option<PathBuf> {
    let drive = PathBuf::from(r"G:\My Drive");
    if drive.is_dir() {
        return Some(drive.join("PopFocus Time Log"));
    }
    None
}
