# Floating bubble for Magic Window. It shows the cover art of what's playing; hover it
# and the player grows out of it, move away and it folds back. The player is the Edge
# app window: its title bar and edges are cut away with a window region, so only the
# page shows, with rounded corners. Exits when the window closes.

$ErrorActionPreference = 'Stop'
$mutex = New-Object System.Threading.Mutex($false, 'Global\MagicWindowBubble')
# A bubble that was force-stopped leaves its mutex abandoned; taking it over is fine.
try { if (-not $mutex.WaitOne(0)) { exit } } catch [System.Threading.AbandonedMutexException] { }

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Xaml

$source = @'
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;

public static class MwNative {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern int SetWindowRgn(IntPtr h, IntPtr rgn, bool redraw);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int index, int value);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("gdi32.dll")] public static extern IntPtr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int w, int h);
  [DllImport("gdi32.dll")] public static extern IntPtr CreateRectRgn(int x1, int y1, int x2, int y2);
  [DllImport("dwmapi.dll")] public static extern int DwmFlush();
  [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);

  // Off the screen, so nothing of it (not even Windows' shadow) shows while the bubble is closed.
  public static void Park(IntPtr h) { SetWindowPos(h, IntPtr.Zero, -32000, -32000, 0, 0, 0x0001 | 0x0004 | 0x0010); }

  public static string Text(IntPtr h, bool cls) {
    var sb = new StringBuilder(256);
    if (cls) GetClassName(h, sb, 256); else GetWindowText(h, sb, 256);
    return sb.ToString();
  }
}

public class MwBubble {
  const double SizeDip = 60;        // the bubble
  const double PadDip = 10;         // room for its shadow
  const int RadiusDip = 14;         // corners of the open player
  const int AnimMs = 210;
  static readonly IntPtr Topmost = new IntPtr(-1);

  readonly string server, posFile;
  IntPtr edge;
  int offX, offY, contentW, contentH; // page area inside the Edge window, in pixels
  double scale = 1;
  bool open, animating;
  int leaveTicks, misses, summons = -1;
  string shownImage = "", shownMusic = "", logFile;
  Window win;
  Ellipse art, ring, mini;
  RotateTransform spin, miniSpin;
  ScaleTransform grow;
  bool pressed, dragging;
  Point pressAt, winAt, lastPos;    // in DIPs
  double vx, vy;                    // throw speed, DIPs per ms
  long lastT;
  readonly Stopwatch clock = Stopwatch.StartNew();
  EventHandler flinger;

  public MwBubble(string server, string posFile) {
    this.server = server; this.posFile = posFile;
    logFile = System.IO.Path.Combine(System.IO.Path.GetDirectoryName(posFile), "bubble.log");
  }

  void Log(string text) {
    try { File.AppendAllText(logFile, DateTime.Now.ToString("HH:mm:ss.fff") + " " + text + Environment.NewLine); } catch (Exception) { }
  }

  // Turns like a record while playing; stops where it is when paused.
  static void Spin(RotateTransform r, bool on, double seconds) {
    double a = r.Angle % 360;
    r.BeginAnimation(RotateTransform.AngleProperty, null);
    r.Angle = a;
    if (on) r.BeginAnimation(RotateTransform.AngleProperty, new DoubleAnimation(a, a + 360, TimeSpan.FromSeconds(seconds)) { RepeatBehavior = RepeatBehavior.Forever });
  }

  static Brush Art(string url) {
    var bmp = new BitmapImage();
    bmp.BeginInit();
    bmp.UriSource = new Uri(url);
    bmp.DecodePixelWidth = 160;
    bmp.EndInit();
    return new ImageBrush(bmp) { Stretch = Stretch.UniformToFill };
  }

