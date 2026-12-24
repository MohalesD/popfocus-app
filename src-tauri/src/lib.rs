//! PopFocus shell: window, tray, global shortcuts, the once-a-second tick loop,
//! and the commands the window may call. All logic lives in `popfocus-core`.
//!
//! Security model: the window has no file or shell access. It can only call the
//! commands below, and every command validates its input against the taxonomy
//! and fixed ranges before anything is written.

mod mcp_main;
mod platform;
mod store;

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use chrono::{Datelike, Duration as Days, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Timelike, Weekday};
use popfocus_core::care::{Care, CareInput, CarePlan, Reminder};
use popfocus_core::logger::{LogOutcome, Logger};
use popfocus_core::place;
use popfocus_core::popup::{spot, tray_on_left, Rect};
use popfocus_core::recent;
use popfocus_core::record::{sanitize_task, Extras, LogRecord, RetroSpec};
use popfocus_core::suggest::{Habits, Suggester, Suggestion};
use popfocus_core::taxonomy::{Item, Kind, Taxonomy};
use popfocus_core::totals::{self, Totals};
use popfocus_core::voice::{phrases, Spoken};
use popfocus_core::week::{self, Gap};
use popfocus_core::{Closed, Event, Mode, StartSpec, TickConfig, TickInput, Tracker};
use serde::{Deserialize, Serialize};
use store::{Chime, CloseAction, Config, Look, OnReturn, Paths, QuickSwitch, SizeMode, SmallButton, Theme, TubColor};
use tauri::menu::{CheckMenuItem, Menu, MenuBuilder, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const TRAY_ID: &str = "popfocus-tray";

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

struct Inner {
    paths: Paths,
    cfg: Config,
    tax: Taxonomy,
    tracker: Tracker,
    care: Care,
    habits: Habits,
    suggester: Suggester,
    /// Learning only happens right after a deliberate switch, while the label is surely right.
    sure_until_ms: i64,
    /// Who is using the microphone, as of the last look.
    call: Option<String>,
    totals: Totals,
    totals_day: Option<NaiveDate>,
    last_error: Option<String>,
    shortcut_errors: Vec<String>,
    last_tick_ms: i64,
    last_save_ms: i64,
    pending: usize,
    /// What the copy in the log folder says, so it's only written when that changes.
    copied: Vec<u8>,
    /// One line about the last entry written, for the "Logged 47m MARLOW" note.
    last_logged: Option<String>,
}

pub struct AppState(Mutex<Inner>);

impl Inner {
    fn logger(&self) -> Option<Logger> {
        self.cfg
            .log_folder
            .clone()
            .map(|f| Logger::new(f, self.paths.pending()))
    }

    fn tick_config(&self) -> TickConfig {
        TickConfig {
            idle_attended_ms: popfocus_core::min_ms(self.cfg.idle_attended_min as i64),
            idle_supervising_ms: popfocus_core::min_ms(self.cfg.idle_supervising_min as i64),
            drift_ms: self.cfg.drift_min.map(|m| popfocus_core::min_ms(m as i64)),
            ..TickConfig::default()
        }
    }

    fn refresh_totals(&mut self) {
        let today = Local::now().date_naive();
        self.totals_day = Some(today);
        let Some(log) = self.logger() else { return };
        match totals::compute(&log.csv_path(), &self.tax, today) {
            Ok(t) => self.totals = t,
            Err(e) => self.last_error = Some(format!("Couldn't read totals: {e}")),
        }
    }

    fn save_all(&mut self) {
        let r = store::save_json(&self.paths.state(), &store::Saved { tracker: self.tracker.clone(), last_seen_ms: now_ms() })
            .and(store::save_json(&self.paths.config(), &self.cfg))
            .and(store::save_json(&self.paths.taxonomy(), &self.tax));
        if let Err(e) = r {
            self.last_error = Some(format!("Couldn't save settings: {e}"));
        }
        self.last_save_ms = now_ms();
        self.copy_settings();
    }

    fn copy_settings(&mut self) {
        let Some(folder) = self.cfg.log_folder.clone().filter(|f| f.is_dir()) else { return };
        let copy = store::SettingsCopy { config: self.cfg.clone(), taxonomy: self.tax.clone() };
        let Ok(bytes) = serde_json::to_vec_pretty(&copy) else { return };
        // A failure (Drive offline) tries again at the next save; it isn't worth a warning.
        if bytes != self.copied && popfocus_core::files::write(&folder.join(store::SETTINGS_COPY), &bytes).is_ok() {
            self.copied = bytes;
        }
    }

    fn recover(&mut self, use_copy: bool) {
        store::recover(&mut self.cfg, &mut self.tax, use_copy);
    }

    /// Write a closed block to the log (or the pending queue).
    fn write(&mut self, c: Closed, source: &str) {
        let extras = Extras::default();
        let rec = LogRecord::from_closed(&c, &self.tax, &extras, &self.cfg.user, VERSION, source, &Local);
        let summary = format!("Logged {} min · {} / {}", rec.elapsed_min, rec.client, rec.work_type);
        match self.logger() {
            Some(log) => match log.log(rec) {
                LogOutcome::Written => {
                    self.last_error = None;
                    self.last_logged = Some(summary);
                }
                LogOutcome::Queued(why) => {
                    self.last_error = Some(format!(
                        "Saved on this PC, waiting to write to the log folder ({why}). Close the CSV in Excel if it's open."
                    ));
                    self.last_logged = Some(format!("{summary} (waiting)"));
                }
            },
            None => self.last_error = Some("Pick a log folder first.".into()),
        }
        self.pending = self.logger().map(|l| l.pending().len()).unwrap_or(0);
        self.refresh_totals();
    }

    fn validate_pair(&self, client_id: &str, type_id: &str) -> Result<(), String> {
        if !self.tax.is_active(client_id, Kind::Client) {
            return Err("Pick a client from the list.".into());
        }
        if !self.tax.is_active(type_id, Kind::Type) {
            return Err("Pick a work type from the list.".into());
        }
        Ok(())
    }

    fn start(&mut self, spec: StartSpec) -> Result<(), String> {
        self.start_from(spec, None)
    }

    /// The type to use when only a client was named: its first ticket, else
    /// what it was last used with, else the most recent type.
    fn start_client(&mut self, client_id: &str, since: Option<i64>) -> Result<(), String> {
        let ticket = self.cfg.quick.iter().flatten().find(|q| q.client_id == client_id).cloned();
        let type_id = ticket
            .as_ref()
            .map(|q| q.type_id.clone())
            .or_else(|| self.cfg.usual_type.get(client_id).cloned())
            .filter(|t| self.tax.is_active(t, Kind::Type))
            .or_else(|| self.tax.list(Kind::Type).first().map(|t| t.id.clone()))
            .ok_or("Add a work type first.")?;
        let mode = ticket.map(|q| q.mode).unwrap_or(Mode::Attended);
        self.start_from(StartSpec { client_id: client_id.into(), type_id, mode, task: String::new(), planned_min: None }, since)
    }

    fn start_from(&mut self, spec: StartSpec, since: Option<i64>) -> Result<(), String> {
        if self.cfg.log_folder.is_none() {
            return Err("Finish setup first.".into());
        }
        self.validate_pair(&spec.client_id, &spec.type_id)?;
        if let Some(p) = spec.planned_min {
            if !(1..=180).contains(&p) {
                return Err("Planned minutes run from 1 to 180.".into());
            }
        }
        let now = now_ms();
        let spec = StartSpec { task: sanitize_task(&spec.task), ..spec };
        self.tax.touch(&spec.client_id, now);
        self.tax.touch(&spec.type_id, now);
        let ticket = QuickSwitch { client_id: spec.client_id.clone(), type_id: spec.type_id.clone(), mode: spec.mode };
        self.cfg.last = Some(ticket.clone());
        recent::remember(&mut self.cfg.recent, ticket, QuickSwitch::same);
        self.cfg.usual_type.insert(spec.client_id.clone(), spec.type_id.clone());
        self.sure_until_ms = now + popfocus_core::min_ms(10);
        // A suggestion can start the block when the work began, up to an hour back.
        let at = since.unwrap_or(now).max(now - popfocus_core::min_ms(60));
        if let Some(closed) = self.tracker.start_from(spec, at, now) {
            self.write(closed, "timer");
        }
        self.save_all();
        Ok(())
    }

    /// One look at the window in front: learn from it, or suggest from it.
    fn look(&mut self, now: i64, title: Option<String>, on_call: bool) -> Option<(Suggestion, String)> {
        let running = self.tracker.open.as_ref().filter(|b| !b.is_paused());
        // Watching agents means windows change all the time; don't read into it.
        if on_call || running.is_some_and(|b| b.mode == Mode::Supervising) {
            return None;
        }
        let current = running.map(|b| b.client_id.clone());
        let guess = title.as_deref().and_then(|t| self.habits.guess(t, &self.tax));
        if let (Some(t), Some(c)) = (title.as_deref(), current.as_deref()) {
            let sure = now < self.sure_until_ms && guess.as_ref().is_none_or(|g| g.client_id == c);
            if sure && now % 30_000 < 2_000 {
                self.habits.learn(c, t);
                let _ = store::save_json(&self.paths.habits(), &self.habits);
            }
        }
        let s = self.suggester.tick(now, guess, current.as_deref())?;
        let name = self.tax.name_of(&s.client_id);
        Some((s, name))
    }

    fn stop(&mut self, abandon: bool) {
        let now = now_ms();
        let closed = if abandon { self.tracker.abandon(now) } else { self.tracker.stop(now) };
        if let Some(c) = closed {
            self.write(c, "timer");
        }
        self.save_all();
    }
}

// ---------- Snapshot sent to the window ----------

#[derive(Serialize)]
struct OpenView {
    client_id: String,
    client: String,
    type_id: String,
    work_type: String,
    mode: Mode,
    task: String,
    planned_min: Option<u32>,
    elapsed_ms: i64,
    paused: bool,
    pause_reason: Option<popfocus_core::PauseReason>,
}

#[derive(Serialize)]
struct QuickView {
    index: usize,
    client_id: String,
    client: String,
    type_id: String,
    work_type: String,
    mode: Mode,
}

#[derive(Serialize)]
struct ItemView {
    id: String,
    name: String,
    excluded: bool,
    archived: bool,
    lane: Option<String>,
}

impl From<&Item> for ItemView {
    fn from(i: &Item) -> Self {
        ItemView { id: i.id.clone(), name: i.name.clone(), excluded: i.excluded, archived: i.archived, lane: i.lane.clone() }
    }
}

#[derive(Serialize)]
pub struct Snapshot {
    configured: bool,
    user: String,
    log_folder: Option<String>,
    suggested_folder: Option<String>,
    size: SizeMode,
    /// Where the page draws inside its window, and where the panel goes.
    view: View,
    theme: Theme,
    look: Look,
    popcorn: bool,
    on_return: OnReturn,
    close: CloseAction,
    care: CarePlan,
    popup: bool,
    chime: Chime,
    chime_volume: u32,
    small_button: SmallButton,
    tub_color: TubColor,
    suggest: bool,
    voice: bool,
    pour: bool,
    tour_done: bool,
    /// How many words suggestions have learned from.
    learned: usize,
    call: Option<String>,
    exe: String,
    open: Option<OpenView>,
    last: Option<QuickView>,
    /// Up to three to switch to, most recent first, without the one that's running.
    recent: Vec<QuickView>,
    quick: Vec<QuickView>,
    clients: Vec<ItemView>,
    types: Vec<ItemView>,
    archived: Vec<ItemView>,
    totals: Totals,
    /// Includes the running block when it counts toward the plan.
    today_live_min: f64,
    week_live_min: f64,
    week_plan_h: u32,
    pending: usize,
    last_error: Option<String>,
    last_logged: Option<String>,
    shortcut_errors: Vec<String>,
    hide_from_capture: bool,
    drift_min: Option<u32>,
    autostart: bool,
    version: &'static str,
}

fn quick_view(i: usize, q: &QuickSwitch, tax: &Taxonomy) -> Option<QuickView> {
    if !tax.is_active(&q.client_id, Kind::Client) || !tax.is_active(&q.type_id, Kind::Type) {
        return None;
    }
    Some(QuickView {
        index: i,
        client_id: q.client_id.clone(),
        client: tax.name_of(&q.client_id),
        type_id: q.type_id.clone(),
        work_type: tax.name_of(&q.type_id),
        mode: q.mode,
    })
}

fn snapshot_of(app: &AppHandle, s: &Inner) -> Snapshot {
    let now = now_ms();
    let open = s.tracker.open.as_ref().map(|b| OpenView {
        client_id: b.client_id.clone(),
        client: s.tax.name_of(&b.client_id),
        type_id: b.type_id.clone(),
        work_type: s.tax.name_of(&b.type_id),
        mode: b.mode,
        task: b.task.clone(),
        planned_min: b.planned_min,
        elapsed_ms: b.elapsed_ms(now),
        paused: b.is_paused(),
        pause_reason: b.pause_reason,
    });
    let live = s
        .tracker
        .open
        .as_ref()
        .filter(|b| !s.tax.is_excluded(&b.client_id) && !s.tax.is_excluded(&b.type_id))
        .map(|b| b.elapsed_ms(now) as f64 / 60_000.0)
        .unwrap_or(0.0);
    Snapshot {
        configured: s.cfg.log_folder.is_some() && !s.cfg.user.is_empty(),
        user: s.cfg.user.clone(),
        log_folder: s.cfg.log_folder.as_ref().map(|p| p.display().to_string()),
        // Only setup asks; it reads the Drive folder, so not on every refresh.
        suggested_folder: if s.cfg.log_folder.is_none() { store::suggested_folder().map(|p| p.display().to_string()) } else { None },
        size: s.cfg.size,
        view: app.state::<Desk>().0.lock().map(|d| d.view).unwrap_or_default(),
        theme: s.cfg.theme,
        look: s.cfg.look,
        popcorn: s.cfg.popcorn,
        on_return: s.cfg.on_return,
        close: s.cfg.close,
        care: s.cfg.care.clone(),
        popup: s.cfg.popup,
        chime: s.cfg.chime,
        chime_volume: s.cfg.chime_volume,
        small_button: s.cfg.small_button,
        tub_color: s.cfg.tub_color,
        suggest: s.cfg.suggest,
        voice: s.cfg.voice,
        pour: s.cfg.pour,
        tour_done: s.cfg.tour_done,
        learned: s.habits.len(),
        call: s.call.clone(),
        exe: std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default(),
        open,
        last: s.cfg.last.as_ref().and_then(|q| quick_view(usize::MAX, q, &s.tax)),
        recent: recent::offer(
            &s.cfg.recent,
            s.cfg.quick.iter().flatten(),
            |q| quick_view(0, q, &s.tax).is_some() && !s.tracker.open.as_ref().is_some_and(|b| b.client_id == q.client_id && b.type_id == q.type_id),
            QuickSwitch::same,
        )
        .into_iter()
        .filter_map(|q| quick_view(usize::MAX, q, &s.tax))
        .collect(),
        quick: s.cfg.quick.iter().enumerate().filter_map(|(i, q)| q.as_ref().and_then(|q| quick_view(i, q, &s.tax))).collect(),
        clients: s.tax.list(Kind::Client).into_iter().map(Into::into).collect(),
        types: s.tax.list(Kind::Type).into_iter().map(Into::into).collect(),
        archived: s.tax.items.iter().filter(|i| i.archived).map(Into::into).collect(),
        today_live_min: s.totals.today_min + live,
        week_live_min: s.totals.week_min + live,
        totals: s.totals.clone(),
        week_plan_h: s.cfg.week_plan_h,
        pending: s.pending,
        last_error: s.last_error.clone(),
        last_logged: s.last_logged.clone(),
        shortcut_errors: s.shortcut_errors.clone(),
        hide_from_capture: s.cfg.hide_from_capture,
        drift_min: s.cfg.drift_min,
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        version: VERSION,
    }
}

type CmdResult = Result<Snapshot, String>;

fn with<F>(app: &AppHandle, state: &State<AppState>, f: F) -> CmdResult
where
    F: FnOnce(&mut Inner) -> Result<(), String>,
{
    let snap = {
        let mut s = state.0.lock().map_err(|_| "PopFocus state is unavailable.".to_string())?;
        f(&mut s)?;
        snapshot_of(app, &s)
    };
    refresh_tray(app);
    Ok(snap)
}

// ---------- Commands ----------

/// Polled by the window every second. Must not rebuild or touch the tray menu:
/// doing that closed the menu while it was open (v0.1 bug: the menu vanished
/// before Quit could be clicked).
#[tauri::command]
fn snapshot(app: AppHandle, state: State<AppState>) -> CmdResult {
    let mut s = state.0.lock().map_err(|_| "PopFocus state is unavailable.".to_string())?;
    if s.totals_day != Some(Local::now().date_naive()) {
        s.refresh_totals();
    }
    Ok(snapshot_of(&app, &s))
}

#[tauri::command]
fn first_run(app: AppHandle, state: State<AppState>, user: String, folder: String, preset: Option<String>) -> CmdResult {
    let user: String = user.split_whitespace().collect::<Vec<_>>().join(" ");
    if user.is_empty() || user.chars().count() > 40 {
        return Err("Enter your name (up to 40 characters).".into());
    }
    let folder = prepare_folder(&folder)?;
    with(&app, &state, |s| {
        s.cfg.user = user;
        s.cfg.log_folder = Some(folder);
        s.recover(true);
        if let Some(p) = preset {
            import_into(s, &p)?;
        }
        s.save_all();
        s.refresh_totals();
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.set_content_protected(s.cfg.hide_from_capture);
        }
        Ok(())
    })
}

