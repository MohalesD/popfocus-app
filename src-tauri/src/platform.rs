//! What PopFocus asks Windows. Always: how long since the last keyboard or
//! mouse input, and whether the screen is locked. Sleep needs no OS call: the
//! tick loop sees a gap in wall-clock time.

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::System::StationsAndDesktops::{CloseDesktop, OpenInputDesktop, SwitchDesktop};
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, GetLastInputInfo, LASTINPUTINFO, VK_LBUTTON, VK_RBUTTON};

    const DESKTOP_SWITCHDESKTOP: u32 = 0x0100;

    pub fn idle_ms() -> i64 {
        let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        // SAFETY: plain Win32 call with a correctly sized struct.
        let ok = unsafe { GetLastInputInfo(&mut info) };
        if ok == 0 {
            return 0;
        }
        // Both are 32-bit tick counts; wrapping_sub handles the 49-day rollover.
        let now = unsafe { GetTickCount() };
        now.wrapping_sub(info.dwTime) as i64
    }

    /// Still holding the mouse, so a drag isn't over. Either button: they can be swapped.
    pub fn button_down() -> bool {
        // SAFETY: plain Win32 calls, no pointers.
        unsafe { GetAsyncKeyState(VK_LBUTTON as i32) < 0 || GetAsyncKeyState(VK_RBUTTON as i32) < 0 }
    }

    /// The lock screen runs on a separate desktop, so the input desktop can't be
    /// opened or switched to while the workstation is locked.
    pub fn is_locked() -> bool {
        // SAFETY: handle is checked for null and always closed.
        unsafe {
            let desk = OpenInputDesktop(0, 0, DESKTOP_SWITCHDESKTOP);
            if desk.is_null() {
                return true;
            }
            let switched = SwitchDesktop(desk);
            CloseDesktop(desk);
            switched == 0
        }
    }
}

