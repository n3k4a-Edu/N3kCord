# Moves Phoenix's window and measures the overlay, for ecosystem/phoenix-overlay-e2e.ts. Reads one command per line and
# answers each with one line of JSON.
param([Parameter(Mandatory)][int]$ProcessId)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms @"
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading; using System.Windows.Forms;
public struct Rect { public int L, T, R, B; }
public struct Dot { public int X, Y; }
public class Cover : Form { protected override bool ShowWithoutActivation { get { return true; } } }
public static class Win {
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int name, out Rect r, int size);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hgt, uint flags);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint how);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLong(IntPtr h, int index);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Dot p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint how);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out Dot p);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);

    delegate bool OnMonitor(IntPtr monitor, IntPtr dc, ref Rect r, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, OnMonitor callback, IntPtr data);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int kind, out uint x, out uint y);
    // Position, size and scaling of each display
    public static int[][] Displays() {
        var all = new System.Collections.Generic.List<int[]>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref Rect r, IntPtr data) => {
            uint x, y; GetDpiForMonitor(m, 0, out x, out y);
            all.Add(new[] { r.L, r.T, r.R - r.L, r.B - r.T, (int)x }); return true;
        }, IntPtr.Zero);
        return all.ToArray();
    }

    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr to, int tx, int ty, int w, int h, IntPtr from, int x, int y, uint how);
    public static void Copy(IntPtr to, int x, int y, int w, int h) {
        var screen = GetDC(IntPtr.Zero); BitBlt(to, 0, 0, w, h, screen, x, y, 0x40CC0020); ReleaseDC(IntPtr.Zero, screen);
    }

    // Real pixels, also on a display with another scaling
    public static void Aware() { SetThreadDpiAwarenessContext((IntPtr)(-4)); }
    public static Rect Frame(IntPtr h) { Rect r; DwmGetWindowAttribute(h, 9, out r, 16); return r; }
    public static int[] Array(Rect r) { return new[] { r.L, r.T, r.R - r.L, r.B - r.T }; }
    public static bool Fits(IntPtr phoenix, IntPtr overlay) { Rect r; GetWindowRect(overlay, out r); return r.Equals(Frame(phoenix)); }
    public static bool Topmost(IntPtr h) { return ((long)GetWindowLong(h, -20) & 8) != 0; }
    // How many visible windows are in front of this one
    public static int Depth(IntPtr h) { int n = 0; for (h = GetWindow(h, 3); h != IntPtr.Zero; h = GetWindow(h, 3)) if (IsWindowVisible(h)) n++; return n; }
    public static IntPtr At(int x, int y) { return GetAncestor(WindowFromPoint(new Dot { X = x, Y = y }), 2); }

    // Moves in small steps as a person does, and gives for each how long the overlay needed to be there, in milliseconds
    public static double[] Glide(IntPtr phoenix, IntPtr overlay, int dx, int dy, int dw, int dh, int steps) {
        var lags = new double[steps];
        var clock = new Stopwatch();
        for (int i = 0; i < steps; i++) {
            Rect r; GetWindowRect(phoenix, out r);
            clock.Restart();
            SetWindowPos(phoenix, IntPtr.Zero, r.L + dx, r.T + dy, r.R - r.L + dw, r.B - r.T + dh, 0x14);
            while (!Fits(phoenix, overlay) && clock.ElapsedMilliseconds < 1000) Thread.SpinWait(500);
            lags[i] = Math.Round(clock.Elapsed.TotalMilliseconds, 2);
            int rest = 16 - (int)clock.ElapsedMilliseconds;
            if (rest > 0) Thread.Sleep(rest);
        }
        return lags;
    }
}
"@
[Win]::Aware()
$phoenix = [IntPtr]::Zero; $overlay = [IntPtr]::Zero; $cover = $null; $dot = New-Object Dot
$processes = Get-Process -Id $ProcessId