  static IntPtr FindPlayer() {
    IntPtr found = IntPtr.Zero;
    MwNative.EnumWindows(delegate (IntPtr h, IntPtr l) {
      // The player may be hidden: the bubble hides it whenever it's closed.
      if (MwNative.Text(h, true) == "Chrome_WidgetWin_1" && MwNative.Text(h, false) == "Magic Window") {
        found = h;
        return false;
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  // The page sits in a child window; its offset from the outer window is the title bar and edges.
  bool Measure() {
    MwNative.RECT outer, inner;
    if (!MwNative.GetWindowRect(edge, out outer)) return false;
    IntPtr page = IntPtr.Zero;
    MwNative.EnumChildWindows(edge, delegate (IntPtr h, IntPtr l) {
      if (MwNative.Text(h, true) == "Chrome_RenderWidgetHostHWND") { page = h; return false; }
      return true;
    }, IntPtr.Zero);
    if (page == IntPtr.Zero || !MwNative.GetWindowRect(page, out inner)) return false;
    offX = inner.Left - outer.Left;
    offY = inner.Top - outer.Top;
    contentW = inner.Right - inner.Left;
    contentH = inner.Bottom - inner.Top;
    return contentW > 100 && contentH > 100;
  }

  public void Run() {
    MwNative.SetProcessDPIAware();
    var waited = Stopwatch.StartNew();
    Log("bubble starting");
    while ((edge = FindPlayer()) == IntPtr.Zero || !Measure()) {
      if (waited.ElapsedMilliseconds > 30000) return;
      if (edge != IntPtr.Zero && !MwNative.IsWindowVisible(edge)) {
        // Hidden by an earlier bubble: show it with nothing visible so its page can be measured.
        MwNative.SetWindowRgn(edge, MwNative.CreateRectRgn(0, 0, 0, 0), true);
        MwNative.ShowWindow(edge, 4);
      }
      System.Threading.Thread.Sleep(250);
    }
    // Keep the player out of the taskbar and Alt+Tab: the bubble is how you reach it.
    MwNative.ShowWindow(edge, 0);
    MwNative.SetWindowLong(edge, -20, (MwNative.GetWindowLong(edge, -20) | 0x80) & ~0x40000);
    MwNative.SetWindowRgn(edge, MwNative.CreateRectRgn(0, 0, 0, 0), true);
    int noFrame = 1; // no Windows frame or shadow around the player
    MwNative.DwmSetWindowAttribute(edge, 2, ref noFrame, 4);
    Log(string.Format("player found: page {0}x{1} at offset {2},{3}", contentW, contentH, offX, offY));

    BuildWindow();
    var app = new Application();
    app.ShutdownMode = ShutdownMode.OnExplicitShutdown;
    win.Loaded += delegate {
      var source = PresentationSource.FromVisual(win);
      if (source != null) scale = source.CompositionTarget.TransformToDevice.M11;
      PlaceAtSavedSpot();
    };
    var tick = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(60) };
    tick.Tick += delegate { Watch(); };
    tick.Start();
    var poll = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
    poll.Tick += delegate { Poll(); };
    poll.Start();
    win.Show();
    app.Run();
  }

  void BuildWindow() {
    double box = SizeDip + PadDip * 2;
    win = new Window {
      WindowStyle = WindowStyle.None, AllowsTransparency = true, Background = Brushes.Transparent,
      Topmost = true, ShowInTaskbar = false, ResizeMode = ResizeMode.NoResize, ShowActivated = false,
      Width = box, Height = box, Title = "Magic Window bubble"
    };
    var grid = new Grid { RenderTransformOrigin = new Point(0.5, 0.5) };
    grow = new ScaleTransform(1, 1);
    grid.RenderTransform = grow;
    var shadow = new Ellipse {
      Width = SizeDip, Height = SizeDip, Fill = new SolidColorBrush(Color.FromRgb(0x18, 0x18, 0x18)),
      Effect = new DropShadowEffect { BlurRadius = 16, ShadowDepth = 3, Opacity = 0.6, Color = Colors.Black }
    };
    spin = new RotateTransform(0);
    art = new Ellipse { Width = SizeDip, Height = SizeDip, Fill = Placeholder(), RenderTransformOrigin = new Point(0.5, 0.5), RenderTransform = spin };
    miniSpin = new RotateTransform(0);
    mini = new Ellipse {
      Width = 26, Height = 26, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top,
      Margin = new Thickness(0, 4, 4, 0), Stroke = new SolidColorBrush(Color.FromRgb(0x12, 0x12, 0x12)), StrokeThickness = 2,
      RenderTransformOrigin = new Point(0.5, 0.5), RenderTransform = miniSpin, Visibility = Visibility.Collapsed,
      Effect = new DropShadowEffect { BlurRadius = 8, ShadowDepth = 2, Opacity = 0.6, Color = Colors.Black }
    };
    ring = new Ellipse {
      Width = SizeDip + 1, Height = SizeDip + 1, StrokeThickness = 2.5,
      Stroke = new SolidColorBrush(Color.FromRgb(0x1E, 0xD7, 0x60)), Opacity = 0
    };
    grid.Children.Add(shadow);
    grid.Children.Add(art);
    grid.Children.Add(ring);
    grid.Children.Add(mini);
    win.Content = grid;
    win.Cursor = Cursors.Hand;

    // Click opens the player. Press and drag moves the bubble; let go while moving and it
    // flies on, slows down and settles against the nearest side of the screen.
    win.MouseEnter += delegate { Grow(1.08); };
    win.MouseLeave += delegate { if (!pressed) Grow(1); };
    win.MouseLeftButtonDown += delegate {
      StopFling();
      pressed = true;
      dragging = false;
      pressAt = lastPos = CursorDip();
      winAt = new Point(win.Left, win.Top);
      lastT = clock.ElapsedMilliseconds;
      vx = vy = 0;
      win.CaptureMouse();
    };
    win.MouseMove += delegate {
      if (!pressed) return;
      Point c = CursorDip();
      if (!dragging && Math.Abs(c.X - pressAt.X) + Math.Abs(c.Y - pressAt.Y) < 5) return;
      dragging = true;
      win.Left = winAt.X + c.X - pressAt.X;
      win.Top = winAt.Y + c.Y - pressAt.Y;
      long now = clock.ElapsedMilliseconds;
      double dt = Math.Max(1, now - lastT);
      vx = 0.5 * vx + 0.5 * (c.X - lastPos.X) / dt;
      vy = 0.5 * vy + 0.5 * (c.Y - lastPos.Y) / dt;
      lastPos = c;
      lastT = now;
    };
    win.MouseLeftButtonUp += delegate {
      if (!pressed) return;
      pressed = false;
      win.ReleaseMouseCapture();
      if (!dragging) { Expand(true); return; }
      if (clock.ElapsedMilliseconds - lastT > 90) vx = vy = 0; // held still before letting go: just settle
      Fling();
    };
    var menu = new ContextMenu();
    var playPause = new MenuItem { Header = "Play / pause both" };
    playPause.Click += delegate { Post("/toggle"); };
    var quit = new MenuItem { Header = "Close Magic Window" };
    quit.Click += delegate { MwNative.PostMessage(edge, 0x0010, IntPtr.Zero, IntPtr.Zero); Quit(); };
    menu.Items.Add(playPause);
    menu.Items.Add(quit);
    win.ContextMenu = menu;
  }

  Point CursorDip() {
    MwNative.POINT p;
    MwNative.GetCursorPos(out p);
    return new Point(p.X / scale, p.Y / scale);
  }

  void Fling() {
    long prev = clock.ElapsedMilliseconds, snapStart = 0;
    bool snapping = false;
    double fromX = 0, toX = 0;
    flinger = delegate {
      long now = clock.ElapsedMilliseconds;
      double dt = Math.Min(32, Math.Max(1, now - prev));
      prev = now;
      Rect wa = SystemParameters.WorkArea;
      double box = win.Width;
      if (!snapping) {
        double x = win.Left + vx * dt, y = win.Top + vy * dt;
        if (x < wa.Left) { x = wa.Left; vx = -vx * 0.45; }
        if (x > wa.Right - box) { x = wa.Right - box; vx = -vx * 0.45; }
        if (y < wa.Top) { y = wa.Top; vy = -vy * 0.45; }
        if (y > wa.Bottom - box) { y = wa.Bottom - box; vy = -vy * 0.45; }
        win.Left = x;
        win.Top = y;
        double friction = Math.Pow(0.9945, dt);
        vx *= friction;
        vy *= friction;
        if (Math.Abs(vx) + Math.Abs(vy) < 0.04) {
          snapping = true;
          snapStart = now;
          fromX = win.Left;
          toX = win.Left + box / 2 < wa.Left + wa.Width / 2 ? wa.Left + 6 : wa.Right - box - 6;
        }
      } else {
        double t = Math.Min(1, (now - snapStart) / 280.0);
        win.Left = fromX + (toX - fromX) * (1 - Math.Pow(1 - t, 3));
        if (t >= 1) { StopFling(); Grow(1); SaveSpot(); }
      }
    };
    CompositionTarget.Rendering += flinger;
  }

  void StopFling() {
    if (flinger == null) return;
    CompositionTarget.Rendering -= flinger;
    flinger = null;
  }

  static Brush Placeholder() {
    return new LinearGradientBrush(Color.FromRgb(0x3B, 0xE4, 0x77), Color.FromRgb(0x12, 0x8C, 0x3E), 45);
  }

  void Grow(double to) {
    var anim = new DoubleAnimation(to, TimeSpan.FromMilliseconds(150)) { EasingFunction = new QuadraticEase() };
    grow.BeginAnimation(ScaleTransform.ScaleXProperty, anim);
    grow.BeginAnimation(ScaleTransform.ScaleYProperty, anim);
  }

  // ---- where things go, in screen pixels ----
  Rect WorkArea() {
    var wa = SystemParameters.WorkArea;
    return new Rect(wa.Left * scale, wa.Top * scale, wa.Width * scale, wa.Height * scale);
  }

  Rect BubblePx() {
    double pad = PadDip * scale, size = SizeDip * scale;
    return new Rect(win.Left * scale + pad, win.Top * scale + pad, size, size);
  }

  // The open player grows from the bubble toward the middle of the screen.
  Rect PanelPx() {
    Rect b = BubblePx(), wa = WorkArea();
    double x = b.Left + b.Width / 2 > wa.Left + wa.Width / 2 ? b.Right - contentW : b.Left;
    double y = b.Top + b.Height / 2 > wa.Top + wa.Height / 2 ? b.Bottom - contentH : b.Top;
    x = Math.Max(wa.Left, Math.Min(x, wa.Right - contentW));
    y = Math.Max(wa.Top, Math.Min(y, wa.Bottom - contentH));
    return new Rect(x, y, contentW, contentH);
  }

  void PlaceAtSavedSpot() {
    Rect wa = WorkArea();
    double box = (SizeDip + PadDip * 2) * scale;
    double x = wa.Right - box - 24 * scale, y = wa.Bottom - box - 24 * scale;
    try {
      var parts = File.ReadAllText(posFile).Split(',');
      x = double.Parse(parts[0]); y = double.Parse(parts[1]);
    } catch (Exception) { }
    x = Math.Max(wa.Left, Math.Min(x, wa.Right - box));
    y = Math.Max(wa.Top, Math.Min(y, wa.Bottom - box));
    win.Left = x / scale;
    win.Top = y / scale;
  }

  void SaveSpot() {
    try { File.WriteAllText(posFile, string.Format("{0},{1}", (int)(win.Left * scale), (int)(win.Top * scale))); } catch (Exception) { }
  }

  // ---- open and close ----
  void Expand(bool focus) {
    if (animating) return;
    if (open) { if (focus) Focus(); return; }
    // The page's child window can come and go; the size measured at start still holds.
    if (!Measure() && contentW == 0) { Log("expand: could not measure the player window"); return; }
    Log(string.Format("expand: page {0}x{1} at offset {2},{3}", contentW, contentH, offX, offY));
    Rect panel = PanelPx(), bubble = BubblePx();
    // Put the page where the panel goes; the region starts as the bubble's circle.
    MwNative.SetWindowPos(edge, Topmost, (int)panel.Left - offX, (int)panel.Top - offY, 0, 0, 0x0001 | 0x0010 | 0x0040);
    win.Opacity = 0;
    for (int i = 0; i < 5; i++) MwNative.DwmFlush(); // let Edge draw the page again before it grows
    Animate(Relative(bubble, panel), new Rect(0, 0, contentW, contentH), bubble.Width, RadiusDip * 2 * scale);
    open = true;
    leaveTicks = 0;
    if (focus) Focus();
  }

  void Collapse() {
    if (!open || animating) return;
    Log("collapse");
    Rect panel = PanelPx(), bubble = BubblePx();
    Animate(new Rect(0, 0, contentW, contentH), Relative(bubble, panel), RadiusDip * 2 * scale, bubble.Width);
    MwNative.SetWindowRgn(edge, MwNative.CreateRectRgn(0, 0, 0, 0), true);
    MwNative.ShowWindow(edge, 0); // hidden, so no empty block stays behind
    open = false;
    win.Opacity = 1;
    Grow(1);
  }

  void Focus() {
    MwNative.SetForegroundWindow(edge);
  }

  static Rect Relative(Rect r, Rect panel) { return new Rect(r.Left - panel.Left, r.Top - panel.Top, r.Width, r.Height); }

  // Grows or shrinks the visible part of the page, one frame per screen refresh.
  void Animate(Rect from, Rect to, double fromRound, double toRound) {
    animating = true;
    var clock = Stopwatch.StartNew();
    while (true) {
      double t = Math.Min(1, clock.ElapsedMilliseconds / (double)AnimMs);
      double e = 1 - Math.Pow(1 - t, 3);
      double l = from.Left + (to.Left - from.Left) * e, tp = from.Top + (to.Top - from.Top) * e;
      double w = from.Width + (to.Width - from.Width) * e, h = from.Height + (to.Height - from.Height) * e;
      int round = (int)(fromRound + (toRound - fromRound) * e);
      int x1 = offX + (int)l, y1 = offY + (int)tp;
      MwNative.SetWindowRgn(edge, MwNative.CreateRoundRectRgn(x1, y1, x1 + (int)w + 1, y1 + (int)h + 1, round, round), true);
      if (t >= 1) break;
      MwNative.DwmFlush();
    }
    animating = false;
  }

  // ---- watching the cursor and the window ----
  void Watch() {
    if (!MwNative.IsWindow(edge)) { Quit(); return; }
    if (!open || animating) return;
    // The page can resize its window (the grip in its corner): follow the new size.
    int oldW = contentW, oldH = contentH;
    if (Measure() && (oldW != contentW || oldH != contentH)) {
      int r = (int)(RadiusDip * 2 * scale);
      MwNative.SetWindowRgn(edge, MwNative.CreateRoundRectRgn(offX, offY, offX + contentW + 1, offY + contentH + 1, r, r), true);
    }
    MwNative.POINT p;
    MwNative.GetCursorPos(out p);
    Rect panel = PanelPx();
    panel.Inflate(8 * scale, 8 * scale);
    bool inside = panel.Contains(new Point(p.X, p.Y)) || BubblePx().Contains(new Point(p.X, p.Y));
    bool buttonDown = (MwNative.GetAsyncKeyState(0x01) & 0x8000) != 0; // e.g. dragging the resize grip
    if (inside || buttonDown) { leaveTicks = 0; return; }
    if (++leaveTicks >= 8) Collapse(); // about half a second away
  }

  void Poll() {
    var client = new WebClient();
    client.DownloadStringCompleted += delegate (object s, DownloadStringCompletedEventArgs e) {
      if (e.Error != null) { if (++misses >= 6) Quit(); return; }
      misses = 0;
      string json = e.Result;
      var img = Regex.Match(json, "\"image\":\"([^\"]*)\"").Groups[1].Value;
      bool playing = json.Contains("\"playing\":true");
      bool musicPlaying = json.Contains("\"musicPlaying\":true");
      var musicImg = Regex.Match(json, "\"music\":\"([^\"]*)\"").Groups[1].Value;
      int count = int.Parse(Regex.Match(json, "\"summons\":(\\d+)").Groups[1].Value);
      if (summons >= 0 && count > summons) Expand(true);
      summons = count;
      // Big bubble: the podcast (or the music when there's no podcast). Small one: the music.
      string big = img.Length > 0 ? img : musicImg;
      bool bigPlaying = img.Length > 0 ? playing : musicPlaying;
      string small = img.Length > 0 ? musicImg : "";
      ring.Opacity = playing || musicPlaying ? 1 : 0;
      art.Opacity = bigPlaying ? 1 : 0.85;
      if ((spin.HasAnimatedProperties) != bigPlaying) Spin(spin, bigPlaying, 12);
      if ((miniSpin.HasAnimatedProperties) != musicPlaying) Spin(miniSpin, musicPlaying, 6);
      if (big != shownImage) { shownImage = big; art.Fill = big.Length == 0 ? Placeholder() : Art(big); }
      if (small != shownMusic) {
        shownMusic = small;
        mini.Visibility = small.Length == 0 ? Visibility.Collapsed : Visibility.Visible;
        if (small.Length > 0) mini.Fill = Art(small);
      }
    };
    client.DownloadStringAsync(new Uri(server + "/bubble"));
  }

  void Post(string path) {
    try { new WebClient().UploadStringAsync(new Uri(server + path), "POST", ""); } catch (Exception) { }
  }

  void Quit() {
    SaveSpot();
    Application.Current.Shutdown();
  }
}
'@

# Compiling takes seconds, so keep the result and reuse it until the code changes.
$hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($source))).Replace('-', '').Substring(0, 16)
$cacheDir = Join-Path $env:LOCALAPPDATA 'MagicWindowcache'
$dll = Join-Path $cacheDir "bubble-$hash.dll"
if (-not (Test-Path $dll)) {
  New-Item -ItemType Directory -Force $cacheDir | Out-Null
  Get-ChildItem $cacheDir -Filter 'bubble-*.dll' -ErrorAction SilentlyContinue | Remove-Item -ErrorAction SilentlyContinue
  Add-Type -TypeDefinition $source -ReferencedAssemblies PresentationFramework, PresentationCore, WindowsBase, System.Xaml -OutputAssembly $dll -OutputType Library
}
Add-Type -Path $dll

$dataDir = Join-Path $env:LOCALAPPDATA 'MagicWindow'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
try {
  ([MwBubble]::new('http://127.0.0.1:8888', (Join-Path $dataDir 'bubble.txt'))).Run()
} finally {
  $mutex.ReleaseMutex()
}