/// How many entries a folder's log already holds, for the setup screen.
#[tauri::command]
fn folder_entries(folder: String) -> usize {
    store::entries_in(std::path::Path::new(folder.trim()))
}

#[tauri::command]
fn set_folder(app: AppHandle, state: State<AppState>, folder: String) -> CmdResult {
    let folder = prepare_folder(&folder)?;
    with(&app, &state, |s| {
        if s.cfg.log_folder.as_ref() != Some(&folder) {
            store::keep_other_settings(&folder);
            s.copied.clear();
        }
        s.cfg.log_folder = Some(folder);
        if let Some(log) = s.logger() {
            if let Err(e) = log.flush_pending() {
                s.last_error = Some(format!("Still can't write queued entries: {e}"));
            } else {
                s.last_error = None;
            }
            s.pending = log.pending().len();
        }
        s.save_all();
        s.refresh_totals();
        Ok(())
    })
}

/// Accept a folder that exists, or one whose parent exists (created on the spot,
/// so the suggested "PopFocus Time Log" folder works on first run).
fn prepare_folder(raw: &str) -> Result<PathBuf, String> {
    let folder = PathBuf::from(raw.trim());
    if folder.as_os_str().is_empty() {
        return Err("Pick a folder.".into());
    }
    if !folder.exists() {
        match folder.parent() {
            Some(p) if p.is_dir() => {
                std::fs::create_dir(&folder).map_err(|e| format!("Couldn't create that folder: {e}"))?
            }
            _ => return Err("That folder doesn't exist.".into()),
        }
    }
    Logger::check_writable(&folder)?;
    Ok(folder)
}