function Wait-Quiet([int]$Milliseconds) {
    $end = [DateTime]::Now.AddMilliseconds($Milliseconds)
    while ([DateTime]::Now -lt $end) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 10 }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
    $name, $rest = $line -split " "
    $n = @($rest | ForEach-Object { [long]$_ })
    $answer = @{}
    switch ($name) {
        "use" {
            $processes.Refresh(); $phoenix = $processes.MainWindowHandle; $overlay = [IntPtr]$n[0]
            $answer.displays = [Win]::Displays()
        }
        "place" { [void][Win]::SetWindowPos($phoenix, [IntPtr]::Zero, $n[0], $n[1], $n[2], $n[3], 0x14) }
        "glide" { $answer.lags = [Win]::Glide($phoenix, $overlay, $n[0], $n[1], $n[2], $n[3], $n[4]) }
        # 6 = minimise, 9 = restore, 3 = maximise
        "show" { [void][Win]::ShowWindow($phoenix, $n[0]) }
        "raise" { [void][Win]::SetWindowPos($phoenix, [IntPtr]::Zero, 0, 0, 0, 0, 0x13) }
        # Topmost and back, which also works while another program has the focus
        "front" { [void][Win]::SetWindowPos($phoenix, [IntPtr](-1), 0, 0, 0, 0, 0x13); [void][Win]::SetWindowPos($phoenix, [IntPtr](-2), 0, 0, 0, 0, 0x13) }
        # Below everything
        "back" { [void][Win]::SetWindowPos($phoenix, [IntPtr]1, 0, 0, 0, 0, 0x13) }
        # Another program's window in front of a part of Phoenix's
        "cover" {
            $cover = New-Object Cover -Property @{ FormBorderStyle = "None"; StartPosition = "Manual"; BackColor = "Teal"; ShowInTaskbar = $false }
            $cover.Show()
            [void][Win]::SetWindowPos($cover.Handle, [IntPtr](-1), $n[0], $n[1], $n[2], $n[3], 0x10)
            [void][Win]::SetWindowPos($cover.Handle, [IntPtr](-2), 0, 0, 0, 0, 0x13)
        }
        "uncover" { $cover.Close(); $cover = $null }
        "pointer" { [void][Win]::SetCursorPos($n[0], $n[1]) }
        "wait" { Wait-Quiet $n[0] }
        # Only if nothing but Phoenix and the test's own window is there, so that no other window gets into the picture
        "capture" {
            $answer.isOwn = $true
            for ($x = $n[0]; $x -lt $n[0] + $n[2]; $x += 20) { for ($y = $n[1]; $y -lt $n[1] + $n[3]; $y += 20) {
                $at = [Win]::At($x, $y)
                if ($at -ne $phoenix -and -not ($cover -and $at -eq $cover.Handle)) { $answer.isOwn = $false }
            } }
            if ($answer.isOwn) {
                $bitmap = New-Object System.Drawing.Bitmap ([int]$n[2]), ([int]$n[3])
                $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
                # With CAPTUREBLT, as windows that are partly transparent are left out without it
                $dc = $graphics.GetHdc(); [Win]::Copy($dc, $n[0], $n[1], $n[2], $n[3]); $graphics.ReleaseHdc($dc)
                $graphics.Dispose(); $bitmap.Save((Join-Path $env:CAPTURES "$($n[4]).png")); $bitmap.Dispose()
            }
        }
        "color" {
            $bitmap = New-Object System.Drawing.Bitmap 1, 1
            $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
            $dc = $graphics.GetHdc(); [Win]::Copy($dc, $n[0], $n[1], 1, 1); $graphics.ReleaseHdc($dc); $graphics.Dispose()
            $answer.color = "{0:x6}" -f ($bitmap.GetPixel(0, 0).ToArgb() -band 0xffffff); $bitmap.Dispose()
        }
        "state" {}
    }
    [System.Windows.Forms.Application]::DoEvents()
    if ($phoenix -ne [IntPtr]::Zero) {
        $r = New-Object Rect
        [void][Win]::GetWindowRect($overlay, [ref]$r); [void][Win]::GetCursorPos([ref]$dot)
        $front = [Win]::GetForegroundWindow()
        $answer.phoenix = [Win]::Array([Win]::Frame($phoenix)); $answer.overlay = [Win]::Array($r)
        $answer.isMinimised = [Win]::IsIconic($phoenix); $answer.isVisible = [Win]::IsWindowVisible($overlay)
        $answer.isTopmost = [Win]::Topmost($overlay); $answer.hasFocus = $front -eq $overlay
        $answer.phoenixDepth = [Win]::Depth($phoenix); $answer.overlayDepth = [Win]::Depth($overlay)
        $answer.coverDepth = if ($cover) { [Win]::Depth($cover.Handle) } else { -1 }
        $answer.dpi = [Win]::GetDpiForWindow($phoenix); $answer.style = [long][Win]::GetWindowLong($overlay, -20); $answer.pointer = @($dot.X, $dot.Y)
        $answer.isClickedThrough = [Win]::At($r.L + 40, $r.T + 100) -ne $overlay
    }
    [Console]::Out.WriteLine((ConvertTo-Json $answer -Compress -Depth 4)); [Console]::Out.Flush()
}
if ($cover) { $cover.Close() }
