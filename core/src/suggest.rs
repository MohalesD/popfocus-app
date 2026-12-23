//! "Green Heron?" Guess the client from the window in front, on this PC only.
//!
//! Two kinds of evidence: the client's name in the window title, and words
//! that keep turning up while the person is on that client. Titles are never
//! stored. Words are kept as one-way numbers, so the file can't be read back.

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};

use crate::min_ms;
use crate::taxonomy::{Kind, Taxonomy};

const MAX_WORDS: usize = 4000;
/// Too common to mean anything, or part of the app's own name.
const NOISE: &[&str] = &[
    "the", "and", "for", "with", "from", "new", "tab", "page", "home", "file", "edit", "view", "untitled", "document", "google", "chrome", "microsoft", "edge",
    "firefox", "mozilla", "word", "excel", "powerpoint", "outlook", "teams", "zoom", "meeting", "visual", "studio", "code", "claude", "chatgpt", "notepad",
    "explorer", "slack", "inbox", "gmail", "mail", "com", "www", "http", "https", "docs", "sheets", "drive", "github", "pull", "request", "saved", "personal",
    "work", "general", "admin", "learning", "profile", "and", "more", "pages", "pdf", "docx", "xlsx",
];
/// Titles that say "don't look".
const PRIVATE: &[&str] = &["inprivate", "incognito", "private browsing"];

fn hash(s: &str) -> u64 {
    // FNV-1a: small, stable across versions, and one-way enough for loose words.
    s.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| (h ^ b as u64).wrapping_mul(0x0100_0000_01b3))
}

/// The words of a title worth noticing. Empty for private browsing.
pub fn words(title: &str) -> Vec<String> {
    let low = title.to_lowercase();
    if PRIVATE.iter().any(|p| low.contains(p)) {
        return vec![];
    }
    let mut v: Vec<String> = low
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 3 && !w.chars().all(|c| c.is_ascii_digit()) && !NOISE.contains(w))
        .map(str::to_string)
        .collect();
    v.sort();
    v.dedup();
    v
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Habits {
    seen: HashMap<u64, BTreeMap<String, u32>>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Guess {
    pub client_id: String,
    /// Plain words for "why?", built from the title on screen right now.
    pub reason: String,
}

impl Habits {
    pub fn learn(&mut self, client_id: &str, title: &str) {
        for w in words(title) {
            let h = hash(&w);
            if self.seen.len() >= MAX_WORDS && !self.seen.contains_key(&h) {
                // Forget words that never repeated before refusing new ones.
                self.seen.retain(|_, m| m.values().sum::<u32>() > 1);
                if self.seen.len() >= MAX_WORDS {
                    return;
                }
            }
            *self.seen.entry(h).or_default().entry(client_id.to_string()).or_default() += 1;
        }
    }

    pub fn len(&self) -> usize {
        self.seen.len()
    }
    pub fn is_empty(&self) -> bool {
        self.seen.is_empty()
    }

    pub fn guess(&self, title: &str, tax: &Taxonomy) -> Option<Guess> {
        let ws = words(title);
        if ws.is_empty() {
            return None;
        }
        // 1. A client's own name (or an old one) in the title. Longest name wins.
        let flat = format!(" {} ", title.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" "));
        let mut best: Option<(usize, &str, &str)> = None;
        for c in tax.list(Kind::Client) {
            for n in std::iter::once(&c.name).chain(&c.aliases) {
                let low = n.to_lowercase();
                let name = low.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
                if name.chars().count() < 3 || NOISE.contains(&name.as_str()) || !flat.contains(&format!(" {name} ")) {
                    continue;
                }
                if best.is_none_or(|b| name.len() > b.0) {
                    best = Some((name.len(), &c.id, &c.name));
                }
            }
        }
        if let Some((_, id, name)) = best {
            return Some(Guess { client_id: id.into(), reason: format!("{name} is in the window's title") });
        }
        // 2. Words that nearly always mean one client. Two must agree and none may point elsewhere.
        let mut votes: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        for w in &ws {
            let Some(m) = self.seen.get(&hash(w)) else { continue };
            let total: u32 = m.values().sum();
            if let Some((c, n)) = m.iter().max_by_key(|(_, n)| **n) {
                if *n >= 4 && *n as f64 / total as f64 >= 0.85 && tax.is_active(c, Kind::Client) {
                    votes.entry(c).or_default().push(w);
                }
            }
        }
        if votes.len() != 1 {
            return None;
        }
        let (c, w) = votes.into_iter().next()?;
        (w.len() >= 2).then(|| Guess { client_id: c.into(), reason: format!("\"{}\" usually means {}", w[0], tax.name_of(c)) })
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Suggestion {
    pub client_id: String,
    pub reason: String,
    /// When the matching work began: accepting can start the block there.
    pub since_ms: i64,
}

/// Decides when a guess is steady enough to be worth interrupting for.
#[derive(Default)]
pub struct Suggester {
    held: Option<(Guess, i64, i64)>, // guess, first seen, last seen
    muted: HashMap<String, (i64, u32)>,
    offered: Option<String>,
}

impl Suggester {
    /// `current` is the client being tracked, if any. Returns each suggestion once.
    pub fn tick(&mut self, now: i64, guess: Option<Guess>, current: Option<&str>) -> Option<Suggestion> {
        match (guess, &mut self.held) {
            (Some(g), Some((h, _, last))) if h.client_id == g.client_id => {
                *last = now;
                *h = g;
            }
            (Some(g), held) => {
                *held = Some((g, now, now));
                self.offered = None;
            }
            // A quick look elsewhere doesn't break the streak.
            (None, Some((_, _, last))) if now - *last > 45_000 => self.held = None,
            _ => {}
        }
        let (g, first, last) = self.held.as_ref()?;
        if current == Some(g.client_id.as_str()) {
            self.held = None;
            return None;
        }
        let steady = if current.is_some() { 60_000 } else { 20_000 };
        let muted = self.muted.get(&g.client_id).is_some_and(|(until, _)| now < *until);
        if last - first < steady || muted || self.offered.as_deref() == Some(&g.client_id) {
            return None;
        }
        self.offered = Some(g.client_id.clone());
        Some(Suggestion { client_id: g.client_id.clone(), reason: g.reason.clone(), since_ms: *first })
    }

    /// "No": quiet about this client for half an hour, then for the day.
    pub fn refuse(&mut self, client_id: &str, now: i64) {
        let e = self.muted.entry(client_id.to_string()).or_default();
        if now - e.0 > min_ms(600) {
            e.1 = 0;
        }
        e.1 += 1;
        e.0 = now + min_ms(if e.1 >= 2 { 600 } else { 30 });
        self.held = None;
    }
}
