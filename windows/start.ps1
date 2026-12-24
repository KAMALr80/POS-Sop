# Kirana POS: start MySQL (XAMPP), the API, the backup scheduler and the web app.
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
. (Join-Path $PSScriptRoot "common.ps1")
StartLog "start"
if (PosIsOpen) { Fail "The POS from this folder is already running in another window." }
[IO.File]::WriteAllText($pidFile, "$PID")
$logs = Join-Path $backend "storage\logs"
$Host.UI.RawUI.WindowTitle = "Kirana POS"

function ApiAnswers {
    # our own API, not another installation or another Laravel project; it also needs MySQL to answer
    try { return (Invoke-RestMethod -Uri "http://127.0.0.1:$ApiPort/api/boot" -TimeoutSec 20).instance -eq $instance } catch { return $false }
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
    Fail "The POS is not installed yet. Double-click windows\run.bat."
}
$tools = UseTools
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js was not found. Install the LTS version from https://nodejs.org/" }

$dbPort = [int](EnvValue "DB_PORT")
if (@("127.0.0.1", "localhost") -contains (EnvValue "DB_HOST") -and -not (StartXamppMySql $tools.Xampp $dbPort)) {
    Fail "MySQL does not answer on port $dbPort. Start MySQL in the XAMPP Control Panel, then start the POS again."
}
if (Listening $WebPort) {
    Write-Host "Port $WebPort is used by $(PortOwner $WebPort)"
    $free = 3100..3120 | Where-Object { -not (Listening $_) } | Select-Object -First 1
    if ($PSBoundParameters.ContainsKey("WebPort") -or -not $free) { Fail "Port $WebPort is already in use. Is the POS already running in another window?" }
    Write-Host "The POS uses port $free instead."
    $WebPort = $free
}
$env:PORT = "$WebPort"
$env:NODE_ENV = "production"
$env:NEXT_TELEMETRY_DISABLED = "1"
Remove-Item Env:HOST -ErrorAction SilentlyContinue   # listen on every network card, for the other counters

$sha = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes((EnvValue "APP_KEY")))
$instance = (-join ($sha | ForEach-Object { $_.ToString("x2") })).Substring(0, 12)

# another program (version 1, another Laravel project) has the API port: use the next free one
$running = (Listening $ApiPort) -and (ApiAnswers)
if ((Listening $ApiPort) -and -not $running) {
    $free = 8010..8030 | Where-Object { -not (Listening $_) } | Select-Object -First 1
    if ($PSBoundParameters.ContainsKey("ApiPort") -or -not $free) { Fail "Port $ApiPort is used by $(PortOwner $ApiPort)" }
    Write-Host "Port $ApiPort is used by another program; the API uses port $free instead."
    $ApiPort = $free
}
$env:API_URL = "http://127.0.0.1:$ApiPort"

$api = $null; $scheduler = $null; $web = $null
try {
    if ($running) {
        Write-Host "Using the API that is already running on port $ApiPort (Apache)."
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
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    StopTree $web
    StopTree $scheduler
    StopTree $api
}
