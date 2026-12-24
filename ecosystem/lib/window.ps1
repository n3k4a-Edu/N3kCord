# Captures a process's main window and lists what it exposes to Windows UI Automation.
param([Parameter(Mandatory)][int]$ProcessId, [Parameter(Mandatory)][string]$Screenshot, [int]$Width = 0)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class Win {
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    public struct RECT { public int L, T, R, B; }
}
"@
[void][Win]::SetProcessDPIAware()
$process = Get-Process -Id $ProcessId
$handle = $process.MainWindowHandle
if ($handle -eq [IntPtr]::Zero) { '{"window":false}'; exit }
$r = New-Object Win+RECT
[void][Win]::GetWindowRect($handle, [ref]$r)
$bitmap = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$dc = $graphics.GetHdc()
# 2 = PW_RENDERFULLCONTENT, needed for GPU-drawn windows
$ok = [Win]::PrintWindow($handle, $dc, 2)
$graphics.ReleaseHdc($dc); $graphics.Dispose()
# The sign-in QR code is on the right, so pictures for publishing keep only the left part
if ($Width -gt 0) { $left = $bitmap.Clone((New-Object System.Drawing.Rectangle 8, 0, $Width, ($bitmap.Height - 8)), $bitmap.PixelFormat); $bitmap.Dispose(); $bitmap = $left }
$bitmap.Save($Screenshot); $bitmap.Dispose()
$root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
$all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
$elements = @($all | Select-Object -First 80 | ForEach-Object { @{ type = $_.Current.ControlType.ProgrammaticName -replace "ControlType\."; name = $_.Current.Name } })
@{ window = $true; title = $process.MainWindowTitle; captured = $ok; elementCount = $all.Count; elements = $elements } | ConvertTo-Json -Depth 4 -Compress
