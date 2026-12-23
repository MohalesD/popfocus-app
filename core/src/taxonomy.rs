//! Clients and work types: two open, user-owned lists. Nothing is hardcoded.
//! Every item gets a stable id (a slug made once, on creation). Reports group
//! on the id, so renaming never splits a client in two.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Client,
    Type,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    pub kind: Kind,
    pub name: String,
    #[serde(default)]
    pub archived: bool,
    /// Logged as normal, dropped by readers by default (Personal, Learning).
    #[serde(default)]
    pub excluded: bool,
    #[serde(default)]
    pub lane: Option<String>,
    /// Earlier names, so old rows still resolve to this item.
    #[serde(default)]
    pub aliases: Vec<String>,
    /// Epoch ms of last use, for most-recently-used order.
    #[serde(default)]
    pub last_used: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Taxonomy {
    pub items: Vec<Item>,
}

#[derive(Debug, PartialEq)]
pub enum TaxError {
    EmptyName,
    TooLong,
    Duplicate(String),
    NotFound,
}

impl std::fmt::Display for TaxError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            TaxError::EmptyName => write!(f, "Name can't be empty."),
            TaxError::TooLong => write!(f, "Keep names to 40 characters."),
            TaxError::Duplicate(n) => write!(f, "\"{n}\" already exists."),
            TaxError::NotFound => write!(f, "That item no longer exists."),
        }
    }
}

pub fn slugify(name: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in name.chars().flat_map(|c| c.to_lowercase()) {
        if c.is_ascii_alphanumeric() {
            out.push(c);
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    let s = out.trim_matches('-').to_string();
    if s.is_empty() { "item".to_string() } else { s }
}

impl Taxonomy {
    /// The neutral list a teammate's first run starts with.
    pub fn starter() -> Self {
        let mut t = Taxonomy::default();
        for (k, n, ex) in [
            (Kind::Client, "Work", false),
            (Kind::Client, "Personal", true),
            (Kind::Type, "General", false),
            (Kind::Type, "Admin", false),
            (Kind::Type, "Learning", true),
        ] {
            let id = t.add(k, n, 0).expect("starter names are valid");
            t.set_excluded(&id, ex).unwrap();
        }
        t
    }

    pub fn get(&self, id: &str) -> Option<&Item> {
        self.items.iter().find(|i| i.id == id)
    }

    fn get_mut(&mut self, id: &str) -> Option<&mut Item> {
        self.items.iter_mut().find(|i| i.id == id)
    }

    /// True if the id exists, is of this kind, and is not archived.
    pub fn is_active(&self, id: &str, kind: Kind) -> bool {
        self.get(id).map(|i| i.kind == kind && !i.archived).unwrap_or(false)
    }

    pub fn name_of(&self, id: &str) -> String {
        self.get(id).map(|i| i.name.clone()).unwrap_or_else(|| id.to_string())
    }

    pub fn lane_of(&self, id: &str) -> Option<String> {
        self.get(id).and_then(|i| i.lane.clone()).filter(|l| !l.is_empty())
    }

    pub fn is_excluded(&self, id: &str) -> bool {
        self.get(id).map(|i| i.excluded).unwrap_or(false)
    }

    fn clean(name: &str) -> Result<String, TaxError> {
        let n: String = name.split_whitespace().collect::<Vec<_>>().join(" ");
        if n.is_empty() {
            return Err(TaxError::EmptyName);
        }
        if n.chars().count() > 40 {
            return Err(TaxError::TooLong);
        }
        Ok(n)
    }

    /// Add an item. Ids are unique across both lists and never reused.
    pub fn add(&mut self, kind: Kind, name: &str, now: i64) -> Result<String, TaxError> {
        let name = Self::clean(name)?;
        if let Some(existing) = self
            .items
            .iter_mut()
            .find(|i| i.kind == kind && i.name.eq_ignore_ascii_case(&name))
        {
            if existing.archived {
                // Re-adding an archived name brings the same item back.
                existing.archived = false;
                existing.last_used = now;
                return Ok(existing.id.clone());
            }
            return Err(TaxError::Duplicate(name));
        }
        let base = slugify(&name);
        let mut id = base.clone();
        let mut n = 2;
        while self.items.iter().any(|i| i.id == id) {
            id = format!("{base}-{n}");
            n += 1;
        }
        self.items.push(Item {
            id: id.clone(),
            kind,
            name,
            archived: false,
            excluded: false,
            lane: None,
            aliases: vec![],
            last_used: now,
        });
        Ok(id)
    }

    pub fn rename(&mut self, id: &str, new_name: &str) -> Result<(), TaxError> {
        let new_name = Self::clean(new_name)?;
        let kind = self.get(id).ok_or(TaxError::NotFound)?.kind;
        if self
            .items
            .iter()
            .any(|i| i.id != id && i.kind == kind && i.name.eq_ignore_ascii_case(&new_name))
        {
            return Err(TaxError::Duplicate(new_name));
        }
        let item = self.get_mut(id).ok_or(TaxError::NotFound)?;
        if item.name != new_name {
            let old = std::mem::replace(&mut item.name, new_name);
            if !item.aliases.contains(&old) {
                item.aliases.push(old);
            }
        }
        Ok(())
    }

    pub fn set_archived(&mut self, id: &str, v: bool) -> Result<(), TaxError> {
        self.get_mut(id).ok_or(TaxError::NotFound)?.archived = v;
        Ok(())
    }

    pub fn set_excluded(&mut self, id: &str, v: bool) -> Result<(), TaxError> {
        self.get_mut(id).ok_or(TaxError::NotFound)?.excluded = v;
        Ok(())
    }

    pub fn set_lane(&mut self, id: &str, lane: Option<String>) -> Result<(), TaxError> {
        self.get_mut(id).ok_or(TaxError::NotFound)?.lane = lane.filter(|l| !l.trim().is_empty());
        Ok(())
    }

    pub fn touch(&mut self, id: &str, now: i64) {
        if let Some(i) = self.get_mut(id) {
            i.last_used = now;
        }
    }

    /// Active items of one kind, most recently used first.
    pub fn list(&self, kind: Kind) -> Vec<&Item> {
        let mut v: Vec<&Item> = self.items.iter().filter(|i| i.kind == kind && !i.archived).collect();
        v.sort_by(|a, b| b.last_used.cmp(&a.last_used).then(a.name.cmp(&b.name)));
        v
    }

    /// Merge a preset file (plain JSON, same shape as taxonomy.json). Items whose
    /// name already exists are updated (lane, excluded); new ones are added.
    pub fn import(&mut self, preset: &Taxonomy, now: i64) -> usize {
        let mut added = 0;
        for p in &preset.items {
            let id = match self
                .items
                .iter()
                .find(|i| i.kind == p.kind && i.name.eq_ignore_ascii_case(&p.name))
            {
                Some(i) => i.id.clone(),
                None => match self.add(p.kind, &p.name, now) {
                    Ok(id) => {
                        added += 1;
                        id
                    }
                    Err(_) => continue,
                },
            };
            let _ = self.set_excluded(&id, p.excluded);
            if p.lane.is_some() {
                let _ = self.set_lane(&id, p.lane.clone());
            }
        }
        added
    }
}
