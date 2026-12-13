# Creates (or replaces) a Start-menu shortcut for Magic Window with a Ctrl+Alt+P hotkey.
$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$target = Join-Path $repo 'launcher\magic-window.ps1'
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$lnkPath = Join-Path $startMenu 'Magic Window.lnk'

$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($lnkPath)
$lnk.TargetPath = 'powershell.exe'
$lnk.Arguments = ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $target)
$lnk.WorkingDirectory = $repo
$lnk.WindowStyle = 7              # minimized: no console flashes
$lnk.Hotkey = 'CTRL+ALT+P'
$lnk.Description = 'Play a podcast alongside your Spotify music'
$lnk.Save()

Write-Host "Shortcut created at:`n  $lnkPath"
Write-Host "Press Ctrl+Alt+P anywhere to open Magic Window."
