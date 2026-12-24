//! Settings and state files under the user's app data folder
//! (`%APPDATA%\com.poprouser.popfocus` on Windows). How they're
//! saved without ever losing one is in popfocus_core::files.

use std::path::PathBuf;

use popfocus_core::care::CarePlan;
use popfocus_core::logger::csv_in;
use popfocus_core::{week, Kind, Mode, Taxonomy, Tracker};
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

impl QuickSwitch {
    /// The same ticket, whichever mode it was last run in.
    pub fn same(&self, o: &QuickSwitch) -> bool {
        self.client_id == o.client_id && self.type_id == o.type_id
    }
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
    /// Most recent first, for the tickets beside the small bucket.
    pub recent: Vec<QuickSwitch>,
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
            recent: vec![],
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

pub use popfocus_core::files::{load as load_json, save as save_json};

/// A copy of the settings and lists that lives beside the hours, so picking the
/// same log folder brings everything back on a new or wiped PC.
pub const SETTINGS_COPY: &str = "popfocus-settings.json";

#[derive(Serialize, Deserialize)]
pub struct SettingsCopy {
    pub config: Config,
    pub taxonomy: Taxonomy,
}

/// Bring back what the log folder knows: the settings copy if there is one,
/// then any client, work type or ticket that only the log remembers.
pub fn recover(cfg: &mut Config, tax: &mut Taxonomy, use_copy: bool) {
    let Some(folder) = cfg.log_folder.clone() else { return };
    if use_copy {
        if let Some(c) = load_json::<SettingsCopy>(&folder.join(SETTINGS_COPY)) {
            *cfg = Config { user: cfg.user.clone(), log_folder: Some(folder.clone()), pos: cfg.pos, size: cfg.size, ..c.config };
            *tax = c.taxonomy;
        }
    }
    let Ok(rows) = week::read_rows(&csv_in(&folder), tax) else { return };
    week::rebuild(tax, &rows);
    if cfg.quick.iter().all(Option::is_none) {
        cfg.quick = week::usual_pairs(&rows, 6)
            .into_iter()
            .filter(|(c, t, _)| tax.is_active(c, Kind::Client) && tax.is_active(t, Kind::Type))
            .map(|(client_id, type_id, m)| {
                let mode = if m == Mode::Supervising.as_str() { Mode::Supervising } else { Mode::Attended };
                Some(QuickSwitch { client_id, type_id, mode })
            })
            .collect();
    }
}

pub fn entries_in(folder: &std::path::Path) -> usize {
    week::read_rows(&csv_in(folder), &Taxonomy::starter()).map_or(0, |r| r.len())
}

/// Moving to a folder that already holds someone's settings copy: set it aside
/// under the first free name, so ours can't replace it.
pub fn keep_other_settings(folder: &std::path::Path) {
    let from = folder.join(SETTINGS_COPY);
    if !from.is_file() {
        return;
    }
    let free = (1..).map(|n| folder.join(format!("popfocus-settings.old{n}.json"))).find(|p| !p.exists());
    if let Some(to) = free {
        let _ = std::fs::rename(from, to);
    }
}

/// A folder in Google Drive for desktop, if this PC has it. One that already
/// holds hours comes first, whatever it was called before 0.7.0.
pub fn suggested_folder() -> Option<PathBuf> {
    let drive = PathBuf::from(r"G:\My Drive");
    drive.is_dir().then(|| folder_with_hours(&drive).unwrap_or_else(|| drive.join("PopFocus Time Log")))
}

/// The "... Time Log" folder in `drive` whose hours changed last.
fn folder_with_hours(drive: &std::path::Path) -> Option<PathBuf> {
    let dirs = std::fs::read_dir(drive).ok()?.flatten();
    dirs.filter(|d| d.file_name().to_string_lossy().ends_with(" Time Log"))
        .filter_map(|d| Some((std::fs::metadata(csv_in(&d.path())).ok()?.modified().ok()?, d.path())))
        .max()
        .map(|(_, p)| p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picking_the_old_folder_brings_everything_back() {
        let dir = std::env::temp_dir().join(format!("pf-recover-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let day = "2026-12-01,2026-12-01T09:00:00-05:00,2026-12-01T10:00:00-05:00,60.0,Marlow,marlow,Build,build,supervising\n";
        std::fs::write(csv_in(&dir), format!("date,start_iso,end_iso,elapsed_min,client,client_id,work_type,type_id,mode\n{day}")).unwrap();
        let fresh = || (Config { user: "Me".into(), log_folder: Some(dir.clone()), ..Config::default() }, Taxonomy::starter());

        assert_eq!(entries_in(&dir), 1);
        // From the hours alone.
        let (mut c, mut t) = fresh();
        recover(&mut c, &mut t, true);
        assert!(t.is_active("marlow", Kind::Client) && t.is_active("build", Kind::Type));
        assert_eq!(c.quick, [Some(QuickSwitch { client_id: "marlow".into(), type_id: "build".into(), mode: Mode::Supervising })]);

        // With the settings copy: a look, a client never worked for, and an archived one.
        c.week_plan_h = 33;
        c.theme = Theme::Dark;
        let heron = t.add(Kind::Client, "Heron", 0).unwrap();
        t.set_archived("marlow", true).unwrap();
        save_json(&dir.join(SETTINGS_COPY), &SettingsCopy { config: c, taxonomy: t }).unwrap();
        let (mut c, mut t) = fresh();
        recover(&mut c, &mut t, true);
        assert_eq!((c.week_plan_h, c.theme, c.user.as_str()), (33, Theme::Dark, "Me"));
        assert!(t.is_active(&heron, Kind::Client) && !t.is_active("marlow", Kind::Client));
        keep_other_settings(&dir);
        assert!(dir.join("popfocus-settings.old1.json").is_file() && !dir.join(SETTINGS_COPY).exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn suggests_the_folder_that_holds_hours() {
        let drive = std::env::temp_dir().join(format!("pf-drive-{}", std::process::id()));
        for d in ["Old Time Log", "PopFocus Time Log", "Photos"] {
            std::fs::create_dir_all(drive.join(d)).unwrap();
        }
        assert_eq!(folder_with_hours(&drive), None);
        std::fs::write(csv_in(&drive.join("Photos")), "x").unwrap();
        std::fs::write(csv_in(&drive.join("Old Time Log")), "x").unwrap();
        assert_eq!(folder_with_hours(&drive), Some(drive.join("Old Time Log")));
        std::fs::remove_dir_all(&drive).unwrap();
    }
}