#[derive(Deserialize)]
struct StartArgs {
    client_id: String,
    type_id: String,
    mode: Mode,
    #[serde(default)]
    task: String,
    #[serde(default)]
    planned_min: Option<u32>,
}

#[tauri::command]
fn start(app: AppHandle, state: State<AppState>, args: StartArgs) -> CmdResult {
    with(&app, &state, |s| {
        s.start(StartSpec {
            client_id: args.client_id,
            type_id: args.type_id,
            mode: args.mode,
            task: args.task,
            planned_min: args.planned_min,
        })
    })
}

/// One tap (or key 1 to 6): switch to a pre-set client and work type.
#[tauri::command]
fn quick(app: AppHandle, state: State<AppState>, index: usize) -> CmdResult {
    with(&app, &state, |s| quick_into(s, index))
}

fn quick_into(s: &mut Inner, index: usize) -> Result<(), String> {
    let q = s.cfg.quick.get(index).cloned().flatten().ok_or("That quick switch is empty.")?;
    // Already on it: do nothing rather than writing a zero-minute row.
    if let Some(b) = &s.tracker.open {
        if b.client_id == q.client_id && b.type_id == q.type_id && !b.is_paused() {
            return Ok(());
        }
    }
    s.start(StartSpec { client_id: q.client_id, type_id: q.type_id, mode: q.mode, task: String::new(), planned_min: None })
}

#[tauri::command]
fn stop(app: AppHandle, state: State<AppState>) -> CmdResult {
    with(&app, &state, |s| {
        s.stop(false);
        Ok(())
    })
}

#[tauri::command]
fn abandon(app: AppHandle, state: State<AppState>) -> CmdResult {
    with(&app, &state, |s| {
        s.stop(true);
        Ok(())
    })
}

#[tauri::command]
fn toggle_pause(app: AppHandle, state: State<AppState>) -> CmdResult {
    with(&app, &state, |s| {
        s.tracker.toggle_pause(now_ms());
        s.save_all();
        Ok(())
    })
}

#[derive(Deserialize)]
struct RelabelArgs {
    client_id: Option<String>,
    type_id: Option<String>,
    mode: Option<Mode>,
    task: Option<String>,
}

/// Fix the running block's labels without closing it.
#[tauri::command]
fn relabel(app: AppHandle, state: State<AppState>, args: RelabelArgs) -> CmdResult {
    with(&app, &state, |s| {
        if let Some(c) = &args.client_id {
            if !s.tax.is_active(c, Kind::Client) {
                return Err("Pick a client from the list.".into());
            }
        }
        if let Some(t) = &args.type_id {
            if !s.tax.is_active(t, Kind::Type) {
                return Err("Pick a work type from the list.".into());
            }
        }
        s.tracker.relabel(args.client_id, args.type_id, args.mode, args.task.map(|t| sanitize_task(&t)));
        s.save_all();
        Ok(())
    })
}

#[tauri::command]
fn add_item(app: AppHandle, state: State<AppState>, kind: Kind, name: String) -> CmdResult {
    with(&app, &state, |s| {
        s.tax.add(kind, &name, now_ms()).map_err(|e| e.to_string())?;
        s.save_all();
        Ok(())
    })
}

#[derive(Deserialize)]
struct ItemArgs {
    id: String,
    name: Option<String>,
    archived: Option<bool>,
    excluded: Option<bool>,
    lane: Option<String>,
}

#[tauri::command]
fn update_item(app: AppHandle, state: State<AppState>, args: ItemArgs) -> CmdResult {
    with(&app, &state, |s| {
        if s.tax.get(&args.id).is_none() {
            return Err("That item no longer exists.".into());
        }
        if let Some(n) = &args.name {
            s.tax.rename(&args.id, n).map_err(|e| e.to_string())?;
        }
        if let Some(a) = args.archived {
            s.tax.set_archived(&args.id, a).map_err(|e| e.to_string())?;
        }
        if let Some(x) = args.excluded {
            s.tax.set_excluded(&args.id, x).map_err(|e| e.to_string())?;
        }
        if let Some(l) = args.lane {
            s.tax.set_lane(&args.id, Some(l)).map_err(|e| e.to_string())?;
        }
        s.save_all();
        s.refresh_totals();
        Ok(())
    })
}

#[tauri::command]
fn set_quick(app: AppHandle, state: State<AppState>, quick: Vec<Option<QuickSwitch>>) -> CmdResult {
    if quick.len() > 6 {
        return Err("Up to 6 quick switches.".into());
    }
    with(&app, &state, |s| {
        for q in quick.iter().flatten() {
            s.validate_pair(&q.client_id, &q.type_id)?;
        }
        s.cfg.quick = quick;
        s.save_all();
        Ok(())
    })
}

#[derive(Deserialize)]
struct RetroArgs {
    client_id: String,
    type_id: String,
    mode: Mode,
    #[serde(default)]
    task: String,
    /// YYYY-MM-DD, local
    date: String,
    /// HH:MM, local
    time: String,
    /// Negative for a correction.
    minutes: i64,
}

#[tauri::command]
fn retro(app: AppHandle, state: State<AppState>, args: RetroArgs) -> CmdResult {
    let date = NaiveDate::parse_from_str(&args.date, "%Y-%m-%d").map_err(|_| "Use a date like 2026-12-12.")?;
    let time = NaiveTime::parse_from_str(&args.time, "%H:%M").map_err(|_| "Use a time like 09:30.")?;
    if args.minutes == 0 || !(-720..=720).contains(&args.minutes) {
        return Err("Minutes run from -720 to 720 (negative takes time off), and can't be 0.".into());
    }
    let local = Local
        .from_local_datetime(&NaiveDateTime::new(date, time))
        .earliest()
        .ok_or("That time doesn't exist on this clock (daylight saving change).")?;
    if local.timestamp_millis() > now_ms() {
        return Err("Retro entries are for time already done.".into());
    }
    with(&app, &state, |s| {
        s.validate_pair(&args.client_id, &args.type_id)?;
        let spec = RetroSpec {
            client_id: args.client_id,
            type_id: args.type_id,
            mode: args.mode,
            task: sanitize_task(&args.task),
            start_ms: local.timestamp_millis(),
            minutes: args.minutes,
        };
        s.write(spec.to_closed(), "retro");
        Ok(())
    })
}

