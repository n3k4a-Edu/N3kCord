# Presses a named button in a process's window through Windows UI Automation.
param([Parameter(Mandatory)][int]$ProcessId, [Parameter(Mandatory)][string]$Name)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::FromHandle((Get-Process -Id $ProcessId).MainWindowHandle)
$byName = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::NameProperty), $Name
$pattern = $null
foreach ($e in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $byName)) {
    if ($e.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $pattern.Invoke(); "pressed"; exit 0 }
}
Write-Error "No button named $Name"
