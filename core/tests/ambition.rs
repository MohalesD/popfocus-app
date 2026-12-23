use chrono::NaiveDate;
use popfocus_core::mcp::{handle, Context};
use popfocus_core::suggest::{words, Guess, Habits, Suggester};
use popfocus_core::taxonomy::Kind;
use popfocus_core::voice::{phrases, Spoken};
use popfocus_core::week::{gaps, read_rows, sum_by};
use popfocus_core::{Mode, PauseReason, StartSpec, Taxonomy, Tracker};
use serde_json::Value;

const M: i64 = 60_000;

fn tax() -> Taxonomy {
    let mut t = Taxonomy::starter();
    for n in ["MARLOW", "Green Heron", "Pinewood"] {
        t.add(Kind::Client, n, 1).unwrap();
    }
    t.add(Kind::Type, "Build", 1).unwrap();
    t
}
fn d(s: &str) -> NaiveDate {
    s.parse().unwrap()
}

// ---- suggestions ----

#[test]
fn a_client_name_in_the_title_is_enough_but_generic_names_are_not() {
    let (h, t) = (Habits::default(), tax());
    assert_eq!(h.guess("Offer letter - Green Heron - Word", &t).unwrap().client_id, "green-heron");
    assert_eq!(h.guess("GREEN-HERON_handbook.docx", &t).unwrap().client_id, "green-heron");
    assert!(h.guess("Greenheronwood estates", &t).is_none());
    // Edge puts the profile name in every title.
    assert!(h.guess("News and 3 more pages - Personal - Microsoft Edge", &t).is_none());
    assert!(h.guess("Green Heron - InPrivate", &t).is_none());
}

#[test]
fn renamed_clients_still_match_their_old_name() {
    let mut t = tax();
    t.rename("marlow", "Marlow Group").unwrap();
    assert_eq!(Habits::default().guess("MARLOW handbook", &t).unwrap().client_id, "marlow");
}

#[test]
fn it_learns_words_needs_two_and_drops_shared_ones() {
    let (mut h, t) = (Habits::default(), tax());
    for _ in 0..5 {
        h.learn("green-heron", "Catalog payroll recap");
        h.learn("marlow", "Sam onboarding recap");
    }
    let g = h.guess("catalog payroll draft", &t).unwrap();
    assert_eq!(g.client_id, "green-heron");
    assert!(g.reason.contains("usually means Green Heron"));
    assert!(h.guess("catalog", &t).is_none(), "one word is not enough");
    assert!(h.guess("recap", &t).is_none(), "shared words mean nothing");
    assert!(h.guess("catalog payroll sam onboarding", &t).is_none(), "mixed signals");
}

#[test]
fn what_it_learned_cannot_be_read_back() {
    let mut h = Habits::default();
    h.learn("marlow", "Secret Severance Agreement");
    let saved = serde_json::to_string(&h).unwrap().to_lowercase();
    for w in words("Secret Severance Agreement") {
        assert!(!saved.contains(&w));
    }
    let back: Habits = serde_json::from_str(&saved).unwrap();
    assert_eq!(back.len(), 3);
}

#[test]
fn it_waits_until_you_have_settled_and_asks_once() {
    let g = || Some(Guess { client_id: "green-heron".into(), reason: "x".into() });
    let mut s = Suggester::default();
    let mut hits = vec![];
    for sec in 0..180 {
        // A ten second look at something else in the middle.
        let seen = if (30..40).contains(&sec) { None } else { g() };
        if let Some(x) = s.tick(sec * 1000, seen, Some("marlow")) {
            hits.push((sec, x.since_ms));
        }
    }
    assert_eq!(hits, vec![(60, 0)]);
    // Nothing running: it asks sooner. Already on it: never.
    let mut s = Suggester::default();
    assert_eq!((0..60).find(|x| s.tick(x * 1000, g(), None).is_some()), Some(20));
    let mut s = Suggester::default();
    assert!((0..200).all(|x| s.tick(x * 1000, g(), Some("green-heron")).is_none()));
}

