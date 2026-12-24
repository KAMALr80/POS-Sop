# Stops the development servers running on this computer (Node.js, PHP, Python and similar programs that
# listen on the usual local ports), so that only the SOP POS runs. Nothing is deleted, and MySQL, XAMPP,
# Docker, browsers and editors are not touched. Log: windows\logs\only-pos.log
param([switch]$Elevated)
$ErrorActionPreference = "Continue"
. (Join-Path $PSScriptRoot "common.ps1")
StartLog $(if ($Elevated) { "only-pos-admin" } else { "only-pos" })

$programs = @("node", "php", "python", "pythonw", "bun", "deno")
$launchers = @("node", "npm", "cmd", "powershell", "pwsh", "php", "python", "bun")

function DevPort([int]$p) {
    return ($p -ge 3000 -and $p -le 3999) -or ($p -ge 5000 -and $p -le 5999) -or ($p -ge 8000 -and $p -le 9000) -or (@(4000, 4200, 4321) -contains $p)
}
function Servers {
    foreach ($g in (Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { DevPort $_.LocalPort } | Group-Object OwningProcess)) {
        $p = Get-Process -Id ([int]$g.Name) -ErrorAction SilentlyContinue
        if ($p -and $programs -contains $p.ProcessName.ToLower()) {
            [pscustomobject]@{ Id = $p.Id; Name = $p.ProcessName; Ports = (($g.Group.LocalPort | Sort-Object -Unique) -join ", ") }
        }
    }
}
# Commands such as "npm run dev" or an older start.ps1 start a stopped server again: those are stopped too.
function Launcher([int]$id) {
    $c = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
    if (-not $c) { return $null }
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.ParentProcessId)" -ErrorAction SilentlyContinue
    if (-not $p -or $p.ProcessId -eq $PID) { return $null }
    $name = [IO.Path]::GetFileNameWithoutExtension($p.Name).ToLower()
    if ($launchers -contains $name -and $p.CommandLine -match 'start\.ps1|run\.ps1|server\.mjs|artisan|\bnpm\b|npm-cli|\bnext\b|vite|nodemon|concurrently') { return $p }
    return $null
}

for ($round = 1; $round -le 4; $round++) {
    $list = @(Servers)
    if (-not $list) { break }
    foreach ($s in $list) {
        $boss = Launcher $s.Id
        $id = $s.Id
        if ($boss) { $id = [int]$boss.ProcessId; Write-Host "Port $($s.Ports): $($s.Name) ($($s.Id)), started by $($boss.CommandLine)" }
        else { Write-Host "Port $($s.Ports): $($s.Name) ($($s.Id))" }
        & taskkill.exe /T /F /PID $id 2>&1 | ForEach-Object { Write-Host "   $_" }
    }
    Start-Sleep -Seconds 7   # a supervisor needs a few seconds to start its server again
}

$left = @(Servers)
if ($left -and -not $Elevated) {
    Write-Host "Some servers were started as administrator. Windows now asks for permission: choose Yes." -ForegroundColor Yellow
    try {
        Start-Process powershell -Verb RunAs -Wait -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Elevated"
    } catch { Write-Host "Permission was not given." -ForegroundColor Yellow }
    $left = @(Servers)
}
if ($Elevated -or $left) {
    # what brings them back when Windows starts; only listed, not changed
    Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { "$($_.Actions.Execute) $($_.Actions.Arguments)" -match 'start\.ps1|start\.bat|server\.mjs|artisan|node' } |
        ForEach-Object { Write-Host "Starts with Windows (task): $($_.TaskPath)$($_.TaskName): $($_.Actions.Execute) $($_.Actions.Arguments)" }
}
Get-ChildItem ([Environment]::GetFolderPath("Startup")) -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "Startup folder: $($_.Name)" }
if ($left) { $left | ForEach-Object { Write-Host "STILL RUNNING: port $($_.Ports), $($_.Name) ($($_.Id))" -ForegroundColor Red } }
else { Write-Host "All other local servers are stopped." -ForegroundColor Green }
try { Stop-Transcript | Out-Null } catch { }
exit 0
