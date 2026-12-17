# Kirana POS version 2: install or update on Windows without Docker.
#
#   Double-click windows\install.bat   (or: powershell -ExecutionPolicy Bypass -File windows\install.ps1)
#
# Needs PHP 8.3+, Composer, MySQL 8.4 (or the MariaDB 10.11+ in XAMPP) and Node.js LTS (see README-v2.md). Needs internet once, to
# download the packages. Safe to run again after updating the code: it keeps backend\.env and the data.
param(
    [string]$DbHost = "127.0.0.1",
    [int]$DbPort = 3306,
    [string]$DbName = "pos",
    [string]$DbUser = "pos"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$envFile = Join-Path $backend ".env"

function Step([string]$text) { Write-Host ""; Write-Host "== $text" -ForegroundColor Cyan }
function Fail([string]$text) { Write-Host ""; Write-Host "ERROR: $text" -ForegroundColor Red; exit 1 }
function Need([string]$cmd, [string]$hint) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Fail "'$cmd' was not found. $hint" }
}
function Run([string]$exe, [string[]]$argList) {
    & $exe @argList
    if ($LASTEXITCODE -ne 0) { Fail "'$exe $($argList -join ' ')' failed (exit code $LASTEXITCODE)." }
}
function NewPassword {
    $bytes = New-Object byte[] 18
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return ([Convert]::ToBase64String($bytes) -replace '[+/=]', 'x')
}
function SetEnvValue([string]$text, [string]$key, [string]$value) {
    $pattern = "(?m)^" + [regex]::Escape($key) + "=.*$"
    $line = "$key=$value"
    if ($text -match $pattern) { return [regex]::Replace($text, $pattern, { param($m) $line }) }
    return $text.TrimEnd() + "`n$line`n"
}

Step "Checking PHP, Composer and Node.js"
Need "php" "Install PHP 8.3 or newer and add its folder to PATH (see README-v2.md)."
$phpVersion = (& php -r "echo PHP_VERSION;")
if ([version]($phpVersion -replace '[^0-9.].*$', '') -lt [version]"8.3") {
    Fail "PHP $phpVersion is too old. Version 2 needs PHP 8.3 or newer."
}
$modules = (& php -m) -join "`n"
$phpIni = (& php -r "echo php_ini_loaded_file() ?: 'no php.ini loaded';")
foreach ($m in @("pdo_mysql", "mbstring", "openssl", "fileinfo")) {
    if ($modules -notmatch "(?im)^$m$") { Fail "The PHP extension '$m' is off. Enable 'extension=$m' in $phpIni" }
}
if ($modules -notmatch "(?im)^pdo_sqlite$") {
    Write-Host "Note: the PHP extension pdo_sqlite is off. Enable it in $phpIni only if you will import version 1 data." -ForegroundColor Yellow
}
Need "composer" "Install Composer from https://getcomposer.org/download/"
Need "node" "Install Node.js LTS from https://nodejs.org/"
$nodeVersion = (& node -p "process.versions.node")
if ([version]$nodeVersion -lt [version]"20.11") { Fail "Node.js $nodeVersion is too old. Install the current LTS from https://nodejs.org/" }
Write-Host "PHP $phpVersion, Node.js $nodeVersion"

