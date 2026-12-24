# Kirana POS: one double-click. Installs when this folder is not installed yet, then starts the POS.
param([switch]$Demo, [switch]$NoBrowser)
$here = $PSScriptRoot
$ready = (Test-Path "$here\..\backend\.env") -and (Test-Path "$here\..\backend\vendor\autoload.php") -and (Test-Path "$here\..\frontend\.next\BUILD_ID")
if (-not $ready) {
    Write-Host "First start: installing. This takes 5 to 10 minutes and needs internet." -ForegroundColor Cyan
    & "$here\install.ps1" -Demo:$Demo
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
& "$here\start.ps1" -NoBrowser:$NoBrowser
exit $LASTEXITCODE