#[test]
fn no_means_no() {
    let g = || Some(Guess { client_id: "green-heron".into(), reason: "x".into() });
    let mut s = Suggester::default();
    let mut asked = vec![];
    for min in 0..500 {
        for q in 0..4 {
            let now = min * M + q * 15_000;
            if s.tick(now, g(), None).is_some() {
                asked.push(min);
                s.refuse("green-heron", now);
            }
        }
    }
    assert_eq!(asked.len(), 2, "{asked:?}");
    assert!(asked[1] - asked[0] >= 30);
}

#[test]
fn accepting_starts_when_the_work_began_with_no_gap_or_overlap() {
    let spec = |c: &str| StartSpec { client_id: c.into(), type_id: "build".into(), mode: Mode::Attended, task: String::new(), planned_min: None };
    let mut t = Tracker::default();
    t.start(spec("marlow"), 0);
    let c = t.start_from(spec("green-heron"), 8 * M, 10 * M).unwrap();
    assert_eq!((c.end_ms, c.elapsed_ms, t.open.as_ref().unwrap().started_ms), (8 * M, 8 * M, 8 * M));
    // It can't reach back past a pause.
    let mut t = Tracker::default();
    t.start(spec("marlow"), 0);
    t.pause(5 * M, 5 * M, PauseReason::User);
    t.resume(9 * M);
    let c = t.start_from(spec("green-heron"), 2 * M, 12 * M).unwrap();
    assert_eq!((c.end_ms, c.elapsed_ms, c.paused_ms), (9 * M, 5 * M, 4 * M));
}

// ---- voice ----

#[test]
fn you_can_say_it_the_way_mo_said_it() {
    let t = tax();
    let tickets = vec![(0, "marlow".into(), "admin".into()), (1, "green-heron".into(), "build".into()), (3, "green-heron".into(), "admin".into())];
    let p = phrases(&t, &tickets);
    let say = |s: &str| p.iter().find(|(q, _)| q == s).map(|(_, a)| a.clone());
    assert_eq!(say("now switching to green heron"), Some(Spoken::Ticket { index: 1 }));
    assert_eq!(say("green heron admin"), Some(Spoken::Ticket { index: 3 }));
    assert_eq!(say("ticket four"), Some(Spoken::Ticket { index: 3 }));
    assert_eq!(say("switch to pinewood"), Some(Spoken::Client { client_id: "pinewood".into() }));
    assert_eq!(say("pause"), Some(Spoken::Pause));
    let mut q: Vec<_> = p.iter().map(|x| &x.0).collect();
    q.sort();
    q.dedup();
    assert_eq!(q.len(), p.len(), "one meaning per phrase");
}

// ---- the week, and Claude ----

const HEAD: &str = "date,start_iso,end_iso,planned_min,elapsed_min,paused_min,status,client,client_id,work_type,type_id,project,billable,lane,mode,task,source,user,app_version\n";
fn row(day: &str, a: &str, b: &str, min: &str, c: &str, mode: &str, src: &str) -> String {
    format!("{day},{day}T{a}:00-05:00,{day}T{b}:00-05:00,,{min},0.0,completed,{c},{c},Build,build,,,,{mode},\"memo, v2\",{src},Mo,0.4.0\n")
}
fn log() -> tempfile::NamedTempFile {
    let f = tempfile::NamedTempFile::new().unwrap();
    let rows = [
        row("2026-12-21", "09:00", "10:00", "60.0", "marlow", "attended", "timer"),
        row("2026-12-21", "10:05", "12:00", "115.0", "green-heron", "supervising", "timer"),
        row("2026-12-21", "13:15", "14:00", "45.0", "marlow", "attended", "retro"),
        row("2026-12-21", "13:30", "13:40", "10.0", "personal", "attended", "timer"),
        row("2026-12-22", "09:00", "09:30", "30.0", "marlow", "attended", "timer"),
        row("2026-12-20", "09:00", "09:30", "30.0", "marlow", "attended", "timer"),
        "2026-12-22,broken\n".to_string(),
    ];
    std::fs::write(f.path(), HEAD.to_string() + &rows.concat()).unwrap();
    f
}

