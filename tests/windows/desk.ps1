Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing, System.Drawing.Common, System.Drawing.Primitives, System.Runtime, System.Collections, System.Threading.Thread @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class Desk {
  [StructLayout(LayoutKind.Sequential)] public struct Box { public int L, T, R, B; }
  delegate bool Each(IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out Box b);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint p);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, int d, IntPtr e);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr Style(IntPtr w, int i);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  public static void Sharp() { SetProcessDpiAwarenessContext((IntPtr)(-4)); }
  static string Title(IntPtr w) { var s = new StringBuilder(200); GetWindowTextW(w, s, 200); return s.ToString(); }
  public static string Windows(uint pid) {
    var all = new List<string>();
    EnumWindows((w, l) => {
      uint p; GetWindowThreadProcessId(w, out p);
      if (p == pid && IsWindowVisible(w)) { Box b; GetWindowRect(w, out b); all.Add(Title(w) + "|" + b.L + "|" + b.T + "|" + (b.R - b.L) + "|" + (b.B - b.T) + "|" + Style(w, -20).ToInt64().ToString("x")); }
      return true;
    }, IntPtr.Zero);
    return string.Join("\n", all);
  }
  public static string Front() { return Title(GetForegroundWindow()); }
  public static void Move(int x, int y) { SetCursorPos(x, y); }
  public static void Click(int x, int y) { SetCursorPos(x, y); Thread.Sleep(150); mouse_event(2, 0, 0, 0, IntPtr.Zero); Thread.Sleep(40); mouse_event(4, 0, 0, 0, IntPtr.Zero); }
  public static void Wheel(int d) { mouse_event(0x800, 0, 0, d, IntPtr.Zero); }
  public static void Drag(int x, int y, int tx, int ty) {
    SetCursorPos(x, y); Thread.Sleep(150); mouse_event(2, 0, 0, 0, IntPtr.Zero);
    for (int i = 1; i <= 30; i++) { SetCursorPos(x + (tx - x) * i / 30, y + (ty - y) * i / 30); Thread.Sleep(15); }
    mouse_event(4, 0, 0, 0, IntPtr.Zero);
  }
  public static void Shot(string path, int x, int y, int w, int h) {
    using (var b = new Bitmap(w, h)) { using (var g = Graphics.FromImage(b)) g.CopyFromScreen(x, y, 0, 0, b.Size); b.Save(path); }
  }
  public static string Film(string path, int cx, int cy, int x, int y, int w, int h, int many) {
    var list = new List<Bitmap>(); var at = new List<string>(); var clock = System.Diagnostics.Stopwatch.StartNew();
    SetCursorPos(cx, cy); Thread.Sleep(300); mouse_event(2, 0, 0, 0, IntPtr.Zero); mouse_event(4, 0, 0, 0, IntPtr.Zero);
    clock.Restart();
    for (int i = 0; i < many; i++) { var b = new Bitmap(w, h); using (var g = Graphics.FromImage(b)) g.CopyFromScreen(x, y, 0, 0, b.Size); list.Add(b); at.Add(clock.ElapsedMilliseconds.ToString()); }
    int cols = 8; int rows = (many + cols - 1) / cols;
    using (var all = new Bitmap(w * cols, h * rows)) { using (var g = Graphics.FromImage(all)) for (int i = 0; i < many; i++) g.DrawImage(list[i], (i % cols) * w, (i / cols) * h, w, h); all.Save(path); }
    return string.Join(" ", at);
  }
}
"@
[Desk]::Sharp()
[Console]::OutputEncoding = [Text.Encoding]::UTF8
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try { $answer = Invoke-Expression $line | Out-String } catch { $answer = "FAILED $_" }
  [Console]::Out.WriteLine(($answer.Trim() -replace "`r", "") + "`n<<end>>")
  [Console]::Out.Flush()
}
