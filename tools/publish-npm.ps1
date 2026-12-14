# Publish dsh-usage-switch to the public npm registry.
#
#   pwsh -File tools/publish-npm.ps1 -DryRun    # package + checks only, no upload
#   pwsh -File tools/publish-npm.ps1            # real publish (requires npm login)
#
# Authentication is yours to provide: run `npm login --auth-type=web` once, or
# write a granular/automation token with
#   npm config set //registry.npmjs.org/:_authToken "npm_xxx" --location=user
# The script never reads or prints the token itself.

param([switch]$DryRun)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$env:npm_config_registry = 'https://registry.npmjs.org'

$pkg = Get-Content package.json -Raw | ConvertFrom-Json
Write-Host "package : $($pkg.name)@$($pkg.version)"
Write-Host "registry: $env:npm_config_registry"

# 1. Package contents: what would actually be uploaded.
Write-Host "`n--- files ---"
$pack = & npm pack --dry-run --json 2>$null | ConvertFrom-Json
Write-Host "files=$($pack.entryCount) size=$($pack.size)"

# 2. Name must still be free (or already ours).
$view = & npm view $pkg.name version 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "name    : free"
} else {
    Write-Host "name    : already published at $($view.Trim())"
}

if ($DryRun) {
    Write-Host "`nDryRun: nothing uploaded."
    exit 0
}

# 3. Real publish needs an authenticated session.
& npm whoami --registry=https://registry.npmjs.org *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "`nNot logged in. Run one of the following, then retry:" -ForegroundColor Yellow
    Write-Host "  npm login --auth-type=web"
    Write-Host "  npm config set //registry.npmjs.org/:_authToken ""npm_xxx"" --location=user"
    exit 2
}

& npm publish --access public
if ($LASTEXITCODE -ne 0) { Write-Host "publish failed" -ForegroundColor Red; exit 1 }

# 4. Verify against the artifact, not the publish output.
$latestRaw = & npm view $pkg.name version --registry=https://registry.npmjs.org 2>$null
if (-not $latestRaw) { Write-Host "warning: registry has no latest yet (indexing lag)" -ForegroundColor Yellow; exit 0 }
$latest = ($latestRaw -join "").Trim()
Write-Host "published: $($pkg.name)@$latest"
if ($latest -ne $pkg.version) {
    Write-Host "warning: registry latest ($latest) differs from package.json ($($pkg.version))" -ForegroundColor Yellow
    exit 3
}