#[tauri::command]
fn set_size(app: AppHandle, state: State<AppState>, size: SizeMode) -> CmdResult {
    arrange(&app, size);
    with(&app, &state, |_| Ok(()))
}

#[derive(Deserialize)]
struct SettingsArgs {
    hide_from_capture: Option<bool>,
    theme: Option<Theme>,
    look: Option<Look>,
    popcorn: Option<bool>,
    on_return: Option<OnReturn>,
    close: Option<CloseAction>,
    care: Option<CarePlan>,
    popup: Option<bool>,
    chime: Option<Chime>,
    chime_volume: Option<u32>,
    small_button: Option<SmallButton>,
    tub_color: Option<TubColor>,
    suggest: Option<bool>,
    voice: Option<bool>,
    pour: Option<bool>,
    tour_done: Option<bool>,
    /// 0 turns the nudge off.
    drift_min: Option<u32>,
    autostart: Option<bool>,
    user: Option<String>,
}

#[tauri::command]
fn set_settings(app: AppHandle, state: State<AppState>, args: SettingsArgs) -> CmdResult {
    if let Some(a) = args.autostart {
        let al = app.autolaunch();
        let r = if a { al.enable() } else { al.disable() };
        r.map_err(|e| format!("Couldn't change launch at login: {e}"))?;
    }
    if let Some(v) = args.voice {
        let sc = voice_shortcut();
        let r = if v { app.global_shortcut().register(sc) } else { app.global_shortcut().unregister(sc) };
        if let (Err(_), true) = (r, v) {
            return Err("Ctrl+Alt+S is taken by another app, so voice can't listen for it.".into());
        }
    }
    if let Some(h) = args.hide_from_capture {
        protect(&app, h);
    }
    with(&app, &state, |s| {
        if let Some(h) = args.hide_from_capture {
            s.cfg.hide_from_capture = h;
        }
        if let Some(t) = args.theme {
            s.cfg.theme = t;
        }
        if let Some(l) = args.look {
            s.cfg.look = l;
        }
        if let Some(p) = args.popcorn {
            s.cfg.popcorn = p;
        }
        if let Some(o) = args.on_return {
            s.cfg.on_return = o;
        }
        if let Some(c) = args.close {
            s.cfg.close = c;
        }
        if let Some(c) = args.care {
            c.validate()?;
            s.cfg.care = c;
        }
        if let Some(v) = args.popup {
            s.cfg.popup = v;
        }
        if let Some(v) = args.chime {
            s.cfg.chime = v;
        }
        if let Some(v) = args.chime_volume {
            s.cfg.chime_volume = v.min(100);
        }
        if let Some(v) = args.small_button {
            s.cfg.small_button = v;
        }
        if let Some(v) = args.tub_color {
            s.cfg.tub_color = v;
        }
        if let Some(v) = args.suggest {
            s.cfg.suggest = v;
        }
        if let Some(v) = args.voice {
            s.cfg.voice = v;
        }
        if let Some(v) = args.pour {
            s.cfg.pour = v;
        }
        if let Some(v) = args.tour_done {
            s.cfg.tour_done = v;
        }
        if let Some(d) = args.drift_min {
            if d != 0 && !(15..=180).contains(&d) {
                return Err("Nudge every 15 to 180 minutes, or 0 for off.".into());
            }
            s.cfg.drift_min = if d == 0 { None } else { Some(d) };
        }
        if let Some(u) = args.user {
            let u: String = u.split_whitespace().collect::<Vec<_>>().join(" ");
            if u.is_empty() || u.chars().count() > 40 {
                return Err("Enter a name up to 40 characters.".into());
            }
            s.cfg.user = u;
        }
        s.save_all();
        Ok(())
    })
}

/// "Later" on a break reminder.
#[tauri::command]
fn snooze_care(state: State<AppState>, reminder: Reminder) {
    snooze(&state, reminder);
}

fn snooze(state: &State<AppState>, reminder: Reminder) {
    if let Ok(mut s) = state.0.lock() {
        let plan = s.cfg.care.clone();
        s.care.snooze(reminder, &plan);
    }
}

/// "Yes" to a suggestion. Starts when the work began, or now.
#[tauri::command]
fn accept_suggestion(app: AppHandle, state: State<AppState>, client_id: String, since_ms: Option<i64>) -> CmdResult {
    with(&app, &state, |s| s.start_client(&client_id, since_ms))
}

#[tauri::command]
fn refuse_suggestion(state: State<AppState>, client_id: String) {
    if let Ok(mut s) = state.0.lock() {
        s.suggester.refuse(&client_id, now_ms());
    }
}

#[tauri::command]
fn forget_habits(app: AppHandle, state: State<AppState>) -> CmdResult {
    with(&app, &state, |s| {
        s.habits = Habits::default();
        let _ = std::fs::remove_file(s.paths.habits());
        Ok(())
    })
}

#[derive(Serialize)]
struct Heard {
    said: Option<String>,
    snapshot: Snapshot,
}

/// Listen once and do what was said. Runs off the main thread: it waits for a person.
#[tauri::command(async)]
fn listen(app: AppHandle, state: State<AppState>) -> Result<Heard, String> {
    let list = {
        let s = state.0.lock().map_err(|_| "busy")?;
        if !s.cfg.voice {
            return Err("Turn voice on in Settings first.".into());
        }
        let tickets: Vec<_> = s.cfg.quick.iter().enumerate().filter_map(|(i, q)| q.as_ref().map(|q| (i, q.client_id.clone(), q.type_id.clone()))).collect();
        phrases(&s.tax, &tickets)
    };
    let words: Vec<String> = list.iter().map(|p| p.0.clone()).collect();
    let hit = platform::listen(&words)?.and_then(|i| list.get(i).cloned());
    let said = hit.as_ref().map(|h| h.0.clone());
    let snapshot = with(&app, &state, |s| {
        let now = now_ms();
        match hit.map(|h| h.1) {
            Some(Spoken::Ticket { index }) => quick_into(s, index)?,
            Some(Spoken::Client { client_id }) => {
                if s.tracker.open.as_ref().is_none_or(|b| b.client_id != client_id || b.is_paused()) {
                    s.start_client(&client_id, None)?
                }
            }
            Some(Spoken::Pause) => {
                s.tracker.pause(now, now, popfocus_core::PauseReason::User);
            }
            Some(Spoken::Resume) => {
                s.tracker.resume(now);
            }
            Some(Spoken::Stop) => s.stop(false),
            None => {}
        }
        s.save_all();
        Ok(())
    })?;
    Ok(Heard { said, snapshot })
}

#[derive(Serialize)]
struct WeekView {
    from: NaiveDate,
    clients: Vec<(String, f64)>,
    total_min: f64,
    gaps: Vec<Gap>,
}

/// The weekly pour: hours by client and the gaps worth filling. `back` is weeks ago.
#[tauri::command]
fn week_view(state: State<AppState>, back: u32) -> Result<WeekView, String> {
    let s = state.0.lock().map_err(|_| "busy")?;
    let log = s.logger().ok_or("Pick a log folder first.")?;
    let from = totals::week_start(Local::now().date_naive()) - Days::weeks(back.min(52) as i64);
    let to = from + Days::days(6);
    let mut rows = week::read_rows(&log.csv_path(), &s.tax)?;
    rows.retain(|r| r.date >= from && r.date <= to);
    let clients = week::sum_by(&rows, &s.tax, |r| r.client.clone());
    Ok(WeekView { from, total_min: clients.iter().map(|c| c.1).sum(), clients, gaps: week::gaps(&rows, from, to, &s.cfg.gaps_dismissed) })
}

/// Fill a gap with a client, or mark it "not work" (no client).
#[tauri::command]
fn fill_gap(app: AppHandle, state: State<AppState>, start_ms: i64, minutes: i64, client_id: Option<String>) -> CmdResult {
    if !(1..=240).contains(&minutes) || start_ms > now_ms() {
        return Err("That gap doesn't look right.".into());
    }
    with(&app, &state, |s| {
        match client_id {
            None => {
                let old = now_ms() - popfocus_core::min_ms(60 * 24 * 60);
                s.cfg.gaps_dismissed.retain(|g| *g > old);
                s.cfg.gaps_dismissed.push(start_ms);
                s.save_all();
            }
            Some(c) => {
                let type_id = s
                    .cfg
                    .quick
                    .iter()
                    .flatten()
                    .find(|q| q.client_id == c)
                    .map(|q| q.type_id.clone())
                    .or_else(|| s.cfg.usual_type.get(&c).cloned())
                    .or_else(|| s.tax.list(Kind::Type).first().map(|t| t.id.clone()))
                    .unwrap_or_default();
                s.validate_pair(&c, &type_id)?;
                let r = RetroSpec { client_id: c, type_id, mode: Mode::Attended, task: String::new(), start_ms, minutes };
                s.write(r.to_closed(), "retro");
            }
        }
        Ok(())
    })
}

