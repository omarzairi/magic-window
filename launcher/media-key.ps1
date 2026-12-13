# Background helper: claims the keyboard Play/Pause and Stop media keys system-wide
# and relays them to the window, which plays/pauses (or stops) BOTH the podcast and
# the music. If no window takes a press, the key is handed back to Windows so it
# still reaches Spotify. Runs only while a Magic Window is open: when the window
# closes it releases the keys and exits. One instance at a time (named mutex).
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
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [StructLayout(LayoutKind.Sequential)] public struct MSG {
    public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y;
  }
  [DllImport("user32.dll")] public static extern bool PeekMessage(out MSG m, IntPtr hWnd, uint min, uint max, uint remove);
}
"@

$MOD_NOREPEAT = 0x4000
$WM_HOTKEY = 0x0312
$PM_REMOVE = 0x0001
$KEYEVENTF_EXTENDEDKEY = 0x1
$KEYEVENTF_KEYUP = 0x2
$server = 'http://127.0.0.1:8888'

# hotkey id -> the media key and the command it sends to the window
$keys = @{
  1 = @{ Vk = 0xB3; Command = '/toggle' }  # Play/Pause
  2 = @{ Vk = 0xB2; Command = '/stop' }    # Stop
}
$handedBackAt = @{}

function Register-Key($id) { [MwHotKey]::RegisterHotKey([IntPtr]::Zero, $id, $MOD_NOREPEAT, $keys[$id].Vk) | Out-Null }
function Unregister-Key($id) { [MwHotKey]::UnregisterHotKey([IntPtr]::Zero, $id) | Out-Null }

function Send-Command($path) {
  try { return [int](Invoke-RestMethod ($server + $path) -Method Post -TimeoutSec 2).delivered } catch { return 0 }
}

# Nobody took the press: let go of the key for a moment and replay it, so Windows
# delivers it as if this helper weren't running.
function Send-KeyToWindows($id) {
  $vk = [byte]$keys[$id].Vk
  Unregister-Key $id
  [MwHotKey]::keybd_event($vk, 0, $KEYEVENTF_EXTENDEDKEY, [UIntPtr]::Zero)
  [MwHotKey]::keybd_event($vk, 0, ($KEYEVENTF_EXTENDEDKEY -bor $KEYEVENTF_KEYUP), [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 150
  Register-Key $id
  $handedBackAt[$id] = Get-Date
}

function Window-IsOpen {
  try { return ((Invoke-RestMethod ($server + '/health') -TimeoutSec 1).clients -gt 0) } catch { return $false }
}

foreach ($id in @($keys.Keys)) { Register-Key $id }

try {
  $msg = New-Object MwHotKey+MSG
  $tick = 0
  $misses = 0
  while ($true) {
    if ([MwHotKey]::PeekMessage([ref]$msg, [IntPtr]::Zero, 0, 0, $PM_REMOVE) -and $msg.message -eq $WM_HOTKEY) {
      $id = [int]$msg.wParam
      $echo = $handedBackAt.ContainsKey($id) -and ((Get-Date) - $handedBackAt[$id]).TotalMilliseconds -lt 500
      if ($keys.ContainsKey($id) -and -not $echo) {
        if ((Send-Command $keys[$id].Command) -lt 1) { Send-KeyToWindows $id }
      }
    }
    Start-Sleep -Milliseconds 60
    # Roughly every 3 s check whether a window is still open; exit after two misses
    # in a row (one miss can be the server restarting).
    if ((++$tick) -ge 50) {
      $tick = 0
      if (Window-IsOpen) { $misses = 0 } elseif ((++$misses) -ge 2) { break }
    }
  }
} finally {
  foreach ($id in @($keys.Keys)) { Unregister-Key $id }
  $mutex.ReleaseMutex()
}