/// Only with "Suggest the ticket" on: the title of the window in front.
/// Only with "Wait during calls" on: which app is using the microphone.
#[cfg(windows)]
mod watch {
    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_SUCCESS};
    use windows_sys::Win32::System::Registry::{RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ};
    use windows_sys::Win32::System::Threading::{GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }

    /// Title of the window in front, or None for PopFocus itself, the desktop
    /// and apps that hold secrets.
    pub fn front_title() -> Option<String> {
        // SAFETY: plain Win32 reads into buffers whose length is passed along;
        // the process handle is checked and closed.
        unsafe {
            let w = GetForegroundWindow();
            if w.is_null() {
                return None;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(w, &mut pid);
            if pid == GetCurrentProcessId() {
                return None;
            }
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if !h.is_null() {
                let mut b = [0u16; 512];
                let mut n = b.len() as u32;
                let ok = QueryFullProcessImageNameW(h, 0, b.as_mut_ptr(), &mut n);
                CloseHandle(h);
                let exe = if ok != 0 { String::from_utf16_lossy(&b[..n as usize]).to_lowercase() } else { String::new() };
                if ["1password", "bitwarden", "keepass", "lastpass", "dashlane"].iter().any(|x| exe.contains(x)) {
                    return None;
                }
            }
            let mut t = [0u16; 512];
            let n = GetWindowTextW(w, t.as_mut_ptr(), t.len() as i32);
            (n > 0).then(|| String::from_utf16_lossy(&t[..n as usize]))
        }
    }

    /// Windows keeps a list of who used the microphone. A stop time of zero
    /// means "still using it". Returns the app's short name.
    pub fn mic_user() -> Option<String> {
        const BASE: &str = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone";
        scan(BASE).or_else(|| scan(&format!(r"{BASE}\NonPackaged")))
    }

    fn scan(path: &str) -> Option<String> {
        // SAFETY: keys are opened read-only, every opened key is closed, and
        // buffer sizes are passed with each call.
        unsafe {
            let mut key: HKEY = std::ptr::null_mut();
            if RegOpenKeyExW(HKEY_CURRENT_USER, wide(path).as_ptr(), 0, KEY_READ, &mut key) != ERROR_SUCCESS {
                return None;
            }
            let mut found = None;
            for i in 0..512 {
                let mut name = [0u16; 512];
                let mut n = name.len() as u32;
                if RegEnumKeyExW(key, i, name.as_mut_ptr(), &mut n, std::ptr::null(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut()) != ERROR_SUCCESS {
                    break;
                }
                let app = String::from_utf16_lossy(&name[..n as usize]);
                if app == "NonPackaged" || app.to_lowercase().contains("popfocus") {
                    continue;
                }
                let mut sub: HKEY = std::ptr::null_mut();
                if RegOpenKeyExW(key, name.as_ptr(), 0, KEY_READ, &mut sub) != ERROR_SUCCESS {
                    continue;
                }
                let read = |v: &str| {
                    let (mut out, mut len) = (0u64, 8u32);
                    let r = RegQueryValueExW(sub, wide(v).as_ptr(), std::ptr::null(), std::ptr::null_mut(), (&mut out as *mut u64).cast(), &mut len);
                    (r == ERROR_SUCCESS && len == 8).then_some(out)
                };
                let live = read("LastUsedTimeStop") == Some(0) && read("LastUsedTimeStart").is_some_and(|s| s > 0);
                RegCloseKey(sub);
                if live {
                    // "C:#Program Files#Zoom#bin#Zoom.exe" or "MSTeams_8wekyb3d8bbwe"
                    let last = app.rsplit('#').next().unwrap_or(&app);
                    found = Some(last.trim_end_matches(".exe").split('_').next().unwrap_or(last).to_string());
                    break;
                }
            }
            RegCloseKey(key);
            found
        }
    }
}

/// Listen once for one of `phrases`, using the speech engine built into
/// Windows. The list is closed, so recognition stays on this PC.
#[cfg(windows)]
pub fn listen(phrases: &[String]) -> Result<Option<usize>, String> {
    use windows::core::HSTRING;
    use windows::Foundation::TimeSpan;
    use windows::Media::SpeechRecognition::{SpeechRecognitionConfidence, SpeechRecognitionListConstraint, SpeechRecognitionResultStatus, SpeechRecognizer};
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

    let go = || -> windows::core::Result<Result<Option<usize>, String>> {
        // SAFETY: joins this worker thread to WinRT; an "already joined" answer is fine.
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
        }
        let r = SpeechRecognizer::new()?;
        let sec = |s: i64| TimeSpan { Duration: s * 10_000_000 };
        r.Timeouts()?.SetInitialSilenceTimeout(sec(5))?;
        r.Timeouts()?.SetEndSilenceTimeout(TimeSpan { Duration: 6_000_000 })?;
        let words: windows_collections::IIterable<HSTRING> = phrases.iter().map(HSTRING::from).collect::<Vec<_>>().into();
        r.Constraints()?.Append(&SpeechRecognitionListConstraint::Create(&words)?)?;
        if r.CompileConstraintsAsync()?.join()?.Status()? != SpeechRecognitionResultStatus::Success {
            return Ok(Err("Windows couldn't load its speech engine. Add English speech under Settings, Time & language, Speech.".into()));
        }
        let heard = r.RecognizeAsync()?.join()?;
        if heard.Status()? != SpeechRecognitionResultStatus::Success || matches!(heard.Confidence()?, SpeechRecognitionConfidence::Rejected | SpeechRecognitionConfidence::Low) {
            return Ok(Ok(None));
        }
        let text = heard.Text()?.to_string().to_lowercase();
        Ok(Ok(phrases.iter().position(|p| *p == text)))
    };
    go().unwrap_or_else(|e| {
        Err(match e.code().0 as u32 {
            0x8007_0005 => "Windows is blocking the microphone. Allow it under Settings, Privacy, Microphone, for desktop apps.".into(),
            0x8004_5509 => "Windows wants its speech privacy setting turned on first: Settings, Privacy, Speech.".into(),
            _ => format!("Windows couldn't listen: {}", e.message()),
        })
    })
}

#[cfg(not(windows))]
mod watch {
    pub fn front_title() -> Option<String> {
        None
    }
    pub fn mic_user() -> Option<String> {
        None
    }
}
#[cfg(not(windows))]
pub fn listen(_: &[String]) -> Result<Option<usize>, String> {
    Err("Voice works on Windows only.".into())
}

#[cfg(not(windows))]
mod imp {
    // Development stand-ins for Linux and macOS. PopFocus v1 ships on Windows only.
    pub fn idle_ms() -> i64 {
        0
    }
    pub fn is_locked() -> bool {
        false
    }
    pub fn button_down() -> bool {
        false
    }
}

pub use imp::{button_down, idle_ms, is_locked};
pub use watch::{front_title, mic_user};