fn import_into(s: &mut Inner, json: &str) -> Result<(), String> {
    let preset: Taxonomy = serde_json::from_str(json).map_err(|e| format!("That preset isn't valid JSON: {e}"))?;
    s.tax.import(&preset, now_ms());
    Ok(())
}

#[tauri::command]
fn import_preset(app: AppHandle, state: State<AppState>, json: String) -> CmdResult {
    if json.len() > 200_000 {
        return Err("That preset is too large.".into());
    }
    with(&app, &state, |s| {
        import_into(s, &json)?;
        s.save_all();
        Ok(())
    })
}

#[tauri::command]
fn open_log_folder(app: AppHandle, state: State<AppState>) -> Result<(), String> {
    let folder = state.0.lock().map_err(|_| "busy")?.cfg.log_folder.clone();
    match folder {
        Some(f) => app.opener().open_path(f.display().to_string(), None::<&str>).map_err(|e| e.to_string()),
        None => Err("No log folder yet.".into()),
    }
}

/// The window is a bucket, not a rectangle. The page reports where its solid
/// parts are (in CSS pixels); everywhere else, clicks pass through to whatever
/// is behind the window.
#[tauri::command]
fn set_hit_regions(regions: State<HitRegions>, rects: Vec<[f64; 4]>) {
    if let Ok(mut r) = regions.0.lock() {
        *r = rects.into_iter().take(64).collect();
    }
}

pub struct HitRegions(Mutex<Vec<[f64; 4]>>);

fn spawn_click_through(app: AppHandle) {
    std::thread::spawn(move || {
        let mut ignoring = false;
        let mut hovering = false;
        let (mut last, mut still_since, mut dragged, mut checked) = ((i32::MIN, 0), 0i64, false, 0i64);
        loop {
            std::thread::sleep(Duration::from_millis(40));
            let Some(w) = app.get_webview_window("main") else { continue };
            if !w.is_visible().unwrap_or(false) {
                continue;
            }
            let (Ok(cur), Ok(pos), Ok(scale)) = (w.cursor_position(), w.inner_position(), w.scale_factor()) else {
                continue;
            };
            let x = (cur.x - pos.x as f64) / scale;
            let y = (cur.y - pos.y as f64) / scale;
            let now = now_ms();
            // Minimized, Windows reports a spot far off any screen. That's no drag.
            let down = w.is_minimized().unwrap_or(false);
            if let (false, Ok(at), Ok(ready)) = (down, w.outer_position(), app.state::<Desk>().0.lock().map(|d| now > d.ready_ms)) {
                if (at.x, at.y) != last {
                    last = (at.x, at.y);
                    still_since = now;
                }
                if ready && note_move(&app, last, scale) {
                    dragged = true;
                }
                // Let go of it, or the screens changed (a laptop unplugged): bring all of it into view.
                if ready && now - still_since > 200 && (dragged || now - checked > 2000) && !platform::button_down() {
                    settle(&app);
                    dragged = false;
                    checked = now;
                }
            }
            let rects = app.state::<HitRegions>().0.lock().map(|r| r.clone()).unwrap_or_default();
            // No regions yet (page still loading): keep the whole window clickable.
            let over = rects.is_empty() || rects.iter().any(|[l, t, wd, ht]| x >= *l && x <= l + wd && y >= *t && y <= t + ht);
            if over == ignoring {
                ignoring = !over;
                let _ = w.set_ignore_cursor_events(ignoring);
            }
            // Once clicks pass through, the page stops hearing the mouse, so it is told from here.
            if over != hovering {
                hovering = over;
                let left = over && opens_left(&w);
                let _ = app.emit("pf-hover", serde_json::json!({ "over": over, "left": left }));
            }
        }
    });
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

// ---------- Window, tray, shortcuts ----------

/// Sizes in logical pixels, for the small window and for what shows of the
/// others. The big window's real size comes from `popfocus_core::place`.
fn size_of(mode: SizeMode) -> (f64, f64) {
    match mode {
        SizeMode::Icon => (112.0, 132.0),
        SizeMode::Compact => (270.0, 330.0),
        SizeMode::Full => (586.0, 500.0),
    }
}

/// See-through room on both sides of the small bucket, where the recent tickets
/// open. It is always there, so nothing ever has to move the window to show
/// them. Clicks pass through it. `PAD` in src/main.ts is the same number, and a
/// test checks.
const PAD: f64 = 170.0;

fn pad_px(scale: f64) -> i32 {
    (PAD * scale).round() as i32
}

/// What the page needs to know about its window, in CSS pixels: how far in it
/// starts drawing, and the panel's place from there.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
struct View {
    ox: f64,
    oy: f64,
    px: f64,
    py: f64,
    ph: f64,
}

struct DeskState {
    view: View,
    /// Where the window was last put. Anywhere else means it was dragged.
    win: (i32, i32),
    /// Where the small tub goes back to, until the big one is dragged.
    home: Option<(i32, i32)>,
    /// A move takes a moment to show up; until then a different spot isn't a drag.
    ready_ms: i64,
}
pub struct Desk(Mutex<DeskState>);

fn rect_of(p: &PhysicalPosition<i32>, s: &tauri::PhysicalSize<u32>) -> Rect {
    Rect { x: p.x, y: p.y, w: s.width as i32, h: s.height as i32 }
}

fn work_of(m: &tauri::Monitor) -> Rect {
    let a = m.work_area();
    rect_of(&a.position, &a.size)
}

/// What shows of PopFocus on the screen, so the break card stays clear of it.
fn seen(w: &WebviewWindow) -> Option<Rect> {
    let (p, scale) = (w.outer_position().ok()?, w.scale_factor().ok()?);
    let size = w.app_handle().state::<AppState>().0.lock().ok()?.cfg.size;
    let v = w.app_handle().state::<Desk>().0.lock().ok()?.view;
    if size == SizeMode::Full {
        return Some(rect_of(&p, &w.outer_size().ok()?));
    }
    let (wd, ht) = size_of(size);
    Some(Rect { x: p.x + (v.ox * scale).round() as i32, y: p.y + (v.oy * scale).round() as i32, w: (wd * scale) as i32, h: (ht * scale) as i32 })
}

fn opens_left(w: &WebviewWindow) -> bool {
    let (Some(b), Ok(Some(m)), Ok(scale)) = (seen(w), w.current_monitor(), w.scale_factor()) else { return false };
    tray_on_left(work_of(&m), b, pad_px(scale))
}

struct Plan {
    pos: (i32, i32),
    home: Option<(i32, i32)>,
    win: (i32, i32),
    size: (f64, f64),
    view: View,
}

/// Where everything goes at this size. `cfg.pos` is the corner of the page's
/// drawing, the same as before 0.8.1, so older settings open in the same place.
fn plan(app: &AppHandle, mode: SizeMode) -> Option<Plan> {
    let w = app.get_webview_window("main")?;
    let monitors = w.available_monitors().ok()?;
    let screens: Vec<Rect> = monitors.iter().map(|m| rect_of(m.position(), m.size())).collect();
    let (was, pos, setup) = app.state::<AppState>().0.lock().ok().map(|s| (s.cfg.size, s.cfg.pos, s.cfg.log_folder.is_none() || s.cfg.user.is_empty()))?;
    let home = app.state::<Desk>().0.lock().ok()?.home;
    let small = |m: SizeMode| m == SizeMode::Icon;
    let pos = pos.or_else(|| {
        let m = w.primary_monitor().ok().flatten()?;
        let (a, k) = (work_of(&m), m.scale_factor());
        Some((a.x + a.w - (340.0 * k) as i32, a.y + (60.0 * k) as i32))
    })?;
    // The zoom is the screen's, and which screen depends on the zoom only by a hair.
    let near = place::screen_at(&screens, pos.0, pos.1)?;
    let mid = place::middle(pos, !small(was), monitors[near].scale_factor());
    let m = &monitors[place::screen_at(&screens, mid.0, mid.1)?];
    let (work, k) = (work_of(m), m.scale_factor());
    let (from, home) = match (small(was), small(mode)) {
        (true, false) => (place::grow(pos, k), Some(pos)),
        (false, true) => (home.unwrap_or_else(|| place::shrink(pos, k)), None),
        _ => (pos, home),
    };
    // Setup draws the big tub and the panel at any size.
    if small(mode) && !setup {
        let o = place::small(work, k, from);
        let (wd, ht) = size_of(mode);
        let view = View { ox: PAD, ..View::default() };
        return Some(Plan { pos: o, home, win: (o.0 - pad_px(k), o.1), size: (wd + 2.0 * PAD, ht), view });
    }
    let b = place::big(work, k, from, setup || mode == SizeMode::Full);
    let view = View { ox: f64::from(b.origin.0 - b.win.x) / k, oy: f64::from(b.origin.1 - b.win.y) / k, px: b.panel.0, py: b.panel.1, ph: b.panel.2 };
    Some(Plan { pos: b.origin, home, win: (b.win.x, b.win.y), size: (f64::from(b.win.w) / k, f64::from(b.win.h) / k), view })
}

/// Change the size, keeping all of it on the screen. No lock is held while the window moves.
fn arrange(app: &AppHandle, mode: SizeMode) {
    let Some(p) = plan(app, mode) else { return };
    if let Ok(mut d) = app.state::<Desk>().0.lock() {
        *d = DeskState { view: p.view, win: p.win, home: p.home, ready_ms: now_ms() + 400 };
    }
    if let Ok(mut s) = app.state::<AppState>().0.lock() {
        s.cfg.pos = Some(p.pos);
        s.cfg.size = mode;
        s.save_all();
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_position(PhysicalPosition::new(p.win.0, p.win.1));
        let _ = w.set_size(LogicalSize::new(p.size.0, p.size.1));
    }
}

/// The window is somewhere we didn't put it: remember that spot. True if so.
fn note_move(app: &AppHandle, at: (i32, i32), scale: f64) -> bool {
    let (ox, oy) = {
        let desk = app.state::<Desk>();
        let Ok(mut d) = desk.0.lock() else { return false };
        if d.win == at {
            return false;
        }
        d.win = at;
        d.home = None;
        (d.view.ox, d.view.oy)
    };
    if let Ok(mut s) = app.state::<AppState>().0.lock() {
        s.cfg.pos = Some((at.0 + (ox * scale).round() as i32, at.1 + (oy * scale).round() as i32));
    }
    true
}

/// After a drag: if part of it hangs off the screen or behind the taskbar, slide it in.
fn settle(app: &AppHandle) {
    let Ok((mode, pos)) = app.state::<AppState>().0.lock().map(|s| (s.cfg.size, s.cfg.pos)) else { return };
    let Some(p) = plan(app, mode) else { return };
    let Ok((view, win)) = app.state::<Desk>().0.lock().map(|d| (d.view, d.win)) else { return };
    if Some(p.pos) == pos && p.view == view && p.win == win {
        return;
    }
    if p.view != view {
        blank(app);
    }
    arrange(app, mode);
    let _ = app.emit("pf-changed", ());
}

/// The page draws from another corner of the window next. Clear it first, or the
/// tub shows in the wrong place for a frame. Never call it from the main thread.
fn blank(app: &AppHandle) {
    let _ = app.emit("pf-blank", ());
    std::thread::sleep(Duration::from_millis(50));
}

fn show(app: &AppHandle, focus: bool) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_always_on_top(true);
        if focus {
            let _ = w.set_focus();
        }
    }
}

