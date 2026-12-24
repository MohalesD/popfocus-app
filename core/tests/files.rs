use std::fs;
use popfocus_core::{files::{backup_of, load, save}, week::{read_rows, rebuild, usual_pairs}, Taxonomy};

fn dir(n: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("pf-files-{n}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(&d).unwrap();
    d
}

#[test]
fn a_damaged_settings_file_never_means_starting_over() {
    let p = dir("damaged").join("config.json");
    save(&p, &vec![1]).unwrap();
    save(&p, &vec![1, 2]).unwrap();
    // What Windows leaves after a power cut: the right length, all zeros.
    for junk in [vec![0u8; 40], vec![], b"{\"user\": \"M".to_vec()] {
        fs::write(&p, &junk).unwrap();
        assert_eq!(load::<Vec<i32>>(&p), Some(vec![1]));
    }
    // Saving over the damage keeps the good copy good.
    save(&p, &vec![3]).unwrap();
    assert_eq!(load::<Vec<i32>>(&p), Some(vec![3]));
    assert_eq!(load::<Vec<i32>>(&backup_of(&p)), Some(vec![1]));
    fs::remove_file(&p).unwrap();
    assert_eq!(load::<Vec<i32>>(&p), Some(vec![1]));
}

#[test]
fn a_new_person_still_gets_setup() {
    assert_eq!(load::<Vec<i32>>(&dir("new").join("config.json")), None);
}

#[test]
fn the_log_brings_lost_clients_back_under_their_old_ids() {
    let p = dir("rebuild").join("log.csv");
    let row = |d: &str, c: &str, cid: &str, min: u32, mode: &str| format!("{d},{d}T09:00:00-05:00,{d}T10:00:00-05:00,{min},{c},{cid},Build,build,{mode}\n");
    fs::write(&p, format!("date,start_iso,end_iso,elapsed_min,client,client_id,work_type,type_id,mode\n{}{}{}{}",
        row("2026-12-01", "Marlow", "marlow", 60, "attended"), row("2026-12-02", "MARLOW Co", "marlow", 60, "supervising"),
        row("2026-12-03", "Heron", "heron-2", 30, "attended"), row("2026-12-03", "Work", "work", 5, "attended"))).unwrap();
    let mut t = Taxonomy::starter();
    let rows = read_rows(&p, &t).unwrap();
    assert_eq!(rebuild(&mut t, &rows), 3);
    assert_eq!((t.name_of("marlow"), t.name_of("heron-2"), t.name_of("build")), ("MARLOW Co".into(), "Heron".into(), "Build".into()));
    assert_eq!(rebuild(&mut t, &rows), 0);
    assert_eq!(usual_pairs(&rows, 2), [("marlow".into(), "build".into(), "supervising".into()), ("heron-2".into(), "build".into(), "attended".into())]);
}