Step "API settings (backend\.env)"
if (Test-Path $envFile) {
    Write-Host "Keeping the existing backend\.env"
} else {
    $text = [IO.File]::ReadAllText((Join-Path $backend ".env.example"))
    Write-Host "MySQL 8.4 or MariaDB 10.11+ (for example XAMPP's MySQL) must be running on $DbHost`:$DbPort."
    $answer = Read-Host "Create the MySQL database '$DbName' and user '$DbUser' now? Needs the MySQL root password (XAMPP: empty, just press Enter). [Y/n]"
    if ($answer -eq "" -or $answer -match '^[yY]') {
        $rootSecure = Read-Host "MySQL root password" -AsSecureString
        $rootPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($rootSecure))
        $dbPassword = NewPassword
        $sql = @'
<?php
$e = fn ($k) => getenv($k);
try {
    $pdo = new PDO('mysql:host='.$e('POS_DB_HOST').';port='.$e('POS_DB_PORT'), 'root', $e('POS_ROOT_PW'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
} catch (PDOException $ex) {
    fwrite(STDERR, 'Could not connect to MySQL as root: '.$ex->getMessage()."\n");
    exit(1);
}
$version = $pdo->query('SELECT VERSION()')->fetchColumn();
$maria = stripos($version, 'mariadb') !== false;
preg_match('/^\d+(\.\d+)*/', $version, $num);
if (version_compare($num[0] ?? '0', $maria ? '10.11' : '8.0', '<')) {
    fwrite(STDERR, "This is $version. Version 2 needs MySQL 8.0+ (8.4 LTS recommended) or MariaDB 10.11+ (as in XAMPP).\n");
    exit(2);
}
$db = str_replace('`', '', $e('POS_DB_NAME'));
$user = $pdo->quote($e('POS_DB_USER'));
$pass = $pdo->quote($e('POS_DB_PW'));
$pdo->exec("CREATE DATABASE IF NOT EXISTS `$db` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
foreach (['localhost', '127.0.0.1'] as $h) {
    $pdo->exec("CREATE USER IF NOT EXISTS $user@'$h' IDENTIFIED BY $pass");
    $pdo->exec("ALTER USER $user@'$h' IDENTIFIED BY $pass");
    $pdo->exec("GRANT ALL PRIVILEGES ON `$db`.* TO $user@'$h'");
}
echo "MySQL $version: database $db and its user are ready.\n";
'@
        $tmp = Join-Path ([IO.Path]::GetTempPath()) ("pos-create-db-" + [guid]::NewGuid().ToString("N") + ".php")
        [IO.File]::WriteAllText($tmp, $sql)
        $env:POS_DB_HOST = $DbHost; $env:POS_DB_PORT = "$DbPort"; $env:POS_DB_NAME = $DbName
        $env:POS_DB_USER = $DbUser; $env:POS_DB_PW = $dbPassword; $env:POS_ROOT_PW = $rootPassword
        try {
            & php $tmp
            $code = $LASTEXITCODE
        } finally {
            Remove-Item $tmp -Force -ErrorAction SilentlyContinue
            foreach ($k in @("POS_DB_HOST", "POS_DB_PORT", "POS_DB_NAME", "POS_DB_USER", "POS_DB_PW", "POS_ROOT_PW")) {
                Remove-Item "Env:$k" -ErrorAction SilentlyContinue
            }
        }
        if ($code -ne 0) { Fail "The database was not created. Check that MySQL or MariaDB is running and the root password is right." }
    } else {
        do {
            $dbPassword = Read-Host "Password of the existing MySQL user '$DbUser' (letters, digits, - and _ only)"
        } until ($dbPassword -match '^[A-Za-z0-9_-]+$')
    }
    $text = SetEnvValue $text "DB_HOST" $DbHost
    $text = SetEnvValue $text "DB_PORT" "$DbPort"
    $text = SetEnvValue $text "DB_DATABASE" $DbName
    $text = SetEnvValue $text "DB_USERNAME" $DbUser
    $text = SetEnvValue $text "DB_PASSWORD" $dbPassword
    [IO.File]::WriteAllText($envFile, $text)   # UTF-8 without BOM
    Write-Host "Wrote backend\.env"
}

Step "Installing the API's PHP packages (composer)"
Push-Location $backend
try {
    Run "composer" @("install", "--no-dev", "--optimize-autoloader", "--no-interaction", "--no-progress")
    if ([IO.File]::ReadAllText($envFile) -match '(?m)^APP_KEY=\s*$') { Run "php" @("artisan", "key:generate", "--force") }
    Run "php" @("artisan", "config:clear")   # needs no database, unlike optimize:clear

    Step "Creating or upgrading the database tables"
    Run "php" @("artisan", "migrate", "--force")
    Run "php" @("artisan", "optimize:clear")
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

Step "Done"
Push-Location $backend
try { & php artisan pos:setup-code } finally { Pop-Location }
Write-Host ""
Write-Host "Start the POS with windows\start.bat. Other counters need TCP port 3000 open in Windows Firewall"
Write-Host "for private networks (README-v2.md shows the command)."
