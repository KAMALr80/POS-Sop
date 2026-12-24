# Shared by install.ps1, start.ps1 and run.ps1: find PHP, Composer, Node.js and XAMPP on this computer.
# Nothing outside this folder is changed: PHP extensions that are off in php.ini are switched on only
# for the POS, through windows\php-extra.

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$envFile = Join-Path $backend ".env"
$logDir = Join-Path $PSScriptRoot "logs"

function Step([string]$text) { Write-Host ""; Write-Host "== $text" -ForegroundColor Cyan }
function Fail([string]$text) {
    Write-Host ""; Write-Host "ERROR: $text" -ForegroundColor Red
    try { Stop-Transcript | Out-Null } catch { }
    exit 1
}
function StartLog([string]$name) {
    New-Item -ItemType Directory -Force $logDir | Out-Null
    try { Start-Transcript -Path (Join-Path $logDir "$name.log") -Force | Out-Null } catch { }
}
function Listening([int]$port) {
    return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}
# start.ps1 leaves its process number here, so an update can tell that the POS is still open
$pidFile = Join-Path $logDir "start.pid"
function PosIsOpen {
    if (-not (Test-Path $pidFile)) { return $false }
    $p = Get-Process -Id ([int](Get-Content $pidFile)) -ErrorAction SilentlyContinue
    return [bool]($p -and $p.ProcessName -like "powershell*")
}
function WaitFor([scriptblock]$test, [int]$seconds) {
    $until = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $until) {
        if (& $test) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}
# Runs a program, shows its output (also in the log) and stops here when it fails.
function Run([string]$exe, [string[]]$argList) {
    $ErrorActionPreference = "Continue"   # progress on stderr is not an error
    & $exe @argList 2>&1 | ForEach-Object { Write-Host "$_" }
    if ($LASTEXITCODE -ne 0) { Fail "'$(Split-Path -Leaf $exe) $($argList -join ' ')' failed (exit code $LASTEXITCODE)." }
}
function Ask([string]$exe, [string[]]$argList) {
    $ErrorActionPreference = "Continue"
    return ((& $exe @argList 2>$null) -join "`n")
}
function EnvValue([string]$key) {
    if (-not (Test-Path $envFile)) { return "" }
    $m = [regex]::Match([IO.File]::ReadAllText($envFile), "(?m)^" + [regex]::Escape($key) + "=([^\r\n]*)")
    if ($m.Success) { return $m.Groups[1].Value.Trim() } else { return "" }
}

# The XAMPP folder, or "" when it is not installed.
function XamppDir {
    foreach ($d in @($env:XAMPP_HOME) + @(Get-PSDrive -PSProvider FileSystem | ForEach-Object { Join-Path $_.Root "xampp" })) {
        if ($d -and (Test-Path (Join-Path $d "mysql\bin\mysqld.exe"))) { return $d }
    }
    return ""
}
function XamppMySqlPort([string]$xampp) {
    $ini = Join-Path $xampp "mysql\bin\my.ini"
    if (Test-Path $ini) {
        $m = [regex]::Match([IO.File]::ReadAllText($ini), "(?ms)^\[mysqld\].*?^\s*port\s*=\s*(\d+)")
        if ($m.Success) { return [int]$m.Groups[1].Value }
    }
    return 3306
}
# Starts XAMPP's MySQL when nothing listens on its port. True when the port answers.
function StartXamppMySql([string]$xampp, [int]$port) {
    if (Listening $port) { return $true }
    if (-not $xampp -or (XamppMySqlPort $xampp) -ne $port) { return $false }
    Write-Host "Starting XAMPP's MySQL ($xampp) ..."
    Start-Process -FilePath (Join-Path $xampp "mysql\bin\mysqld.exe") -WorkingDirectory $xampp -WindowStyle Hidden `
        -ArgumentList @("--defaults-file=`"$(Join-Path $xampp 'mysql\bin\my.ini')`"", "--standalone")
    return (WaitFor { Listening $port } 60)
}

# The first PHP 8.3 or newer: PATH, then XAMPP and the usual folders.
function FindPhp([string]$xampp) {
    $found = @(Get-Command php.exe -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })
    if ($xampp) { $found += Join-Path $xampp "php\php.exe" }
    foreach ($pattern in @("C:\php*\php.exe", "C:\tools\php*\php.exe", "C:\laragon\bin\php\*\php.exe", "$env:USERPROFILE\.config\herd\bin\*\php.exe",
            "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\PHP.PHP.*\php.exe", "C:\wamp64\bin\php\*\php.exe", "D:\php*\php.exe")) {
        $found += @(Get-ChildItem $pattern -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
    }
    $old = @()
    foreach ($p in ($found | Select-Object -Unique)) {
        if (-not (Test-Path $p)) { continue }
        $v = (Ask $p @("-n", "-r", "echo PHP_VERSION;")) -replace '[^0-9.].*$', ''
        if (-not $v) { continue }
        if ([version]$v -ge [version]"8.3") { return $p }
        $old += "$v in $p"
    }
    if ($old) { Fail "The POS needs PHP 8.3 or newer. Found only: $($old -join '; '). Install XAMPP with PHP 8.3 or newer (apachefriends.org), or unzip PHP 8.3+ from windows.php.net to C:\php." }
    Fail "PHP was not found. Install XAMPP with PHP 8.3 or newer from apachefriends.org."
}

# Puts PHP, Composer and Node.js on PATH for this window only, and switches on the extensions the POS needs.
function UseTools {
    $xampp = XamppDir
    $php = FindPhp $xampp
    $extra = @((Split-Path $php), "$env:ProgramData\ComposerSetup\bin", "$env:APPDATA\Composer\vendor\bin", "$env:ProgramFiles\nodejs")
    $env:Path = (($extra | Where-Object { $_ -and (Test-Path $_) }) -join ";") + ";" + $env:Path

    $dir = Join-Path $PSScriptRoot "php-extra"
    Remove-Item Env:PHP_INI_SCAN_DIR -ErrorAction SilentlyContinue
    Remove-Item (Join-Path $dir "pos.ini") -Force -ErrorAction SilentlyContinue
    $on = (Ask $php @("-m")) -split "\r?\n" | ForEach-Object { $_.Trim().ToLower() }
    $ext = Join-Path (Split-Path $php) "ext"
    $lines = @()
    foreach ($m in @("openssl", "mbstring", "fileinfo", "curl", "zip", "pdo_mysql", "pdo_sqlite")) {
        if ($on -contains $m) { continue }
        if (Test-Path (Join-Path $ext "php_$m.dll")) { $lines += "extension=$m" }
        elseif (@("curl", "zip", "pdo_sqlite") -notcontains $m) { Fail "This PHP ($php) has no '$m' extension. Install XAMPP with PHP 8.3 or newer." }
    }
    if ($lines) {
        New-Item -ItemType Directory -Force $dir | Out-Null
        [IO.File]::WriteAllLines((Join-Path $dir "pos.ini"), @("; written by windows\common.ps1", "extension_dir=`"$ext`"") + $lines)
        $env:PHP_INI_SCAN_DIR = $dir
    }
    return @{ Php = $php; Xampp = $xampp }
}

# Who listens on a port, for messages: "node.exe (12345), started by powershell.exe -File D:\pos\windows\start.ps1"
function PortOwner([int]$port) {
    try {
        $id = (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop | Select-Object -First 1).OwningProcess
        $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
        $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)"
        return "$($p.Name) ($id): $($p.CommandLine)" + $(if ($parent) { ", started by $($parent.CommandLine)" } else { "" })
    } catch { return "another program" }
}
