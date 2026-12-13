# Magic Window launcher.
# Starts the local server if it isn't running, then opens the window, or — if a
# window is already open — summons it to take over whatever podcast is playing.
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

# 2. Start the server hidden if it isn't answering, and wait for it.
$health = Get-Health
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

# Start the media-key helper (so the Play/Pause key toggles both). Its own mutex
# keeps it to one instance; it exits on its own when the window closes.
Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList (
  '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f (Join-Path $PSScriptRoot 'media-key.ps1')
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

# Pass one command-line string (not an array) so the quotes around a profile path
# that contains spaces survive Start-Process on Windows PowerShell 5.1.
$edgeArgs = '--app=http://127.0.0.1:8888/ --window-size=400,560 --no-first-run ' +
  '--autoplay-policy=no-user-gesture-required --user-data-dir="' + $profileDir + '"'
Start-Process -FilePath $edge -ArgumentList $edgeArgs
