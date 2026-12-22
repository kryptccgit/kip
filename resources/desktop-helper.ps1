# Kip Agent's mouse and keyboard helper for desktop tools (Windows).
# One command per line on stdin, as JSON; one JSON answer per line on stdout. Started by electron/desktop.ts
# only while a thread holds the desktop, and ended when it lets go. Text travels as base64 so the console's
# code page can't mangle it.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class KD {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion U; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int max);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] public static extern int DwmGetInt(IntPtr h, int attr, out int v, int size);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool altTab);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO i);
  [DllImport("kernel32.dll")] public static extern uint GetTickCount();
  // When this helper last sent input, so the person's own input can be told from it.
  static uint ours = 0;
  public static void Mark() { ours = GetTickCount(); }
  // Milliseconds since the person last used the mouse or keyboard, not counting this helper's own input. Large when unknown.
  public static long PersonIdle() {
    LASTINPUTINFO i = new LASTINPUTINFO(); i.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
    if (!GetLastInputInfo(ref i)) return 1000000;
    if (ours != 0 && unchecked((int)(i.dwTime - ours)) <= 250) return 1000000;
    return unchecked((long)(uint)(GetTickCount() - i.dwTime));
  }

  static void Send(INPUT i) {
    if (SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))) != 1) throw new Exception("Windows refused the input. A window running as administrator does that.");
    Mark();
  }
  static void Mouse(uint flags, uint data) { INPUT i = new INPUT(); i.type = 0; i.U.mi.dwFlags = flags; i.U.mi.mouseData = data; Send(i); }
  static void Key(ushort vk, ushort scan, uint flags) { INPUT i = new INPUT(); i.type = 1; i.U.ki.wVk = vk; i.U.ki.wScan = scan; i.U.ki.dwFlags = flags; Send(i); }

  [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X; public int Y; }
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr t);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr t, int cls, IntPtr buf, int len, out int need);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthority(IntPtr sid, uint n);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);
  // 1 when the process runs as administrator (high integrity) or above, 0 when not, -1 when it cannot be read.
  static int Elevated(uint pid) {
    IntPtr p = OpenProcess(0x1000, false, pid); if (p == IntPtr.Zero) return -1;
    IntPtr t; if (!OpenProcessToken(p, 8, out t)) { CloseHandle(p); return -1; }
    int n; GetTokenInformation(t, 25, IntPtr.Zero, 0, out n); IntPtr b = Marshal.AllocHGlobal(Math.Max(n, 1)); int r = -1;
    if (GetTokenInformation(t, 25, b, n, out n)) { IntPtr sid = Marshal.ReadIntPtr(b); int c = Marshal.ReadByte(GetSidSubAuthorityCount(sid)); r = Marshal.ReadInt32(GetSidSubAuthority(sid, (uint)(c - 1))) >= 0x3000 ? 1 : 0; }
    Marshal.FreeHGlobal(b); CloseHandle(t); CloseHandle(p); return r;
  }
  // Why Windows refuses this program's input, as far as can be told: the window in front runs as administrator, or
  // Windows' typing service (ctfmon) does. The second is a sign, not a proven cause: on 2026-12-20 input was refused
  // while unwanted software ran as administrator from every sign-in, and ctfmon ran as administrator with it; with the
  // software removed, input worked although ctfmon still ran as administrator. Otherwise unknown.
  static string Why() {
    uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    if (pid != 0 && Elevated(pid) == 1) return "BLOCKED:front";
    foreach (var c in System.Diagnostics.Process.GetProcessesByName("ctfmon")) { if (Elevated((uint)c.Id) == 1) return "BLOCKED:typing"; }
    return "BLOCKED";
  }
  // When Windows refuses even to set the pointer where it already is, it is refusing this program's input as a whole.
  // Say so, not "missed". Typing and keys ask the same before sending, since Windows drops refused keys silently.
  static void Probe() { PT p; GetCursorPos(out p); if (!SetCursorPos(p.X, p.Y)) throw new Exception(Why()); }
  public static void Move(int x, int y) {
    if (SetCursorPos(x, y)) { Mark(); return; }
    PT p; GetCursorPos(out p);
    if (!SetCursorPos(p.X, p.Y)) throw new Exception(Why());
    throw new Exception("The pointer could not be moved there.");
  }
  public static string Where() { POINT p; GetCursorPos(out p); return p.X + "," + p.Y; }
  public static void Click(int x, int y, string button, int count) {
    uint down = button == "right" ? 0x0008u : button == "middle" ? 0x0020u : 0x0002u;
    uint up = button == "right" ? 0x0010u : button == "middle" ? 0x0040u : 0x0004u;
    Move(x, y); Thread.Sleep(40);
    for (int n = 0; n < count; n++) { Mouse(down, 0); Thread.Sleep(25); Mouse(up, 0); Thread.Sleep(70); }
  }
  public static void Drag(int x1, int y1, int x2, int y2) {
    Move(x1, y1); Thread.Sleep(60); Mouse(0x0002, 0); Thread.Sleep(80);
    for (int s = 1; s <= 12; s++) { Move(x1 + (x2 - x1) * s / 12, y1 + (y2 - y1) * s / 12); Thread.Sleep(15); }
    Thread.Sleep(60); Mouse(0x0004, 0);
  }
  // Positive is down the page, like a wheel turned toward you.
  public static void Scroll(int x, int y, int notches) { Move(x, y); Thread.Sleep(40); Mouse(0x0800, unchecked((uint)(-notches * 120))); }
  public static void Type(string text) {
    Probe();
    foreach (char c in text) {
      if (c == '\r') continue;
      if (c == '\n') { Key(0x0D, 0, 0); Key(0x0D, 0, 2); }
      else { Key(0, c, 0x0004); Key(0, c, 0x0004 | 0x0002); }
      Thread.Sleep(4);
    }
  }
  public static void Keys(int[] vks) {
    Probe();
    foreach (int v in vks) { Key((ushort)v, 0, 0); Thread.Sleep(15); }
    Thread.Sleep(30);
    for (int n = vks.Length - 1; n >= 0; n--) { Key((ushort)vks[n], 0, 2); Thread.Sleep(15); }
  }
  static string Describe(IntPtr h) {
    IntPtr root = GetAncestor(h, 2); if (root == IntPtr.Zero) root = h;
    uint pid; GetWindowThreadProcessId(root, out pid);
    StringBuilder s = new StringBuilder(300); GetWindowText(root, s, 300);
    return pid + "|" + Convert.ToBase64String(Encoding.UTF8.GetBytes(s.ToString())) + "|" + root.ToInt64();
  }
  // The part of a window you can see (without the invisible resize border).
  static RECT Bounds(IntPtr h) { RECT r; if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out r); return r; }
  public static string Rect(long hwnd) {
    IntPtr h = new IntPtr(hwnd);
    if (!IsWindow(h) || !IsWindowVisible(h)) return "gone";
    if (IsIconic(h)) return "min";
    RECT r = Bounds(h); return r.L + "," + r.T + "," + (r.R - r.L) + "," + (r.B - r.T);
  }
  // Open windows a person could point at: visible, not minimised, not hidden by Windows, with a title.
  public static string Windows() {
    StringBuilder sb = new StringBuilder();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int cloaked = 0; DwmGetInt(h, 14, out cloaked, 4); if (cloaked != 0) return true;
      StringBuilder s = new StringBuilder(300); GetWindowText(h, s, 300); if (s.Length == 0) return true;
      RECT r = Bounds(h); if (r.R - r.L < 120 || r.B - r.T < 80) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      sb.Append(h.ToInt64()).Append('|').Append(pid).Append('|').Append(Convert.ToBase64String(Encoding.UTF8.GetBytes(s.ToString()))).Append(';');
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }
  public static string At(int x, int y) { POINT p; p.X = x; p.Y = y; return Describe(WindowFromPoint(p)); }
  // Bring a window to the front. Windows lets a background program do that only in some cases: while it shares the
  // input of the window in front (joined for the moment it takes), and while Alt is held down (documented: pressing Alt
  // lifts the foreground lock). Alt goes down with an unassigned key (0xE8) between, so letting go of it opens no menu
  // in either window. Last, the way Alt+Tab does it. True when the window really is in front after.
  public static bool Focus(long hwnd) {
    IntPtr h = new IntPtr(hwnd);
    if (!IsWindow(h) || !IsWindowVisible(h)) return false;
    if (IsIconic(h)) ShowWindow(h, 9);
    uint pid; uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out pid); uint me = GetCurrentThreadId();
    bool joined = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
    try { BringWindowToTop(h); SetForegroundWindow(h); } finally { if (joined) AttachThreadInput(me, fg, false); Mark(); }
    Thread.Sleep(150);
    if (GetForegroundWindow() == h) return true;
    Key(0x12, 0, 0); Key(0xE8, 0, 0); Key(0xE8, 0, 2);
    try { SetForegroundWindow(h); BringWindowToTop(h); } finally { Key(0x12, 0, 2); }
    Thread.Sleep(150);
    if (GetForegroundWindow() == h) return true;
    SwitchToThisWindow(h, true); Mark();
    Thread.Sleep(250);
    return GetForegroundWindow() == h;
  }
  public static string Pid(long hwnd) { IntPtr h = new IntPtr(hwnd); if (!IsWindow(h)) return "0"; uint pid; GetWindowThreadProcessId(h, out pid); return pid.ToString(); }
  public static string Front() { return Describe(GetForegroundWindow()); }
}
'@
[KD]::SetProcessDPIAware() | Out-Null
$uia = $false
try { Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $uia = $true } catch { }
# A window's parts (buttons, fields, links, menu items) from UI Automation, for the elements tool: type, name, where on
# the screen, whether it is enabled, has the keyboard, is a password box. Never a field's value. Breadth first, so the
# window's own frame comes before deep content; stops at the limit, 3,000 nodes looked at, or 8 seconds.
$parts = $false
if ($uia) {
  try {
    Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Text;
using System.Windows.Automation;
public static class UE {
  static readonly HashSet<string> Acting = new HashSet<string> { "Button", "Edit", "CheckBox", "RadioButton", "ComboBox", "Hyperlink", "MenuItem", "TabItem", "ListItem", "TreeItem", "Slider", "SplitButton", "Spinner", "DataItem", "Document" };
  static string Kind(AutomationElement.AutomationElementInformation c) { return c.ControlType.ProgrammaticName.Replace("ControlType.", ""); }
  // The button, field or link at a point: what is under it, or the nearest one around it.
  public static AutomationElement Holder(AutomationElement e) {
    AutomationElement x = e;
    for (int i = 0; i < 5 && x != null; i++) { if (Acting.Contains(Kind(x.Current))) return x; x = TreeWalker.ControlViewWalker.GetParent(x); }
    return e;
  }
  public static string NameAt(int x, int y) { return (Holder(AutomationElement.FromPoint(new System.Windows.Point(x, y))).Current.Name ?? "").Trim(); }

  // Watching while the person shows how something is done: which button or field each press of the mouse was on, and
  // which fields changed. No key is read and no text is kept, only how long a field's text is.
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetCursorPos(out KD_PT p);
  [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] struct KD_PT { public int X; public int Y; }
  static volatile bool on; static System.Threading.Thread worker; static StringBuilder log = new StringBuilder(); static int rows;
  static AutomationElement field; static int length;
  static int Len(AutomationElement e) {
    try { object p; if (e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) return ((ValuePattern)p).Current.Value.Length; if (e.TryGetCurrentPattern(TextPattern.Pattern, out p)) return ((TextPattern)p).DocumentRange.GetText(100000).Length; } catch { }
    return -1;
  }
  static string App(int pid) {
    try { var p = System.Diagnostics.Process.GetProcessById(pid); try { string d = (p.MainModule.FileVersionInfo.FileDescription ?? "").Trim(); if (d.Length > 0) return d; } catch { } return p.ProcessName; } catch { return ""; }
  }
  static string B(string s) { return Convert.ToBase64String(Encoding.UTF8.GetBytes(s ?? "")); }
  static void Row(AutomationElement.AutomationElementInformation c, bool typed) {
    if (rows++ >= 300) return;
    log.Append(c.ProcessId).Append('|').Append(B(App(c.ProcessId))).Append('|').Append(Kind(c)).Append('|').Append(B((c.Name ?? "").Trim())).Append('|').Append(typed ? '1' : '0').Append(c.IsPassword ? '1' : '0').Append(';');
  }
  // The field left just now: say whether its text changed. A password box is always said to need the person.
  static void Leave() {
    AutomationElement f = field; field = null; if (f == null) return;
    try { var c = f.Current; if (c.IsPassword || Len(f) != length) Row(c, true); } catch { }
  }
  static void Enter(AutomationElement e) {
    try {
      if (field != null && Automation.Compare(field, e)) return;
      Leave();
      var c = e.Current; string k = Kind(c);
      if (k == "Edit" || k == "Document") { length = c.IsPassword ? -1 : Len(e); field = e; }
    } catch { }
  }
  static void Work() {
    bool was = (GetAsyncKeyState(1) & 0x8000) != 0; int tick = 0;
    while (on) {
      bool down = (GetAsyncKeyState(1) & 0x8000) != 0;
      if (down && !was) {
        try {
          KD_PT p; GetCursorPos(out p);
          AutomationElement e = Holder(AutomationElement.FromPoint(new System.Windows.Point(p.X, p.Y)));
          Enter(e);
          var c = e.Current; if (field == null) Row(c, false);
        } catch { }
      } else if (++tick % 25 == 0) { try { Enter(AutomationElement.FocusedElement); } catch { } }
      was = down; System.Threading.Thread.Sleep(12);
    }
    Leave();
  }
  public static void Watch() { Watched(); log.Length = 0; rows = 0; on = true; worker = new System.Threading.Thread(Work); worker.IsBackground = true; worker.Start(); }
  public static string Watched() { on = false; if (worker != null) { worker.Join(4000); worker = null; } return log.ToString(); }

  // Press the one enabled button of a window with this very name, in the background. "": there is no single one, nothing was pressed.
  public static string Press(long hwnd, string name) {
    AutomationElement root = AutomationElement.FromHandle(new IntPtr(hwnd));
    var c = new AndCondition(new PropertyCondition(AutomationElement.NameProperty, name), new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button), new PropertyCondition(AutomationElement.IsInvokePatternAvailableProperty, true));
    AutomationElementCollection all = root.FindAll(TreeScope.Descendants, c);
    if (all.Count != 1 || !all[0].Current.IsEnabled || all[0].Current.IsOffscreen) return "";
    var press = (InvokePattern)all[0].GetCurrentPattern(InvokePattern.Pattern);
    string wrong = null;
    // Some programs answer only once the box they open is closed again: the press has landed, so it is not waited for.
    var t = new System.Threading.Thread(() => { try { press.Invoke(); } catch (Exception e) { wrong = e.Message; } });
    t.IsBackground = true; t.Start(); t.Join(1500);
    return wrong == null ? "pressed" : "failed: " + wrong;
  }
  public static string List(long hwnd, int max) {
    AutomationElement root = AutomationElement.FromHandle(new IntPtr(hwnd));
    TreeWalker w = TreeWalker.ControlViewWalker;
    var q = new Queue<KeyValuePair<AutomationElement, int>>();
    q.Enqueue(new KeyValuePair<AutomationElement, int>(root, 0));
    var sb = new StringBuilder();
    int seen = 0, n = 0;
    DateTime stop = DateTime.UtcNow.AddSeconds(8);
    while (q.Count > 0 && n < max && seen < 3000 && DateTime.UtcNow < stop) {
      var kv = q.Dequeue(); seen++;
      try {
        AutomationElement.AutomationElementInformation c = kv.Key.Current;
        if (kv.Value > 0 && !c.IsOffscreen) {
          System.Windows.Rect r = c.BoundingRectangle;
          string type = c.ControlType.ProgrammaticName.Replace("ControlType.", "");
          string name = (c.Name ?? "").Trim();
          if (!r.IsEmpty && r.Width >= 2 && r.Height >= 2 && (name.Length > 0 || Acting.Contains(type))) {
            if (name.Length > 120) name = name.Substring(0, 120);
            sb.Append(type).Append('|').Append(Convert.ToBase64String(Encoding.UTF8.GetBytes(name))).Append('|')
              .Append((int)r.X).Append(',').Append((int)r.Y).Append(',').Append((int)r.Width).Append(',').Append((int)r.Height).Append('|')
              .Append(c.IsEnabled ? '1' : '0').Append(c.HasKeyboardFocus ? '1' : '0').Append(c.IsPassword ? '1' : '0').Append(';');
            n++;
          }
        }
        if (kv.Value < 30) {
          AutomationElement ch = w.GetFirstChild(kv.Key);
          while (ch != null) { q.Enqueue(new KeyValuePair<AutomationElement, int>(ch, kv.Value + 1)); ch = w.GetNextSibling(ch); }
        }
      } catch { }
    }
    return sb.ToString();
  }
}
'@
    $parts = $true
  } catch { }
}
function Split-Window([string]$s) { $p = $s.Split('|'); return @{ pid = [int]$p[0]; title = $p[1]; hwnd = [long]$p[2] } }
[Console]::Out.WriteLine('{"ready":true}')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $out = @{ ok = $true }
  try {
    $c = $line | ConvertFrom-Json
    switch ($c.do) {
      'move'   { [KD]::Move([int]$c.x, [int]$c.y) }
      'where'  { $out.at = [KD]::Where() }
      'click'  { [KD]::Click([int]$c.x, [int]$c.y, [string]$c.button, [int]$c.count) }
      'drag'   { [KD]::Drag([int]$c.x, [int]$c.y, [int]$c.x2, [int]$c.y2) }
      'scroll' { [KD]::Scroll([int]$c.x, [int]$c.y, [int]$c.notches) }
      'type'   { [KD]::Type([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([string]$c.text))) }
      'keys'   { [KD]::Keys([int[]]$c.vks) }
      'at'     { $w = Split-Window ([KD]::At([int]$c.x, [int]$c.y)); $out.pid = $w.pid; $out.title = $w.title; $out.hwnd = $w.hwnd }
      'windows' { $out.list = [KD]::Windows() }
      'rect'   { $out.rect = [KD]::Rect([long]$c.hwnd) }
      'pid'    { $out.pid = [int][KD]::Pid([long]$c.hwnd) }
      'idle'   { $out.idle = [KD]::PersonIdle() }
      'focus'  { $out.front = [KD]::Focus([long]$c.hwnd) }
      'name'   { $out.name = ''; if ($parts) { try { $out.name = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([UE]::NameAt([int]$c.x, [int]$c.y))) } catch { } } }
      'watch'  { if (-not $parts) { throw "Windows UI Automation is not available here." }; [UE]::Watch() }
      'watched' { $out.list = [UE]::Watched() }
      'press'  { $out.press = ''; if ($parts) { try { $out.press = [UE]::Press([long]$c.hwnd, [string]$c.name) } catch { } } }
      'elements' {
        if (-not $parts) { throw "Windows UI Automation is not available here." }
        $out.list = [UE]::List([long]$c.hwnd, [int]$c.max)
      }
      'front'  {
        $w = Split-Window ([KD]::Front()); $out.pid = $w.pid; $out.title = $w.title; $out.hwnd = $w.hwnd
        # Whether the field that has the keyboard is a password box. Unknown counts as no: this is a best effort.
        $out.password = $false
        if ($uia) { try { $out.password = [bool][System.Windows.Automation.AutomationElement]::FocusedElement.Current.IsPassword } catch { } }
      }
      'bye'    { [Console]::Out.WriteLine('{"ok":true}'); exit 0 }
      default  { throw "Unknown command." }
    }
  } catch {
    $e = $_.Exception; if ($e.InnerException) { $e = $e.InnerException }
    $out = @{ ok = $false; error = [string]$e.Message }
  }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress))
}
