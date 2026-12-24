# Kirana POS: install or update on Windows with XAMPP.
#
#   Double-click windows\run.bat       (installs when needed, then starts)
#   or windows\install.bat             (only installs or updates)
#
# Needs XAMPP (its MySQL is the database), PHP 8.3+, Composer and Node.js LTS (see README-v2.md), and
# internet once, to download the packages. Safe to run again: it keeps backend\.env and the data.
param(
    [string]$DbHost = "127.0.0.1",
    [int]$DbPort = 0,              # 0 = the port of XAMPP's MySQL, normally 3306
    [string]$DbName = "sop_pos",
    [string]$DbUser = "sop_pos",
    [switch]$UseExisting,          # the database already has a POS in it, and this folder takes it over
    [switch]$Demo                  # fill a new database with a demo shop
)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
StartLog "install"

function NewPassword {
    $bytes = New-Object byte[] 18
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return ([Convert]::ToBase64String($bytes) -replace '[+/=]', 'x')
}
function SetEnvValue([string]$text, [string]$key, [string]$value) {
    $pattern = "(?m)^" + [regex]::Escape($key) + "=[^\r\n]*"
    $line = "$key=$value"
    if ($text -match $pattern) { return [regex]::Replace($text, $pattern, { param($m) $line }) }
    return $text.TrimEnd() + "`n$line`n"
}
# Creates the database and its user as root. 0 done, 1 no connection, 2 too old, 3 wrong password, 4 in use
function CreateDatabase([string]$rootPassword, [string]$dbPassword) {
    $sql = @'
<?php
$e = fn ($k) => (string) getenv($k);
try {
    $pdo = new PDO('mysql:host='.$e('POS_DB_HOST').';port='.$e('POS_DB_PORT'), 'root', $e('POS_ROOT_PW'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
} catch (PDOException $ex) {
    if (in_array($ex->getCode(), [1045, 1698], true)) {
        exit(3);
    }
    echo $ex->getMessage(), "\n";
    exit(1);
}
$version = $pdo->query('SELECT VERSION()')->fetchColumn();
$maria = stripos($version, 'mariadb') !== false;
preg_match('/^(?:5\.5\.5-)?(\d+(?:\.\d+)*)/', $version, $num);
if (version_compare($num[1] ?? '0', $maria ? '10.3' : '8.0', '<')) {
    echo "This is $version. The POS needs MariaDB 10.3 or newer (XAMPP 7.4 and later have it) or MySQL 8.\n";
    exit(2);
}
$name = str_replace('`', '', $e('POS_DB_NAME'));
$q = $pdo->prepare('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ?');
$q->execute([$name]);
if ($q->fetchColumn() > 0 && $e('POS_USE_EXISTING') !== '1') {
    exit(4);
}
$user = $pdo->quote($e('POS_DB_USER'));
$pass = $pdo->quote($e('POS_DB_PW'));
$pdo->exec("CREATE DATABASE IF NOT EXISTS `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
foreach (['localhost', '127.0.0.1'] as $h) {
    $pdo->exec("CREATE USER IF NOT EXISTS $user@'$h' IDENTIFIED BY $pass");
    $pdo->exec("ALTER USER $user@'$h' IDENTIFIED BY $pass");
    $pdo->exec("GRANT ALL PRIVILEGES ON `$name`.* TO $user@'$h'");
}
echo ($maria ? '' : 'MySQL ')."$version: database '$name' is ready.\n";
'@
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("pos-create-db-" + [guid]::NewGuid().ToString("N") + ".php")
    [IO.File]::WriteAllText($tmp, $sql)
    $set = @{ POS_DB_HOST = $DbHost; POS_DB_PORT = "$DbPort"; POS_DB_NAME = $DbName; POS_DB_USER = $DbUser; POS_DB_PW = $dbPassword
        POS_ROOT_PW = $rootPassword; POS_USE_EXISTING = $(if ($UseExisting) { "1" } else { "0" }) }
    foreach ($k in $set.Keys) { [Environment]::SetEnvironmentVariable($k, $set[$k], "Process") }
    try {
        & php $tmp | ForEach-Object { Write-Host $_ }
        return $LASTEXITCODE
    } finally {
        Remove-Item $tmp -Force -ErrorAction SilentlyContinue
        foreach ($k in $set.Keys) { [Environment]::SetEnvironmentVariable($k, $null, "Process") }
    }
}

if (PosIsOpen) { Fail "The POS is running. Close its window first, then run this again." }

Step "Checking XAMPP, PHP, Composer and Node.js"
$tools = UseTools
$phpVersion = Ask "php" @("-r", "echo PHP_VERSION;")
if (-not (Get-Command composer -ErrorAction SilentlyContinue)) { Fail "Composer was not found. Install it from https://getcomposer.org/download/ (Composer-Setup.exe), then run this again." }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js was not found. Install the LTS version from https://nodejs.org/, then run this again." }
$nodeVersion = Ask "node" @("-p", "process.versions.node")
if ([version]$nodeVersion -lt [version]"20.11") { Fail "Node.js $nodeVersion is too old. Install the current LTS from https://nodejs.org/" }
Write-Host "XAMPP:   $(if ($tools.Xampp) { $tools.Xampp } else { 'not found' })"
Write-Host "PHP:     $phpVersion ($($tools.Php))"
Write-Host "Node.js: $nodeVersion"

Step "Database (MySQL in XAMPP)"
$fresh = -not (Test-Path $envFile)
if (-not $fresh) {
    Write-Host "Keeping the existing backend\.env and its database '$(EnvValue 'DB_DATABASE')'."
    $port = [int](EnvValue "DB_PORT")
    if (@("127.0.0.1", "localhost") -contains (EnvValue "DB_HOST") -and -not (StartXamppMySql $tools.Xampp $port)) {
        Fail "MySQL does not answer on port $port. Start MySQL in the XAMPP Control Panel, then run this again."
    }
} else {
    if (-not $DbPort) { $DbPort = $(if ($tools.Xampp) { XamppMySqlPort $tools.Xampp } else { 3306 }) }
    if ($DbHost -eq "127.0.0.1" -and -not (StartXamppMySql $tools.Xampp $DbPort)) {
        Fail "MySQL does not answer on port $DbPort. Start MySQL in the XAMPP Control Panel, then run this again."
    }
    $dbPassword = NewPassword
    # XAMPP's root has no password unless the owner of this computer set one: then ask for it
    $code = CreateDatabase "" $dbPassword
    for ($i = 0; $code -eq 3 -and $i -lt 3; $i++) {
        $secure = Read-Host "MySQL root password" -AsSecureString
        $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try { $code = CreateDatabase ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)) $dbPassword }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    }
    switch ($code) {
        0 { }
        3 { Fail "The MySQL root password is wrong." }
        4 { Fail "The database '$DbName' already belongs to another installation. Use a new one: windows\install.bat -DbName sop_pos2 -DbUser sop_pos2" }
        default { Fail "The database was not created. Is MySQL running in the XAMPP Control Panel?" }
    }
    $text = [IO.File]::ReadAllText((Join-Path $backend ".env.example"))
    foreach ($kv in @(@("DB_HOST", $DbHost), @("DB_PORT", "$DbPort"), @("DB_DATABASE", $DbName), @("DB_USERNAME", $DbUser), @("DB_PASSWORD", $dbPassword))) {
        $text = SetEnvValue $text $kv[0] $kv[1]
    }
    [IO.File]::WriteAllText($envFile, $text)   # UTF-8 without BOM
    Write-Host "Wrote backend\.env"
}

Step "Installing the API's PHP packages (composer)"
Push-Location $backend
try {
    Run "composer" @("install", "--no-dev", "--optimize-autoloader", "--no-interaction", "--no-progress")
    if (-not (EnvValue "APP_KEY")) { Run "php" @("artisan", "key:generate", "--force") }
    Run "php" @("artisan", "config:clear")   # needs no database, unlike optimize:clear

    Step "Creating or upgrading the database tables"
    Run "php" @("artisan", "migrate", "--force")
    Run "php" @("artisan", "optimize:clear")
    if ($Demo -and $fresh) {
        Step "Filling the demo shop"
        Run "php" @("artisan", "pos:demo-data", "--no-ansi", "--quiet")
    }
} finally {
    Pop-Location
}

Step "Building the web app (npm)"
Push-Location $frontend
try {
    $env:NEXT_TELEMETRY_DISABLED = "1"
    Run "npm.cmd" @("ci", "--no-audit", "--no-fund")
    Run "npm.cmd" @("run", "build")
} finally {
    Pop-Location
}

Step "Installed"
Push-Location $backend
try { Run "php" @("artisan", "pos:setup-code", "--no-ansi") } finally { Pop-Location }
Write-Host ""
Write-Host "Start the POS with windows\start.bat. Other counters need TCP port 3000 open in Windows Firewall"
Write-Host "for private networks (README-v2.md shows the command)."
try { Stop-Transcript | Out-Null } catch { }
exit 0
