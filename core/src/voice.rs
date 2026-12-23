//! What can be said, and what it does. The recognizer is given exactly these
//! phrases, so it never writes down anything else that was said.

use serde::Serialize;

use crate::taxonomy::{Kind, Taxonomy};

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "do", rename_all = "snake_case")]
pub enum Spoken {
    Ticket { index: usize },
    Client { client_id: String },
    Pause,
    Resume,
    Stop,
}

const NUMBERS: [&str; 6] = ["one", "two", "three", "four", "five", "six"];

/// (phrase, action). `tickets` are (slot, client id, type id).
pub fn phrases(tax: &Taxonomy, tickets: &[(usize, String, String)]) -> Vec<(String, Spoken)> {
    let mut out: Vec<(String, Spoken)> = vec![];
    let mut add = |p: String, s: Spoken| {
        if !out.iter().any(|(q, _)| *q == p) {
            out.push((p, s));
        }
    };
    let openers = ["", "switch to ", "switching to ", "now switching to ", "start "];
    // A client and work type together is the most exact, so it goes first.
    for (i, c, t) in tickets {
        for o in openers {
            add(format!("{o}{} {}", tax.name_of(c), tax.name_of(t)).to_lowercase(), Spoken::Ticket { index: *i });
        }
        if let Some(n) = NUMBERS.get(*i) {
            add(format!("ticket {n}"), Spoken::Ticket { index: *i });
        }
    }
    for c in tax.list(Kind::Client) {
        // Just the name: its first ticket if it has one, else its usual work type.
        let act = tickets.iter().find(|(_, id, _)| *id == c.id).map(|(i, _, _)| Spoken::Ticket { index: *i }).unwrap_or(Spoken::Client { client_id: c.id.clone() });
        for o in openers {
            add(format!("{o}{}", c.name).to_lowercase(), act.clone());
        }
    }
    for (p, s) in [("pause", Spoken::Pause), ("take a break", Spoken::Pause), ("resume", Spoken::Resume), ("keep going", Spoken::Resume), ("stop", Spoken::Stop), ("stop the timer", Spoken::Stop)] {
        add(p.into(), s);
    }
    out
}
