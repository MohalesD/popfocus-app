# Runs the built app on real Windows and clicks the things that broke before:
# the tray menu must stay open, a small bucket must stay small when you come
# back, right-click must open our menu, and Quit must quit. Saves pictures.
param([string]$Exe = "src-tauri/target/release/popfocus.exe", [string]$Out = "smoke")
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force $Out | Out-Null
$log = Join-Path $env:TEMP "popfocus-log"; New-Item -ItemType Directory -Force $log | Out-Null
$data = Join-Path $env:APPDATA "com.poprouser.popfocus"; New-Item -ItemType Directory -Force $data | Out-Null
@{ user = "Smoke"; log_folder = $log; size = "icon"; hide_from_capture = $false; pos = @(300, 200) } | ConvertTo-Json | Set-Content -Encoding ascii (Join-Path $data "config.json")

Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  public delegate bool Cb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb c, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public struct RECT { public int L, T, R, B; }
  public static List<string> Find(uint pid, string cls) {
    var o = new List<string>();
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); var c = new StringBuilder(256); GetClassName(h, c, 256); var t = new StringBuilder(256); GetWindowText(h, t, 256);
      if (p == pid && (string.IsNullOrEmpty(cls) || c.ToString() == cls)) o.Add(h.ToInt64() + "|" + c + "|" + t + "|" + IsWindowVisible(h)); return true; }, IntPtr.Zero);
    return o;
  }
}
"@
[W]::SetProcessDPIAware() | Out-Null
$script:fail = @()
function Check($name, $ok, $detail = "") { if ($ok) { "PASS  $name $detail" } else { "FAIL  $name $detail"; $script:fail += $name } }
function Shot($name) {
  $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $bmp.Save((Join-Path (Resolve-Path $Out) "$name.png")); $g.Dispose(); $bmp.Dispose()
}
function Rect { $r = New-Object W+RECT; [W]::GetWindowRect($script:main, [ref]$r) | Out-Null; $r }
function Menu { @([W]::Find($app.Id, "#32768") | Where-Object { $_ -like "*True" }).Count -gt 0 }

$app = Start-Process $Exe -PassThru
for ($i = 0; $i -lt 30 -and -not $script:main; $i++) {
  Start-Sleep -Milliseconds 500
  $w = [W]::Find($app.Id, $null) | Where-Object { $_.Split("|")[2] -eq "PopFocus" -and $_ -like "*True" } | Select-Object -First 1
  if ($w) { $script:main = [IntPtr][int64]$w.Split("|")[0] }
}
Check "window opens" ($null -ne $script:main)
if (-not $script:main) { "INFO  app exited: $($app.HasExited) code: $($app.ExitCode)"; [W]::Find($app.Id, $null); Shot "0-no-window"; exit 1 }
Start-Sleep 4
$r0 = Rect; Shot "1-small"

# Coming back to the desk. A build machine has been idle for ages, so moving the mouse is the real thing.
[W]::SetCursorPos(40, 400) | Out-Null
1..4 | ForEach-Object { [W]::mouse_event(1, 5, 3, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 700 }
Start-Sleep 2
$r1 = Rect; Shot "2-came-back"
Check "small bucket stays small" (($r1.R - $r1.L) -eq ($r0.R - $r0.L) -and ($r1.B - $r1.T) -eq ($r0.B - $r0.T)) "$($r1.R - $r1.L)x$($r1.B - $r1.T)"

# Tray: the message Windows sends for a right-click on the icon (tray-icon crate: 6002, WM_RBUTTONUP).
$tray = [W]::Find($app.Id, "tray_icon_app") | Select-Object -First 1
Check "tray icon exists" ($null -ne $tray)
$th = [IntPtr][int64]$tray.Split("|")[0]
[W]::SetCursorPos(600, 400) | Out-Null
[W]::PostMessage($th, 6002, [IntPtr]1, [IntPtr]0x0204) | Out-Null
[W]::PostMessage($th, 6002, [IntPtr]1, [IntPtr]0x0205) | Out-Null
Start-Sleep 1; Check "tray menu opens" (Menu)
Start-Sleep 8; Shot "3-tray-menu"; Check "tray menu still open after 9 seconds" (Menu)
[System.Windows.Forms.SendKeys]::SendWait("{ESC}"); Start-Sleep 1

# Right-click on the bucket.
$r = Rect; [W]::SetCursorPos([int](($r.L + $r.R) / 2), [int]($r.T + ($r.B - $r.T) * 0.8)) | Out-Null
Start-Sleep -Milliseconds 400
[W]::mouse_event(8, 0, 0, 0, [IntPtr]::Zero); [W]::mouse_event(16, 0, 0, 0, [IntPtr]::Zero)
Start-Sleep 3; Shot "4-right-click"; Check "right-click menu opens and stays" (Menu)

$kids = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "msedgewebview2.exe" -and $_.CommandLine -like "*popfocus*" }
$ids = @($app.Id) + @($kids | ForEach-Object { $_.ProcessId })
$ws = (Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids -contains $_.IDProcess } | Measure-Object WorkingSetPrivate -Sum).Sum
"INFO  memory, private working set: {0:N0} MB across {1} processes" -f ($ws / 1MB), $ids.Count

# Quit is the last line of that menu: Up selects it, Enter runs it.
[System.Windows.Forms.SendKeys]::SendWait("{UP}"); Start-Sleep -Milliseconds 300; [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
Check "Quit really quits" ($app.WaitForExit(8000))
if (-not $app.HasExited) { $app.Kill() }

# What a forced restart can leave behind: the settings files full of zeros. PopFocus must not start over.
foreach ($f in "config.json", "taxonomy.json", "state.json") { [IO.File]::WriteAllBytes((Join-Path $data $f), (New-Object byte[] 300)) }
$again = Start-Process $Exe -PassThru
Start-Sleep 6; Shot "5-after-damage"; Stop-Process -Id $again.Id -Force -ErrorAction SilentlyContinue
$c = try { Get-Content (Join-Path $data "config.json") -Raw | ConvertFrom-Json } catch { $null }
Check "settings survive a damaged file" ($c.user -eq "Smoke" -and $c.log_folder -eq $log)
Check "a copy of the settings sits with the hours" (Test-Path (Join-Path $log "popfocus-settings.json"))
if ($script:fail.Count) { "FAILED: " + ($script:fail -join ", "); exit 1 }
"All checks passed."
