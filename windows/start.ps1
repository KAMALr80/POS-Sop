# Kirana POS version 2: start the API, the backup scheduler and the web app (Windows, no Docker).
#
#   Double-click windows\start.bat
#
# Keep the window open while the shop is working. Closing it stops the POS. If the API already runs
# under Apache on the API port (README-v2.md), this script uses it instead of starting its own.
param(
    [int]$WebPort = 3000,
    [int]$ApiPort = 8000,
    [switch]$NoBrowser
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$logs = Join-Path $backend "storage\logs"
$Host.UI.RawUI.WindowTitle = "Kirana POS"

function Fail([string]$text) {
    Write-Host ""; Write-Host "ERROR: $text" -ForegroundColor Red
    exit 1
}
function Listening([int]$port) {
    return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}
function UpOk {
    # /up is Laravel's health page; version 1 of the POS has none
    try { return (Invoke-WebRequest -Uri "http://127.0.0.1:$ApiPort/up" -UseBasicParsing -TimeoutSec 15).StatusCode -eq 200 } catch { return $false }
}
function UpOkOurs {
    # this POS answers its own boot address even when MySQL is down (with a 500); other programs give 404
    try { Invoke-WebRequest -Uri "http://127.0.0.1:$ApiPort/api/boot" -UseBasicParsing -TimeoutSec 15 | Out-Null; return $true }
    catch { return ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 500) }
}
function ApiAnswers {
    # /api/boot also needs MySQL
    if (-not (UpOk)) { return $false }
    try { return $null -ne (Invoke-RestMethod -Uri "http://127.0.0.1:$ApiPort/api/boot" -TimeoutSec 20).PSObject.Properties["setup"] } catch { return $false }
}
function WaitFor([scriptblock]$test, [int]$seconds) {
    $until = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $until) {
        if (& $test) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}
function StartApi {
    Start-Process -FilePath "php" -WorkingDirectory $backend -NoNewWindow -PassThru `
        -ArgumentList @("artisan", "serve", "--host=127.0.0.1", "--port=$ApiPort", "--tries=1", "--no-reload", "--quiet")
}
function StartScheduler {
    Start-Process -FilePath "php" -WorkingDirectory $backend -NoNewWindow -PassThru `
        -ArgumentList @("artisan", "schedule:work") `
        -RedirectStandardOutput (Join-Path $logs "scheduler.log") -RedirectStandardError (Join-Path $logs "scheduler-errors.log")
}
function StartWeb {
    Start-Process -FilePath "node" -WorkingDirectory $frontend -NoNewWindow -PassThru -ArgumentList @("server.mjs")
}
function StopTree($p) {
    if ($p -and -not $p.HasExited) { & taskkill.exe /T /F /PID $p.Id *> $null }
}

if (-not (Test-Path (Join-Path $backend ".env")) -or -not (Test-Path (Join-Path $frontend ".next\BUILD_ID"))) {
    Fail "Version 2 is not installed yet. Run windows\install.bat first."
}
foreach ($cmd in @("php", "node")) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Fail "'$cmd' was not found on PATH." }
}
if (Listening $WebPort) { Fail "Port $WebPort is already in use. Is the POS already running in another window?" }

$env:PORT = "$WebPort"
$env:NODE_ENV = "production"
$env:NEXT_TELEMETRY_DISABLED = "1"
Remove-Item Env:HOST -ErrorAction SilentlyContinue   # listen on every network card, for the other counters

# another program (version 1, another Laravel project) has the API port: use the next free one
if (-not $PSBoundParameters.ContainsKey("ApiPort") -and (Listening $ApiPort) -and -not (ApiAnswers) -and -not (UpOkOurs)) {
    $free = 8010..8030 | Where-Object { -not (Listening $_) } | Select-Object -First 1
    if ($free) {
        Write-Host "Port $ApiPort is used by another program; the API uses port $free instead."
        $ApiPort = $free
    }
}
$env:API_URL = "http://127.0.0.1:$ApiPort"

$api = $null; $scheduler = $null; $web = $null
try {
    if (ApiAnswers) {
        Write-Host "Using the API that is already running on port $ApiPort (Apache)."
    } elseif (UpOk) {
        Fail "The API on port $ApiPort answers but cannot read the database. Is MySQL running? See backend\storage\logs."
    } elseif (Listening $ApiPort) {
        Fail "Port $ApiPort is used by another program (version 1 of the POS also uses 8000). Stop it, or start with: windows\start.bat -ApiPort 8010"
    } else {
        Write-Host "Starting the API on port $ApiPort ..."
        $api = StartApi
        # the first start after switching on can take a minute on a hard disk
        if (-not (WaitFor { ApiAnswers } 120)) { Fail "The API did not start. See backend\storage\logs for errors (is MySQL running?)." }
    }
    $scheduler = StartScheduler

    Write-Host "Starting the web app on port $WebPort ..."
    $web = StartWeb
    $ready = WaitFor { try { (Invoke-WebRequest -Uri "http://127.0.0.1:$WebPort/login" -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { $false } } 120
    if (-not $ready) { Fail "The web app did not start. Run windows\install.bat again to rebuild it." }

    $addresses = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" -and $_.InterfaceAlias -notlike "vEthernet*" } |
        ForEach-Object { "http://$($_.IPAddress):$WebPort" }
    Write-Host ""
    Write-Host "Kirana POS is running." -ForegroundColor Green
    Write-Host "  This computer:   http://localhost:$WebPort"
    foreach ($a in $addresses) { Write-Host "  Other counters:  $a" }
    Write-Host "Keep this window open. Close it to stop the POS."
    if (-not $NoBrowser) { Start-Process "http://localhost:$WebPort" }

    # restart a part that stops, so a crash does not take the counters down
    while ($true) {
        Start-Sleep -Seconds 5
        if ($api -and $api.HasExited) { Write-Host "$(Get-Date -Format T)  API stopped; starting it again." -ForegroundColor Yellow; $api = StartApi }
        if ($scheduler.HasExited) { Write-Host "$(Get-Date -Format T)  Scheduler stopped; starting it again." -ForegroundColor Yellow; $scheduler = StartScheduler }
        if ($web.HasExited) { Write-Host "$(Get-Date -Format T)  Web app stopped; starting it again." -ForegroundColor Yellow; $web = StartWeb }
    }
} finally {
    StopTree $web
    StopTree $scheduler
    StopTree $api
}
