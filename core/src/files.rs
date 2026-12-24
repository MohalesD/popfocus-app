//! Small JSON files that must survive a power cut, a forced restart or another
//! program holding them open. Losing config.json to one bad read is what sent
//! people back to the setup screen in 0.7.0 and earlier.

use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{de::DeserializeOwned, Serialize};

fn beside(p: &Path, ext: &str) -> PathBuf {
    let mut s = p.as_os_str().to_owned();
    s.push(ext);
    PathBuf::from(s)
}

/// The last good copy, kept beside the file.
pub fn backup_of(p: &Path) -> PathBuf {
    beside(p, ".bak")
}

/// Read, waiting out a program that has the file open for a moment.
fn read(p: &Path) -> io::Result<Vec<u8>> {
    let mut tries = 0;
    loop {
        match fs::read(p) {
            Err(e) if e.kind() != ErrorKind::NotFound && tries < 10 => {
                tries += 1;
                std::thread::sleep(Duration::from_millis(100));
            }
            r => return r,
        }
    }
}

/// The file, or its last good copy if the file is missing, damaged or locked.
pub fn load<T: DeserializeOwned>(p: &Path) -> Option<T> {
    [p.to_path_buf(), backup_of(p)].iter().find_map(|f| serde_json::from_slice(&read(f).ok()?).ok())
}

/// Written to the disk itself before it takes the old file's place.
pub fn write(p: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(d) = p.parent() {
        fs::create_dir_all(d)?;
    }
    let tmp = beside(p, ".tmp");
    let mut f = File::create(&tmp)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    drop(f);
    fs::rename(tmp, p)
}

/// Save, keeping the version it replaces. Nothing is written if nothing changed.
/// A damaged file is set aside, never thrown away.
pub fn save<T: Serialize>(p: &Path, v: &T) -> io::Result<()> {
    let new = serde_json::to_vec_pretty(v).map_err(io::Error::other)?;
    match read(p) {
        Ok(old) if old == new => return Ok(()),
        Ok(old) if serde_json::from_slice::<serde_json::Value>(&old).is_ok() => write(&backup_of(p), &old)?,
        Ok(old) => write(&beside(p, ".damaged"), &old)?,
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(e), // still locked: leave it be, the next save tries again
    }
    write(p, &new)
}
