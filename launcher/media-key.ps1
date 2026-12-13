# Background helper: claims the keyboard Play/Pause media key system-wide and asks
# the window to toggle BOTH the podcast and the music. Runs only while a Magic
# Window is open; when the window closes it releases the key and exits, so the key
# goes back to normal. One instance at a time (named mutex).
$ErrorActionPreference = 'SilentlyContinue'

$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\MagicWindowMediaKey', [ref]$created)
if (-not $created) { return }  # a helper is already running

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class MwHotKey {
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
  [StructLayout(LayoutKind.Sequential)] public struct MSG {
    public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y;
  }
  [DllImport("user32.dll")] public static extern bool PeekMessage(out MSG m, IntPtr hWnd, uint min, uint max, uint remove);
}
"@

$MOD_NOREPEAT = 0x4000
$VK_MEDIA_PLAY_PAUSE = 0xB3
$WM_HOTKEY = 0x0312
$PM_REMOVE = 0x0001

[MwHotKey]::RegisterHotKey([IntPtr]::Zero, 1, $MOD_NOREPEAT, $VK_MEDIA_PLAY_PAUSE) | Out-Null

function Window-IsOpen {
  try { return ((Invoke-RestMethod 'http://127.0.0.1:8888/health' -TimeoutSec 1).clients -gt 0) } catch { return $false }
}

try {
  $msg = New-Object MwHotKey+MSG
  $idle = 0
  while ($true) {
    if ([MwHotKey]::PeekMessage([ref]$msg, [IntPtr]::Zero, 0, 0, $PM_REMOVE)) {
      if ($msg.message -eq $WM_HOTKEY) {
        try { Invoke-RestMethod 'http://127.0.0.1:8888/toggle' -Method Post -TimeoutSec 2 | Out-Null } catch {}
      }
    }
    Start-Sleep -Milliseconds 60
    # Check roughly every 3 s whether any window is still open; exit if not.
    if ((++$idle) -ge 50) {
      $idle = 0
      if (-not (Window-IsOpen)) { break }
    }
  }
} finally {
  [MwHotKey]::UnregisterHotKey([IntPtr]::Zero, 1) | Out-Null
  $mutex.ReleaseMutex()
}
