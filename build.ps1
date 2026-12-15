<#
  Baut das Plugin und legt installationsfertige ZIPs in .\dist ab.

  Beispiele:
    .\build.ps1                       # Jellyfin 10.11 (Standard)
    .\build.ps1 -Jellyfin 12.4.0      # Jellyfin 12.x (braucht .NET 10 SDK)
    .\build.ps1 -Jellyfin 10.11.11,12.4.0
#>
param(
    [string[]]$Jellyfin = @('10.11.11'),
    [string]$Version = '1.3.0.0'
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$project = Join-Path $root 'Jellyfin.Plugin.Profilauswahl\Jellyfin.Plugin.Profilauswahl.csproj'
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null

foreach ($jf in $Jellyfin) {
    $parts = $jf.Split('.')
    $abi = "$($parts[0]).$($parts[1]).0.0"
    $out = Join-Path $root "artifacts\$jf"

    Write-Host "== Baue für Jellyfin $jf (targetAbi $abi)" -ForegroundColor Cyan
    dotnet build $project -c Release "-p:JellyfinVersion=$jf" "-p:AssemblyVersion=$Version" "-p:FileVersion=$Version" -o $out
    if ($LASTEXITCODE -ne 0) { throw "Build für $jf fehlgeschlagen" }

    $folderName = "Profilauswahl_$Version"
    $stage = Join-Path $root "artifacts\stage-$jf\$folderName"
    Remove-Item -Recurse -Force (Split-Path $stage) -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force $stage | Out-Null
    Copy-Item (Join-Path $out 'Jellyfin.Plugin.Profilauswahl.dll') $stage

    $meta = [ordered]@{
        category    = 'General'
        changelog   = 'Siehe CHANGELOG.md'
        description = 'Netflix-ähnliche Profilauswahl: ein Haushalts-Konto anmelden, danach ohne Passwort zwischen Profilen wechseln.'
        guid        = '6f2b8c1e-4d3a-4b7e-9a51-2c8e7f0d9b13'
        name        = 'Profilauswahl'
        overview    = 'Ein Login, mehrere Profile'
        owner       = 'hompe1401'
        targetAbi   = $abi
        timestamp   = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        version     = $Version
        status      = 'Active'
        autoUpdate  = $false
        assemblies  = @('Jellyfin.Plugin.Profilauswahl.dll')
    }
    [IO.File]::WriteAllText((Join-Path $stage 'meta.json'), ($meta | ConvertTo-Json), [Text.UTF8Encoding]::new($false))

    $zip = Join-Path $dist "Profilauswahl_${Version}_jellyfin-$($parts[0]).$($parts[1]).zip"
    Remove-Item $zip -ErrorAction SilentlyContinue
    # Dateien direkt ins ZIP-Wurzelverzeichnis (so erwartet es Jellyfin beim Installieren aus einem Repository)
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
    Write-Host "-> $zip" -ForegroundColor Green
}
