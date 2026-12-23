# Upgrades the last public release to this build on real Windows, the way a person
# does: PopFocus open with a clock running, the installer clicked through page by
# page on its default choices. Then it breaks the upgrade on purpose, the way
# 0.7.0 did, to prove this check would notice.
param([Parameter(Mandatory)][string]$New, [string]$Old = "", [string]$Out = "smoke")
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = "Tls12"
New-Item -ItemType Directory -Force $Out | Out-Null
$New = (Resolve-Path $New | Select-Object -First 1).Path
$dir = Join-Path $env:LOCALAPPDATA "PopFocus"; $exe = Join-Path $dir "popfocus.exe"
$conf = Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json
$unKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\PopFocus"; $manKey = "HKCU:\Software\$($conf.bundle.publisher)\PopFocus"
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class D {
  public delegate bool Cb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb c, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Cb c, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, StringBuilder l, uint f, uint ms, out IntPtr r);
  static string Cls(IntPtr h) { var s = new StringBuilder(64); GetClassName(h, s, 64); return s.ToString(); }
  static string Text(IntPtr h) { var s = new StringBuilder(2048); IntPtr r; SendMessageTimeout(h, 13, (IntPtr)2048, s, 2, 500, out r); return s.ToString(); }
  public static List<IntPtr> Dialogs(int[] pids) {
    var set = new HashSet<uint>(); foreach (var p in pids) set.Add((uint)p);
    var o = new List<IntPtr>();
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (set.Contains(p) && IsWindowVisible(h) && IsWindowEnabled(h) && Cls(h) == "#32770") o.Add(h); return true; }, IntPtr.Zero);
    return o;
  }
  public static string Read(IntPtr d) {
    var s = new StringBuilder(Text(d));
    EnumChildWindows(d, (h, l) => { if (IsWindowVisible(h)) { var t = Text(h).Trim(); if (t.Length > 0) s.Append(" | " + t); } return true; }, IntPtr.Zero);
    return s.ToString().Replace("\r", " ").Replace("\n", " ");
  }
  // Presses the default button: Next, Install, OK or Finish. Waits (returns null) while it's greyed out.
  public static string Press(IntPtr d) {
    int id = 1; IntPtr b = GetDlgItem(d, id);
    if (b == IntPtr.Zero) b = GetDlgItem(d, id = 2); // a message box with only an OK button numbers it 2
    if (b == IntPtr.Zero || !IsWindowEnabled(b) || !IsWindowVisible(b)) return null;
    var t = Text(b); PostMessage(d, 0x0111, (IntPtr)id, b); return t; // WM_COMMAND, as Enter sends. A faked mouse click (BM_CLICK) hangs the last page.
  }
}
"@
$script:fail = @(); $script:n = 0
function Check($name, $ok, $detail = "") { if ($ok) { "PASS  $name $detail" } else { "FAIL  $name $detail"; $script:fail += $name } }
function Shot {
  $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $script:n++; $bmp.Save((Join-Path (Resolve-Path $Out) ("upgrade-{0:00}.png" -f $script:n))); $g.Dispose(); $bmp.Dispose()
}
# Clicks through on the defaults. Gives back what it saw, and any error box.
function ClickThrough($installer) {
  # Everything on GitHub's machine runs as administrator. People don't, and the installer behaves differently: drop those rights.
  $was = Get-Date; $name = [IO.Path]::GetFileNameWithoutExtension($installer)
  & runas.exe /trustlevel:0x20000 "`"$installer`"" | Out-Null
  $p = $null
  for ($i = 0; $i -lt 40 -and -not $p; $i++) { Start-Sleep -Milliseconds 250; $p = Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.StartTime -ge $was.AddSeconds(-1) } | Select-Object -First 1 }
  if (-not $p) { return [pscustomobject]@{ Done = $false; Seen = @(); Errors = @("the installer didn't start") } }
  $null = $p.Handle
  $seen = @(); $errors = @(); $last = ""; $pressed = Get-Date; $end = (Get-Date).AddSeconds(75)
  while (-not $p.HasExited -and (Get-Date) -lt $end) {
    Start-Sleep -Milliseconds 600
    $ids = @($p.Id) + @(Get-Process -Name "uninstall", "Un_*", "Au_*" -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
    foreach ($d in [D]::Dialogs([int[]]$ids)) {
      $t = [D]::Read($d)
      if ($t -ne $last) { $seen += $t; $last = $t; Shot } elseif (((Get-Date) - $pressed).TotalSeconds -lt 3) { continue }
      if ($t -match "NSIS Error|Unable to uninstall|Error launching|Error opening") { $errors += $t }
      if ([D]::Press($d)) { $pressed = Get-Date }
    }
    if (@($errors | Where-Object { $_ -match "Unable to uninstall" }).Count) { break }
  }
  $done = $p.HasExited
  if (-not $done -and -not $errors.Count) { Get-CimInstance Win32_Process | Where-Object { $_.Name -match "popfocus|setup|explorer" } | ForEach-Object { Write-Host "INFO  still there: $($_.ProcessId) from $($_.ParentProcessId) $($_.Name) $($_.CommandLine)" } }
  if (-not $done) { Get-Process -Name "uninstall", "Un_*", "Au_*" -ErrorAction SilentlyContinue | Stop-Process -Force; Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  [pscustomobject]@{ Done = $done; Seen = $seen; Errors = $errors }
}
# The installer only offers "uninstall first" to an older version. Between releases both can say the same number.
function LookOlder { Set-ItemProperty $unKey DisplayVersion "0.0.1" }
function AppRunning { @(Get-Process popfocus -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }).Count -gt 0 }

if (-not $Old) {
  $h = @{ "User-Agent" = "popfocus-check" }; if ($env:GH_TOKEN) { $h.Authorization = "Bearer $env:GH_TOKEN" }
  $r = (Invoke-RestMethod "https://api.github.com/repos/MohalesD/popfocus-app/releases" -Headers $h) | Where-Object { -not $_.draft -and $_.tag_name -ne $env:GITHUB_REF_NAME -and ($_.assets | Where-Object { $_.name -eq "PopFocus-setup.exe" }) } | Select-Object -First 1
  if (-not $r) { "FAIL  no earlier release to upgrade from"; exit 1 }
  $Old = Join-Path $env:TEMP "popfocus-old-setup.exe"
  Invoke-WebRequest ($r.assets | Where-Object { $_.name -eq "PopFocus-setup.exe" }).browser_download_url -OutFile $Old -UseBasicParsing
  "INFO  upgrading from $($r.tag_name)"
}
Get-Process popfocus -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process $Old "/S" -Wait
Check "old version installs" ((Test-Path $exe) -and (Test-Path $unKey))
if ($script:fail.Count) { exit 1 }

# A person mid-task: an hour in the log and 25 minutes on the clock.
$log = Join-Path $env:TEMP "popfocus-upgrade-log"; New-Item -ItemType Directory -Force $log | Out-Null
$data = Join-Path $env:APPDATA $conf.identifier; New-Item -ItemType Directory -Force $data | Out-Null
$csv = Join-Path $log "popfocus-time-log.csv"
$today = (Get-Date).ToString("yyyy-MM-dd")
"date,start_iso,end_iso,planned_min,elapsed_min,paused_min,status,client,client_id,work_type,type_id,project,billable,lane,mode,task,source,user,app_version`n$today,${today}T01:00:00+00:00,${today}T02:00:00+00:00,,60.0,0.0,completed,MARLOW,marlow,Build,build,,,,attended,before the upgrade,timer,Test,0.7.0`n" | Set-Content -Encoding ascii -NoNewline $csv
$ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $start = $ms - 25 * 60000
@{ user = "Test"; log_folder = $log; week_plan_h = 33 } | ConvertTo-Json | Set-Content -Encoding ascii (Join-Path $data "config.json")
Copy-Item presets/example.json (Join-Path $data "taxonomy.json") -Force
@{ last_seen_ms = $ms; tracker = @{ away = $false; open = @{ client_id = "marlow"; type_id = "build"; mode = "attended"; task = "upgrade test"; planned_min = $null; started_ms = $start; paused_ms = 0; paused_since = $null; resumed_ms = $start; pause_reason = $null; alarm_fired = $false; nudged_at_elapsed_ms = 0 } } } | ConvertTo-Json -Depth 5 | Set-Content -Encoding ascii (Join-Path $data "state.json")
$before = (Get-FileHash $csv).Hash
Start-Process $exe; Start-Sleep 5
Check "old version is open" (AppRunning)
$state = { (Get-Content (Join-Path $data "state.json") -Raw | ConvertFrom-Json).tracker.open }
Check "its clock is running" ((& $state).started_ms -eq $start)

LookOlder
$up = ClickThrough $New
$up.Seen | ForEach-Object { "INFO  saw: " + $_.Substring(0, [Math]::Min(150, $_.Length)) }
Check "offered to uninstall the old version first" (@($up.Seen | Where-Object { $_ -match "Uninstall before installing" }).Count -gt 0)
Check "no error boxes" ($up.Errors.Count -eq 0) ($up.Errors -join " / ")
Check "installer reached the end" $up.Done
Check "new version is installed" ((Test-Path $exe) -and (Test-Path (Join-Path $dir "uninstall.exe")) -and (Get-ItemProperty $unKey -ErrorAction SilentlyContinue).DisplayVersion -eq $conf.version) $conf.version
Check "installer remembers the folder" ((Get-Item $manKey -ErrorAction SilentlyContinue) -and (Get-Item $manKey).GetValue("") -eq $dir)
foreach ($k in 1..6) { Start-Sleep 1; "RESULT  $k s: " + ((Get-CimInstance Win32_Process -Filter "Name='popfocus.exe'" | ForEach-Object { "$($_.ProcessId) from $($_.ParentProcessId) $($_.ExecutablePath)" }) -join '; ') }
Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = (Get-Date).AddMinutes(-2) } -ErrorAction SilentlyContinue | Where-Object { $_.Message -match 'popfocus|webview' } | Select-Object -First 3 | ForEach-Object { "RESULT  event " + ($_.Message -replace "\s+", " ") }
Check "PopFocus opened itself again" (AppRunning)
if (-not (AppRunning) -and (Test-Path $exe)) { Start-Process $exe; Start-Sleep 5 }
Shot
Check "same clock, still counting" ((& $state).started_ms -eq $start -and (& $state).task -eq "upgrade test")
Check "hours untouched" ((Get-FileHash $csv).Hash -eq $before)
$c = Get-Content (Join-Path $data "config.json") -Raw | ConvertFrom-Json
Check "settings kept" ($c.week_plan_h -eq 33 -and $c.log_folder -eq $log)

# Now 0.7.0's mistake: the folder isn't filed under the name this installer looks up.
if (Test-Path $manKey) { Remove-Item $manKey -Recurse }
LookOlder
$bad = ClickThrough $New
Check "a broken upgrade is caught" (@($bad.Errors | Where-Object { $_ -match "Unable to uninstall|Error launching" }).Count -gt 0) ("($($bad.Errors.Count) error boxes)")
Get-Process popfocus -ErrorAction SilentlyContinue | Stop-Process -Force
if ($script:fail.Count) { "FAILED: " + ($script:fail -join ", "); exit 1 }
"All upgrade checks passed."