fn toggle_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
        } else {
            show(app, true);
        }
    }
}

fn hours(min: f64) -> String {
    format!("{:.1} h", min / 60.0)
}

/// The tray menu is built once. Its lines are updated in place (set_text), never
/// replaced, so an open menu stays open while the clock ticks.
pub struct TrayItems {
    now: MenuItem<tauri::Wry>,
    today: MenuItem<tauri::Wry>,
    today_by: MenuItem<tauri::Wry>,
    week: MenuItem<tauri::Wry>,
    week_by: MenuItem<tauri::Wry>,
    starts: Vec<MenuItem<tauri::Wry>>,
    stop: MenuItem<tauri::Wry>,
    folder: MenuItem<tauri::Wry>,
    capture: CheckMenuItem<tauri::Wry>,
    autostart: CheckMenuItem<tauri::Wry>,
    ctx_capture: CheckMenuItem<tauri::Wry>,
    cache: Mutex<Vec<String>>,
}

fn build_menus(app: &AppHandle) -> tauri::Result<(Menu<tauri::Wry>, Menu<tauri::Wry>, TrayItems)> {
    let dis = |id: &str| MenuItem::with_id(app, id, " ", false, None::<&str>);
    let now = dis("now")?;
    let today = dis("today")?;
    let today_by = dis("today_by")?;
    let week = dis("week")?;
    let week_by = dis("week_by")?;
    let starts = [25, 50, 90]
        .iter()
        .map(|m| MenuItem::with_id(app, format!("start{m}"), format!("Start {m} min"), false, None::<&str>))
        .collect::<tauri::Result<Vec<_>>>()?;
    let stop = MenuItem::with_id(app, "stop", "Stop and log current block", false, None::<&str>)?;
    let folder = MenuItem::with_id(app, "folder", "Open log folder", false, None::<&str>)?;
    let capture = CheckMenuItem::with_id(app, "capture", "Hide from screenshots and screen sharing", true, true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", "Launch at login", true, false, None::<&str>)?;
    let sep = || PredefinedMenuItem::separator(app);
    let mut b = MenuBuilder::new(app).item(&now).item(&today).item(&today_by).item(&week).item(&week_by).item(&sep()?);
    for it in &starts {
        b = b.item(it);
    }
    let tray = b
        .item(&stop)
        .item(&sep()?)
        .item(&MenuItem::with_id(app, "toggle", "Show or hide   Ctrl+Alt+P", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "retro", "Log time I already did   Ctrl+Alt+L", true, None::<&str>)?)
        .item(&folder)
        .item(&capture)
        .item(&autostart)
        .item(&sep()?)
        .item(&MenuItem::with_id(app, "quit", format!("Quit PopFocus {VERSION}"), true, None::<&str>)?)
        .build()?;
    // Right-click menu on the bucket itself.
    let ctx_capture = CheckMenuItem::with_id(app, "capture", "Hide from screenshots and screen sharing", true, true, None::<&str>)?;
    let ctx = MenuBuilder::new(app)
        .item(&MenuItem::with_id(app, "hide", "Hide to tray   Ctrl+Alt+P", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "shrink", "Shrink to icon", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "panel", "Open panel", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "retro", "Log time I already did   Ctrl+Alt+L", true, None::<&str>)?)
        .item(&ctx_capture)
        .item(&sep()?)
        .item(&MenuItem::with_id(app, "quit", format!("Quit PopFocus {VERSION}"), true, None::<&str>)?)
        .build()?;
    let items = TrayItems { now, today, today_by, week, week_by, starts, stop, folder, capture, autostart, ctx_capture, cache: Mutex::new(vec![]) };
    Ok((tray, ctx, items))
}

pub struct ContextMenu(Menu<tauri::Wry>);

fn refresh_tray(app: &AppHandle) {
    let snap = {
        let st = app.state::<AppState>();
        let Ok(s) = st.0.lock() else { return };
        snapshot_of(app, &s)
    };
    let now_line = match &snap.open {
        Some(o) => format!("{} {} / {} · {}", if o.paused { "Paused:" } else { "Now:" }, o.client, o.work_type, hours(o.elapsed_ms as f64 / 60_000.0)),
        None => "Not tracking".into(),
    };
    let join = |v: &Vec<(String, f64)>| {
        let parts: Vec<String> = v.iter().take(4).map(|(n, m)| format!("{n} {}", hours(*m))).collect();
        if parts.is_empty() { "    nothing yet".to_string() } else { format!("    {}", parts.join(" · ")) }
    };
    let last = snap.last.as_ref().map(|l| format!("{} / {}", l.client, l.work_type));
    let texts = vec![
        now_line,
        format!("Today {}", hours(snap.today_live_min)),
        join(&snap.totals.today_by_client),
        format!("This week {} of {} h", hours(snap.week_live_min), snap.week_plan_h),
        join(&snap.totals.week_by_client),
        last.clone().unwrap_or_default(),
        format!("{}{}{}", snap.open.is_some(), snap.log_folder.is_some(), snap.hide_from_capture),
        format!("{}", snap.autostart),
    ];
    let Some(items) = app.try_state::<TrayItems>() else { return };
    {
        let mut cache = items.cache.lock().expect("cache");
        if *cache == texts {
            return;
        }
        *cache = texts.clone();
    }
    let _ = items.now.set_text(&texts[0]);
    let _ = items.today.set_text(&texts[1]);
    let _ = items.today_by.set_text(&texts[2]);
    let _ = items.week.set_text(&texts[3]);
    let _ = items.week_by.set_text(&texts[4]);
    for (it, m) in items.starts.iter().zip([25, 50, 90]) {
        let _ = it.set_text(match &last {
            Some(l) => format!("Start {m} min · {l}"),
            None => format!("Start {m} min (pick a client first)"),
        });
        let _ = it.set_enabled(last.is_some());
    }
    let _ = items.stop.set_enabled(snap.open.is_some());
    let _ = items.folder.set_enabled(snap.log_folder.is_some());
    let _ = items.capture.set_checked(snap.hide_from_capture);
    let _ = items.ctx_capture.set_checked(snap.hide_from_capture);
    let _ = items.autostart.set_checked(snap.autostart);
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let tip = match &snap.open {
            Some(o) => format!("PopFocus · {} / {}", o.client, o.work_type),
            None => "PopFocus · not tracking".into(),
        };
        let _ = tray.set_tooltip(Some(tip));
    }
}

