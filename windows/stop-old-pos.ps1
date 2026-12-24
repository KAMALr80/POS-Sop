# Stops an older POS that Windows keeps restarting (as a service or a scheduled task) on port 3000, so that
# this SOP POS can use the port. Stops only; nothing is deleted or uninstalled. Asks for administrator
# permission. Log: windows\logs\stop-old-pos.log
param([switch]$Elevated, [int[]]$Ports = @(3000))
$ErrorActionPreference = "Continue"
. (Join-Path $PSScriptRoot "common.ps1")
if (-not $Elevated) {
    Write-Host "Windows asks for permission to stop the old POS: choose Yes." -ForegroundColor Yellow
    try { Start-Process powershell -Verb RunAs -Wait -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Elevated" }
    catch { Write-Host "Permission was not given." -ForegroundColor Yellow }
    if (Listening 3000) { Write-Host "Port 3000 is still in use." -ForegroundColor Red } else { Write-Host "The old POS is stopped." -ForegroundColor Green }
    exit 0
}
StartLog "stop-old-pos"

# never touched, whatever they started
$system = @("services", "svchost", "wininit", "winlogon", "explorer", "smss", "csrss", "lsass", "system", "idle", "taskeng", "taskhostw", "claude", "code", "windowsterminal", "conhost")
$processes = @{}
Get-CimInstance Win32_Process | ForEach-Object { $processes[[int]$_.ProcessId] = $_ }
$services = @(Get-CimInstance Win32_Service | Where-Object { $_.ProcessId })
function BaseName($p) { return ([IO.Path]::GetFileNameWithoutExtension($p.Name)).ToLower() }

$roots = @{}
foreach ($port in $Ports) {
    foreach ($id in @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)) {
        $p = $processes[[int]$id]
        $top = $null
        Write-Host "Port ${port}:"
        while ($p) {
            Write-Host "   $($p.Name) ($($p.ProcessId)): $($p.CommandLine)"
            if ($system -contains (BaseName $p)) { break }
            $top = $p
            $parent = $processes[[int]$p.ParentProcessId]
            # a process number can be reused: a real parent is older than its child
            if (-not $parent -or $parent.CreationDate -gt $p.CreationDate) { break }
            $p = $parent
        }
        if ($top) { $roots[[int]$top.ProcessId] = $top }
    }
}
foreach ($root in $roots.Values) {
    $service = $services | Where-Object { $_.ProcessId -eq $root.ProcessId } | Select-Object -First 1
    if ($service) {
        Write-Host "Windows service '$($service.Name)' ($($service.DisplayName)), start: $($service.StartMode), $($service.PathName)"
        Stop-Service -Name $service.Name -Force -ErrorAction Continue
        Write-Host "   now: $((Get-Service $service.Name).Status)"
    } else {
        foreach ($t in @(Get-ScheduledTask | Where-Object { $_.State -eq "Running" })) {
            $words = @($t.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments)" }) -join " "
            $scripts = [regex]::Matches($words, '[^\\/:"\s]+\.(ps1|bat|cmd|vbs|mjs|js)') | ForEach-Object { $_.Value }
            if ($scripts | Where-Object { $root.CommandLine -and $root.CommandLine.Contains($_) }) {
                Write-Host "Scheduled task '$($t.TaskPath)$($t.TaskName)': $words"
                Stop-ScheduledTask -TaskPath $t.TaskPath -TaskName $t.TaskName
            }
        }
    }
    if (Get-Process -Id $root.ProcessId -ErrorAction SilentlyContinue) {
        & taskkill.exe /T /F /PID $root.ProcessId 2>&1 | ForEach-Object { Write-Host "   $_" }
    }
}
Start-Sleep -Seconds 12   # long enough for anything that restarts it to try
foreach ($port in $Ports) {
    if (Listening $port) { Write-Host "STILL RUNNING on port ${port}: $(PortOwner $port)" -ForegroundColor Red }
    else { Write-Host "Port $port is free." -ForegroundColor Green }
}
Get-Service | Where-Object { $_.Name -match 'pos|kirana' -or $_.DisplayName -match '\bpos\b|kirana' } | ForEach-Object { Write-Host "Service: $($_.Name), $($_.DisplayName), $($_.Status), $($_.StartType)" }
Get-ScheduledTask | Where-Object { "$($_.TaskName) $($_.Actions.Execute) $($_.Actions.Arguments)" -match 'kirana|\bpos\b|start\.ps1|start\.bat' } |
    ForEach-Object { Write-Host "Task: $($_.TaskPath)$($_.TaskName), $($_.State): $($_.Actions.Execute) $($_.Actions.Arguments)" }
try { Stop-Transcript | Out-Null } catch { }
exit 0
