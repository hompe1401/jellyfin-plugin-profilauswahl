<#
  Baut die Jellyfin-App für Samsung-TVs (jellyfin-tizen) MIT Profilauswahl und installiert sie optional.

  Voraussetzungen: Node.js 20+, Tizen Studio (CLI) mit Zertifikatsprofil, jellyfin-web und jellyfin-tizen geklont.

  Beispiele:
    .\tizen\build-tizen.ps1                                # nur bauen -> dist\Jellyfin.wgt
    .\tizen\build-tizen.ps1 -TvIp 192.168.178.50           # bauen und auf den TV installieren
    .\tizen\build-tizen.ps1 -RebuildWeb                    # jellyfin-web neu bauen (z. B. nach Versionswechsel)
#>
param(
    [string]$WebDir = (Join-Path $PSScriptRoot '..\..\Jellyfin\jellyfin-web'),
    [string]$TizenDir = (Join-Path $PSScriptRoot '..\..\Jellyfin\jellyfin-tizen'),
    [string]$CertProfile = 'Jellyfin',
    [string]$TvIp,
    [switch]$RebuildWeb
)

$ErrorActionPreference = 'Stop'

function Invoke-Step([string]$Title, [scriptblock]$Block) {
    Write-Host "== $Title" -ForegroundColor Cyan
    # Warnungen auf stderr (npm, tizen) sollen das Skript nicht abbrechen, nur der Exit-Code zählt
    $global:LASTEXITCODE = 0
    $old = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & $Block } finally { $ErrorActionPreference = $old }
    if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { throw "Fehlgeschlagen: $Title (Exit $LASTEXITCODE)" }
}

$WebDir = (Resolve-Path $WebDir).Path
$TizenDir = (Resolve-Path $TizenDir).Path
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$tizenCli = (Get-Command tizen -ErrorAction SilentlyContinue).Source
if (-not $tizenCli -and (Test-Path 'C:\tizen-studio\tools\ide\bin\tizen.bat')) { $tizenCli = 'C:\tizen-studio\tools\ide\bin\tizen.bat' }
if (-not $tizenCli) { throw 'Tizen-CLI nicht gefunden (Tizen Studio installieren).' }
$sdb = Join-Path (Split-Path (Split-Path (Split-Path $tizenCli))) 'sdb.exe'
if (-not (Test-Path $sdb)) { $sdb = 'C:\tizen-studio\tools\sdb.exe' }

# 1) jellyfin-web bauen
$dist = Join-Path $WebDir 'dist'
if ($RebuildWeb -or -not (Test-Path (Join-Path $dist 'index.html'))) {
    Push-Location $WebDir
    try {
        # jellyfin-web verlangt npm < 11 (engine-strict); die Prüfung betrifft nur die npm-Version selbst
        Invoke-Step 'jellyfin-web: Abhängigkeiten installieren' { npm ci --no-audit --engine-strict=false }
        $env:USE_SYSTEM_FONTS = '1'
        Invoke-Step 'jellyfin-web: bauen (dauert ein paar Minuten)' { npm run build:production }
    } finally { Pop-Location }
} else {
    Write-Host "== jellyfin-web/dist vorhanden, wird wiederverwendet (-RebuildWeb erzwingt Neubau)" -ForegroundColor DarkGray
}

# 2) jellyfin-tizen vorbereiten (erzeugt www/)
Push-Location $TizenDir
try {
    $env:JELLYFIN_WEB_DIR = $dist
    Invoke-Step 'jellyfin-tizen: Oberfläche vorbereiten' { npm ci --no-audit }

    # 3) Profilauswahl-Loader einbauen
    Write-Host '== Profilauswahl einbauen' -ForegroundColor Cyan
    $www = Join-Path $TizenDir 'www'
    Copy-Item (Join-Path $PSScriptRoot 'profilauswahl-loader.js') (Join-Path $www 'profilauswahl-loader.js') -Force
    $indexPath = Join-Path $www 'index.html'
    $index = [IO.File]::ReadAllText($indexPath)
    if ($index -notmatch 'profilauswahl-loader\.js') {
        $tag = '<script src="profilauswahl-loader.js" defer></script>'
        $pos = $index.LastIndexOf('</body>')
        if ($pos -lt 0) { throw 'www/index.html: </body> nicht gefunden' }
        $index = $index.Insert($pos, $tag)
        [IO.File]::WriteAllText($indexPath, $index, [Text.UTF8Encoding]::new($false))
    }

    # 4) WGT bauen und signieren
    Remove-Item -Recurse -Force '.buildResult' -ErrorAction SilentlyContinue
    Remove-Item -Force 'Jellyfin.wgt' -ErrorAction SilentlyContinue
    Invoke-Step 'Tizen: build-web' {
        & $tizenCli build-web -e '.*' -e 'gulpfile.babel.js' -e 'README.md' -e 'node_modules/*' -e 'package*.json' -e 'yarn.lock'
    }
    Invoke-Step "Tizen: package (Zertifikatsprofil '$CertProfile')" {
        & $tizenCli package -t wgt -s $CertProfile -o . -- .buildResult
    }
    $wgt = Join-Path $TizenDir 'Jellyfin.wgt'
    if (-not (Test-Path $wgt)) { throw 'Jellyfin.wgt wurde nicht erzeugt.' }

    $outDir = Join-Path $repo 'dist'
    New-Item -ItemType Directory -Force $outDir | Out-Null
    Copy-Item $wgt (Join-Path $outDir 'Jellyfin.wgt') -Force
    Write-Host "-> $(Join-Path $outDir 'Jellyfin.wgt')" -ForegroundColor Green

    # 5) Optional auf den Fernseher installieren
    if ($TvIp) {
        $serial = if ($TvIp -match ':') { $TvIp } else { "${TvIp}:26101" }
        Invoke-Step "TV verbinden ($serial)" { & $sdb connect $serial }
        Invoke-Step 'Auf TV installieren' { & $tizenCli install -n Jellyfin.wgt -s $serial -- . }
        Write-Host 'Fertig! Jellyfin auf dem Fernseher öffnen.' -ForegroundColor Green
    }
} finally { Pop-Location }