fn protect(app: &AppHandle, hide: bool) {
    for w in app.webview_windows().values() {
        let _ = w.set_content_protected(hide);
    }
}

fn set_capture(app: &AppHandle, hide: bool) {
    protect(app, hide);
    if let Ok(mut s) = app.state::<AppState>().0.lock() {
        s.cfg.hide_from_capture = hide;
        s.save_all();
    }
    let _ = app.emit("pf-changed", ());
}

fn set_window_size(app: &AppHandle, size: SizeMode) {
    let app = app.clone();
    std::thread::spawn(move || {
        blank(&app);
        arrange(&app, size);
        let _ = app.emit("pf-changed", ());
    });
}

fn quit(app: &AppHandle) {
    if let Ok(mut s) = app.state::<AppState>().0.lock() {
        // Quitting closes the running block so the log has it.
        s.stop(false);
    }
    app.exit(0);
}

/// Right-click on the bucket.
#[tauri::command]
fn context_menu(app: AppHandle) {
    if let (Some(w), Some(menu)) = (app.get_webview_window("main"), app.try_state::<ContextMenu>()) {
        let _ = w.popup_menu(&menu.0);
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    quit(&app);
}

fn on_menu(app: &AppHandle, id: &str) {
    let state = app.state::<AppState>();
    match id {
        "toggle" => toggle_window(app),
        "retro" => {
            show(app, true);
            let _ = app.emit("pf-open", "retro");
        }
        "folder" => {
            let _ = open_log_folder(app.clone(), state);
        }
        "stop" => {
            state.0.lock().expect("state").stop(false);
            let _ = app.emit("pf-changed", ());
        }
        "autostart" => {
            let al = app.autolaunch();
            let on = al.is_enabled().unwrap_or(false);
            let _ = if on { al.disable() } else { al.enable() };
        }
        "capture" => {
            let on = state.0.lock().map(|s| s.cfg.hide_from_capture).unwrap_or(true);
            set_capture(app, !on);
        }
        "hide" => {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.hide();
            }
        }
        "shrink" => set_window_size(app, SizeMode::Icon),
        // The page opens it, and asks for the size.
        "panel" => {
            let _ = app.emit("pf-open", "now");
        }
        "quit" => {
            quit(app);
            return;
        }
        x if x.starts_with("start") => {
            let m: u32 = x.trim_start_matches("start").parse().unwrap_or(25);
            let mut s = state.0.lock().expect("state");
            if let Some(l) = s.cfg.last.clone() {
                let r = s.start(StartSpec { client_id: l.client_id, type_id: l.type_id, mode: l.mode, task: String::new(), planned_min: Some(m) });
                if let Err(e) = r {
                    s.last_error = Some(e);
                }
            }
            drop(s);
            let _ = app.emit("pf-changed", ());
        }
        _ => {}
    }
    refresh_tray(app);
}

fn voice_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyS)
}

fn setup_shortcuts(app: &AppHandle, voice: bool) -> Vec<String> {
    let mut errors = Vec::new();
    for (sc, label) in [
        (Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyP), "Ctrl+Alt+P"),
        (Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyL), "Ctrl+Alt+L"),
    ] {
        if let Err(e) = app.global_shortcut().register(sc) {
            errors.push(format!("{label} is taken by another app ({e})."));
        }
    }
    if voice && app.global_shortcut().register(voice_shortcut()).is_err() {
        errors.push("Ctrl+Alt+S is taken by another app, so voice can't listen for it.".into());
    }
    errors
}

fn on_shortcut(app: &AppHandle, sc: &Shortcut) {
    if sc.matches(Modifiers::CONTROL | Modifiers::ALT, Code::KeyP) {
        toggle_window(app);
    } else if sc.matches(Modifiers::CONTROL | Modifiers::ALT, Code::KeyS) {
        // The window runs the listening, so it can show that it's listening.
        let _ = app.emit("pf-open", "voice");
    } else if sc.matches(Modifiers::CONTROL | Modifiers::ALT, Code::KeyL) {
        show(app, true);
        let _ = app.emit("pf-open", "retro");
    }
}

// ---------- The break pop-up ----------

const POPUP: &str = "popup";
const POPUP_SIZE: (f64, f64) = (348.0, 148.0);

