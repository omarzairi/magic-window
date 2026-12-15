# Magic Window launcher.
# Starts the local server if it isn't running, then opens the window, or (if a
# window is already open) summons it to take over whatever podcast is playing.
$ErrorActionPreference = 'SilentlyContinue'

$repo = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $env:LOCALAPPDATA 'MagicWindow'
$profileDir = Join-Path $dataDir 'edge-profile'
$lock = Join-Path $dataDir 'launch.lock'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

$shell = New-Object -ComObject WScript.Shell

# 1. Ignore a second hotkey press within 8 seconds (prevents two windows).
if (Test-Path $lock) {
  $age = (Get-Date) - (Get-Item $lock).LastWriteTime
  if ($age.TotalSeconds -lt 8) { $shell.AppActivate('Magic Window') | Out-Null; return }
}
Set-Content -Path $lock -Value ((Get-Date).Ticks) -Encoding ascii

function Get-Health {
  try { return Invoke-RestMethod -Uri 'http://127.0.0.1:8888/health' -TimeoutSec 1 } catch { return $null }
}

# A background process whose code changed after it started is stale (it would be
# missing new endpoints until the next reboot), so it gets restarted.
function Test-Stale($proc, $files) {
  $newest = ($files | Measure-Object -Property LastWriteTime -Maximum).Maximum
  return ($null -ne $proc) -and ($proc.StartTime -lt $newest)
}

function Get-ServerProcess {
  $conn = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 8888 -State Listen | Select-Object -First 1
  if (-not $conn) { return $null }
  $proc = Get-Process -Id $conn.OwningProcess
  if ($proc -and $proc.ProcessName -eq 'node') { return $proc }
  return $null
}

# 2. Start the server hidden if it isn't answering (or is stale), and wait for it.
$health = Get-Health
$hadClients = 0
if ($null -ne $health) {
  $server = Get-ServerProcess
  if (Test-Stale $server (Get-ChildItem (Join-Path $repo 'server') -Filter '*.js')) {
    $hadClients = [int]$health.clients
    Stop-Process -Id $server.Id -Force
    $server.WaitForExit(3000) | Out-Null
    $health = $null
  }
}
if ($null -eq $health) {
  Start-Process -FilePath 'node' -ArgumentList 'server/server.js' -WorkingDirectory $repo -WindowStyle Hidden
  for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Milliseconds 200
    $health = Get-Health
    if ($null -ne $health) { break }
  }
}
if ($null -eq $health) {
  $shell.Popup('Magic Window could not start its server. Is Node.js installed and on your PATH?', 0, 'Magic Window', 48) | Out-Null
  return
}

# After a restart, give open windows time to reconnect before counting them,
# or a window that is already open would get a duplicate.
for ($i = 0; $i -lt 30 -and $health.clients -lt $hadClients; $i++) {
  Start-Sleep -Milliseconds 250
  $fresh = Get-Health
  if ($null -ne $fresh) { $health = $fresh }
}

# Start the media-key helper (so the Play/Pause key toggles both). Its own mutex
# keeps it to one instance; it exits on its own when the window closes. A helper
# left over from older code is stopped first so the new one can take the keys.
$helperScript = Join-Path $PSScriptRoot 'media-key.ps1'
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -like '*media-key.ps1*' } |
  ForEach-Object {
    $helper = Get-Process -Id $_.ProcessId
    if (Test-Stale $helper (Get-Item $helperScript)) { Stop-Process -Id $helper.Id -Force; $helper.WaitForExit(3000) | Out-Null }
  }
Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList (
  '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $helperScript
)

# Start the floating bubble the same way. It waits for the window, then turns it into
# a bubble that opens on hover.
$bubbleScript = Join-Path $PSScriptRoot 'bubble.ps1'
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -like '*bubble.ps1*' } |
  ForEach-Object {
    $old = Get-Process -Id $_.ProcessId
    if (Test-Stale $old (Get-Item $bubbleScript)) { Stop-Process -Id $old.Id -Force; $old.WaitForExit(3000) | Out-Null }
  }
Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList (
  '-NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $bubbleScript
)

# 3. A window is already open: summon it. Otherwise open a new one.
if ($health.clients -gt 0) {
  try { Invoke-RestMethod -Uri 'http://127.0.0.1:8888/summon' -Method Post -TimeoutSec 2 | Out-Null } catch {}
  $shell.AppActivate('Magic Window') | Out-Null
  return
}

$edge = @(
  (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $edge) {
  $shell.Popup('Microsoft Edge was not found.', 0, 'Magic Window', 48) | Out-Null
  return
}

# Edge can keep this profile running in the background after its window closes,
# and a running profile ignores new flags (like the speed extension below). No
# Magic Window is open at this point, so stop those leftovers first.
Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" |
  Where-Object { $_.CommandLine -like "*$profileDir*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

# Pass one command-line string (not an array) so the quotes around a profile path
# that contains spaces survive Start-Process on Windows PowerShell 5.1.
$edgeArgs = '--app=http://127.0.0.1:8888/ --window-size=400,700--no-first-run ' +
  '--autoplay-policy=no-user-gesture-required --user-data-dir="' + $profileDir + '" ' +
  '--load-extension="' + (Join-Path $repo 'extension') + '"'
Start-Process -FilePath $edge -ArgumentList $edgeArgs