#[test]
fn gaps_sit_between_blocks_only() {
    let f = log();
    let rows = read_rows(f.path(), &tax()).unwrap();
    let g = gaps(&rows, d("2026-12-21"), d("2026-12-27"), &[]);
    assert_eq!(g.len(), 1);
    assert_eq!(g[0].minutes, 75);
    assert!(gaps(&rows, d("2026-12-21"), d("2026-12-27"), &[g[0].start_ms]).is_empty());
    assert_eq!(sum_by(&rows, &tax(), |r| r.client.clone())[0], ("MARLOW".into(), 165.0));
}

fn ask(req: &str) -> Value {
    let f = log();
    let load = || Ok(Context { rows: read_rows(f.path(), &tax())?, tax: tax(), today: d("2026-12-22"), week_plan_h: 40, running: Some("MARLOW / Build, 5 min".into()), version: "t".into() });
    serde_json::from_str(&handle(req, &load, "0.4.0").unwrap()).unwrap()
}

#[test]
fn claude_can_connect_and_ask() {
    let r = ask(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}"#);
    assert_eq!(r["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(ask(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}"#)["result"]["protocolVersion"], "2025-11-25");
    let t = ask(r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#);
    assert!(t["result"]["tools"].as_array().unwrap().iter().all(|t| t["annotations"]["readOnlyHint"] == true));
    let c = ask(r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"friday_close","arguments":{}}}"#);
    let s = &c["result"]["structuredContent"];
    assert_eq!(s["total_hours"], 4.2);
    assert_eq!(s["by_client"][0]["name"], "MARLOW");
    assert_eq!(s["supervising_percent"], 46.0);
    assert_eq!(s["untracked_gap_hours"], 1.3);
    assert_eq!(s["gaps"][0], serde_json::json!({ "date": "2026-12-21", "from": "12:00", "to": "13:15", "minutes": 75 }));
    let e = ask(r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"entries","arguments":{"client":"marlow","limit":1}}}"#);
    assert_eq!((e["result"]["structuredContent"]["matching"].as_i64(), e["result"]["structuredContent"]["entries"][0]["task"].as_str()), (Some(3), Some("memo, v2")));
}

#[test]
fn claude_gets_clear_errors_and_notifications_get_silence() {
    assert_eq!(ask(r#"{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"hours","arguments":{"from":"last week"}}}"#)["result"]["isError"], true);
    assert_eq!(ask(r#"{"jsonrpc":"2.0","id":6,"method":"nope"}"#)["error"]["code"], -32601);
    assert_eq!(ask("{")["error"]["code"], -32700);
    assert!(handle(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#, &|| Err("x".into()), "0").is_none());
}

#[test]
fn claude_gets_ready_made_commands() {
    let l = ask(r#"{"jsonrpc":"2.0","id":7,"method":"prompts/list"}"#);
    let names: Vec<_> = l["result"]["prompts"].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap().to_string()).collect();
    assert_eq!(names, ["today", "week", "gaps", "invoice"]);
    let g = ask(r#"{"jsonrpc":"2.0","id":8,"method":"prompts/get","params":{"name":"gaps"}}"#);
    assert!(g["result"]["messages"][0]["content"]["text"].as_str().unwrap().contains("friday_close"));
    assert_eq!(ask(r#"{"jsonrpc":"2.0","id":9,"method":"prompts/get","params":{"name":"nope"}}"#)["error"]["code"], -32602);
}

#[test]
fn an_old_log_keeps_its_name() {
    let d = tempfile::tempdir().unwrap();
    let now = popfocus_core::logger::csv_in(d.path());
    assert!(now.ends_with("popfocus-time-log.csv"));
    std::fs::write(d.path().join("poprouser-time-log.csv"), HEAD).unwrap();
    assert!(popfocus_core::logger::csv_in(d.path()).ends_with("poprouser-time-log.csv"));
}