/// A small card in the corner, only while a reminder is up. It is its own
/// window so the bucket never has to move or open, it never takes the keyboard,
/// and it is closed (not hidden) afterwards so it costs no memory.
/// Call it from a worker thread: building a window on the main thread can lock up on Windows.
fn open_popup(app: &AppHandle, reminder: Reminder, practice: bool) {
    let (theme, look, tub, hide) = {
        let st = app.state::<AppState>();
        let Ok(s) = st.0.lock() else { return };
        (s.cfg.theme, s.cfg.look, s.cfg.tub_color, s.cfg.hide_from_capture)
    };
    // A newer reminder replaces an unanswered one. The name is free again only once the old window is gone.
    if let Some(old) = app.get_webview_window(POPUP) {
        let _ = old.destroy();
        for _ in 0..20 {
            if app.get_webview_window(POPUP).is_none() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    let about = serde_json::json!({ "reminder": reminder, "theme": theme, "look": look, "tub": tub, "practice": practice });
    let built = WebviewWindowBuilder::new(app, POPUP, WebviewUrl::App("popup.html".into()))
        .title("PopFocus reminder")
        .initialization_script(format!("window.__POPUP = {about};"))
        .inner_size(POPUP_SIZE.0, POPUP_SIZE.1)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .content_protected(hide)
        .visible(false)
        .build();
    if let Err(e) = built {
        eprintln!("pop-up: {e}");
    }
}

/// The card has drawn itself. Showing it only now means a page that failed to
/// load can never sit in the corner as an invisible window that eats clicks.
#[tauri::command]
fn popup_ready(app: AppHandle) {
    let Some(w) = app.get_webview_window(POPUP) else { return };
    if let Some((x, y)) = popup_spot(&app) {
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    let _ = w.show();
}

fn popup_spot(app: &AppHandle) -> Option<(i32, i32)> {
    let main = app.get_webview_window("main")?;
    let monitors = main.available_monitors().ok()?;
    let cur = app.cursor_position().ok();
    let rect = |m: &tauri::Monitor| Rect { x: m.position().x, y: m.position().y, w: m.size().width as i32, h: m.size().height as i32 };
    let m = cur
        .and_then(|c| monitors.iter().find(|m| rect(m).contains(c.x as i32, c.y as i32)).cloned())
        .or_else(|| main.primary_monitor().ok().flatten())?;
    let work = work_of(&m);
    let bucket = if main.is_visible().unwrap_or(false) { seen(&main) } else { None };
    let k = m.scale_factor();
    Some(spot(work, ((POPUP_SIZE.0 * k) as i32, (POPUP_SIZE.1 * k) as i32), (12.0 * k) as i32, bucket))
}

fn shut_popup(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(POPUP) {
        let _ = w.destroy();
    }
}

/// The card was answered, or timed out. The label on the bucket clears with it.
#[tauri::command]
fn popup_done(app: AppHandle, reminder: Reminder, later: bool, practice: bool) {
    if later && !practice {
        snooze(&app.state(), reminder);
    }
    let _ = app.emit_to("main", "pf-event", serde_json::json!({ "kind": "care_done" }));
}

#[tauri::command]
fn close_popup(app: AppHandle) {
    shut_popup(&app);
}

/// "Show me one", and each break in the demo.
#[tauri::command]
fn try_popup(app: AppHandle, reminder: Reminder) {
    std::thread::spawn(move || open_popup(&app, reminder, true));
}

// ---------- Tick loop ----------

fn spawn_ticker(app: AppHandle) {
    let mut turn = 0u64;
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let idle = platform::idle_ms();
        let locked = platform::is_locked();
        turn += 1;
        // Looked at every few seconds, and only when a setting needs it.
        let (want_title, want_mic) = {
            let st = app.state::<AppState>();
            let Ok(s) = st.0.lock() else { continue };
            (s.cfg.suggest && !locked && idle < 60_000 && turn % 2 == 0, s.cfg.care.hold_on_calls && turn % 4 == 0)
        };
        let title = if want_title { platform::front_title() } else { None };
        let mic = if want_mic { Some(platform::mic_user()) } else { None };
        let now = now_ms();
        let clock = Local::now();
        let (events, on_return, care, popup, offer, pour, retry) = {
            let st = app.state::<AppState>();
            let Ok(mut s) = st.0.lock() else { continue };
            let cfg = s.tick_config();
            let input = TickInput { now, idle_ms: idle, locked, last_tick_ms: s.last_tick_ms };
            let events = s.tracker.tick(input, &cfg);
            if let Some(m) = mic {
                s.call = m;
            }
            let on_call = s.cfg.care.hold_on_calls && s.call.is_some();
            let offer = if want_title { s.look(now, title, on_call) } else { None };
            let monday = totals::week_start(clock.date_naive());
            let pour = s.cfg.pour
                && clock.weekday() == Weekday::Fri
                && clock.hour() >= 15
                && idle < 60_000
                && !locked
                && !on_call
                && s.cfg.poured != Some(monday)
                && s.totals.week_min >= 60.0;
            if pour {
                s.cfg.poured = Some(monday);
            }
            let plan = s.cfg.care.clone();
            let care = s.care.tick(
                &CareInput {
                    now,
                    last_tick_ms: input.last_tick_ms,
                    idle_ms: idle,
                    locked,
                    today: clock.date_naive(),
                    minute_of_day: clock.hour() * 60 + clock.minute(),
                    hold: on_call,
                },
                &plan,
            );
            s.last_tick_ms = now;
            if !events.is_empty() || now - s.last_save_ms > 15_000 {
                s.save_all();
            }
            if s.totals_day != Some(Local::now().date_naive()) {
                s.refresh_totals();
            }
            (events, s.cfg.on_return, care, s.cfg.popup, offer, pour, s.pending > 0 && now % 30_000 < 1_000)
        };
        if retry {
            let st = app.state::<AppState>();
            let mut s = st.0.lock().expect("state");
            if let Some(log) = s.logger() {
                if log.flush_pending().is_ok() {
                    s.last_error = None;
                    s.refresh_totals();
                }
                s.pending = log.pending().len();
            }
        }
        for e in &events {
            match e {
                Event::Alarm => show(&app, false),
                // Never open or un-hide the bucket unless the person chose that (v0.2 did, and it was a nuisance).
                Event::Returned { .. } if on_return == OnReturn::Open => show(&app, false),
                Event::Returned { .. } if on_return == OnReturn::Off => continue,
                _ => {}
            }
            let _ = app.emit("pf-event", e);
        }
        // A break reminder changes what the label says. It never opens, moves or focuses the bucket;
        // people who want more turn on a sound or the card in the corner.
        if let Some(r) = care {
            let _ = app.emit("pf-event", serde_json::json!({ "kind": "care", "reminder": r }));
            if popup {
                let app = app.clone();
                std::thread::spawn(move || open_popup(&app, r, false));
            }
        }
        if let Some((o, client)) = offer {
            let _ = app.emit("pf-event", serde_json::json!({ "kind": "suggest", "client_id": o.client_id, "client": client, "reason": o.reason, "since_ms": o.since_ms }));
        }
        if pour {
            let _ = app.emit("pf-event", serde_json::json!({ "kind": "pour" }));
        }
        if !events.is_empty() || now % 60_000 < 1_000 {
            refresh_tray(&app);
        }
    });
}

// ---------- Entry point ----------

/// `popfocus --mcp`: answer Claude over stdin and stdout, no window.
pub fn serve_mcp() {
    mcp_main::serve(VERSION);
}

pub fn run() {
    let shortcuts = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, sc, ev| {
            if ev.state() == ShortcutState::Pressed {
                on_shortcut(app, sc);
            }
        })
        .build();

    tauri::Builder::default()
        // A second copy would write the same log twice: focus the first instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show(app, true)))
        .plugin(shortcuts)
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // One handler for the tray menu and the bucket's right-click menu.
        .on_menu_event(|app, ev| on_menu(app, ev.id().as_ref()))
        .setup(|app| {
            let handle = app.handle().clone();
            let dir = app.path().app_data_dir()?;
            let paths = Paths::new(dir);
            let cfg: Config = store::load_json(&paths.config()).unwrap_or_default();
            let tax: Taxonomy = store::load_json(&paths.taxonomy()).unwrap_or_else(Taxonomy::starter);
            let saved: Option<store::Saved> = store::load_json(&paths.state());
            let mut inner = Inner {
                paths,
                cfg,
                tax,
                tracker: Tracker::default(),
                care: Care::default(),
                habits: Habits::default(),
                suggester: Suggester::default(),
                sure_until_ms: 0,
                call: None,
                totals: Totals::default(),
                totals_day: None,
                last_error: None,
                shortcut_errors: vec![],
                last_tick_ms: now_ms(),
                last_save_ms: 0,
                pending: 0,
                copied: vec![],
                last_logged: None,
            };
            inner.habits = store::load_json(&inner.paths.habits()).unwrap_or_default();
            // A block left open by a crash or power cut ends where PopFocus last saw it.
            if let Some(saved) = saved {
                inner.tracker = saved.tracker;
                if inner.tracker.open.is_some() && now_ms() - saved.last_seen_ms > 120_000 {
                    let seen = saved.last_seen_ms;
                    inner.tracker.pause(seen, now_ms(), popfocus_core::PauseReason::Sleep);
                    if let Some(c) = inner.tracker.stop(now_ms()) {
                        inner.write(c, "timer");
                    }
                }
            }
            // First run of 0.7.1 or later: setup may have been redone after the lists were lost.
            if inner.cfg.log_folder.as_ref().is_some_and(|f| f.is_dir() && !f.join(store::SETTINGS_COPY).exists()) {
                inner.recover(false);
            }
            inner.pending = inner.logger().map(|l| l.pending().len()).unwrap_or(0);
            inner.refresh_totals();
            inner.save_all();
            let size = inner.cfg.size;
            // Nothing private on the setup screen, and people need to be able to show it to someone.
            let protect = inner.cfg.hide_from_capture && inner.cfg.log_folder.is_some();
            let voice = inner.cfg.voice;
            app.manage(AppState(Mutex::new(inner)));
            app.manage(HitRegions(Mutex::new(Vec::new())));
            app.manage(Desk(Mutex::new(DeskState { view: View::default(), win: (0, 0), home: None, ready_ms: 0 })));

            let errs = setup_shortcuts(&handle, voice);
            app.state::<AppState>().0.lock().expect("state").shortcut_errors = errs;

            let (menu, ctx, items) = build_menus(&handle)?;
            app.manage(items);
            app.manage(ContextMenu(ctx));
            TrayIconBuilder::with_id(TRAY_ID)
                .icon(app.default_window_icon().cloned().expect("bundled icon"))
                .tooltip("PopFocus")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, ev| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                        toggle_window(tray.app_handle());
                    }
                })
                .build(app)?;

            if let Some(w) = app.get_webview_window("main") {
                // Hidden from screen sharing and recording by default (decision D4).
                let _ = w.set_content_protected(protect);
                arrange(&handle, size);
                let _ = w.show();
                let h2 = handle.clone();
                w.on_window_event(move |ev| {
                    if let WindowEvent::CloseRequested { api, .. } = ev {
                        api.prevent_close();
                        if let Some(w) = h2.get_webview_window("main") {
                            let _ = w.hide();
                        }
                    }
                });
            }
            refresh_tray(&handle);
            spawn_click_through(handle.clone());
            spawn_ticker(handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            first_run,
            folder_entries,
            set_folder,
            start,
            quick,
            stop,
            abandon,
            toggle_pause,
            relabel,
            add_item,
            update_item,
            set_quick,
            retro,
            set_size,
            set_settings,
            import_preset,
            open_log_folder,
            hide_window,
            set_hit_regions,
            context_menu,
            snooze_care,
            popup_ready,
            popup_done,
            close_popup,
            try_popup,
            accept_suggestion,
            refuse_suggestion,
            forget_habits,
            listen,
            week_view,
            fill_gap,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running PopFocus");
}
