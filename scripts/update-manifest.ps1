<#
  Trägt neu gebaute ZIPs in manifest.json ein (Jellyfin-Plugin-Repository).
  Wird vom GitHub-Workflow beim Release aufgerufen, kann aber auch lokal laufen.

  Beispiel:
    .\scripts\update-manifest.ps1 -Version 1.1.0.0 -Tag v1.1.0 -DistDir .\dist
#>
param(
    [Parameter(Mandatory)] [string]$Version,
    [Parameter(Mandatory)] [string]$Tag,
    [Parameter(Mandatory)] [string]$DistDir,
    [string]$Repo = 'hompe1401/jellyfin-plugin-profilauswahl',
    [string]$Changelog = 'Siehe CHANGELOG.md'
)

$ErrorActionPreference = 'Stop'
$manifestPath = Join-Path (Split-Path $PSScriptRoot) 'manifest.json'

$guid = '6f2b8c1e-4d3a-4b7e-9a51-2c8e7f0d9b13'
$plugins = @()
if (Test-Path $manifestPath) {
    $plugins = @(Get-Content $manifestPath -Raw -Encoding utf8 | ConvertFrom-Json)
}
$plugin = $plugins | Where-Object { $_.guid -eq $guid } | Select-Object -First 1
if (-not $plugin) {
    $plugin = [pscustomobject]@{
        guid        = $guid
        name        = 'Profilauswahl'
        description = 'Netflix-ähnliche Profilauswahl: ein Haushalts-Konto anmelden, danach ohne Passwort zwischen Profilen wechseln. Mit Unterstützung für die Samsung-TV-App (Tizen).'
        overview    = 'Ein Login, mehrere Profile – „Wer schaut gerade?“'
        owner       = 'hompe1401'
        category    = 'General'
        versions    = @()
    }
    $plugins += $plugin
}

$timestamp = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
$new = @()
foreach ($zip in Get-ChildItem $DistDir -Filter "Profilauswahl_${Version}_jellyfin-*.zip") {
    if ($zip.Name -notmatch 'jellyfin-(\d+)\.(\d+)\.zip$') { continue }
    $abi = "$($Matches[1]).$($Matches[2]).0.0"
    $new += [pscustomobject]@{
        version   = $Version
        changelog = $Changelog
        targetAbi = $abi
        sourceUrl = "https://github.com/$Repo/releases/download/$Tag/$($zip.Name)"
        checksum  = (Get-FileHash $zip.FullName -Algorithm MD5).Hash.ToLowerInvariant()
        timestamp = $timestamp
    }
}
if (-not $new) { throw "Keine ZIPs für Version $Version in $DistDir gefunden." }

# Neueste ABI zuerst: Jellyfin nimmt bei gleicher Versionsnummer den ersten passenden Eintrag
$new = @($new | Sort-Object { [version]$_.targetAbi } -Descending)
$old = @($plugin.versions | Where-Object { $_.version -ne $Version })
$plugin.versions = @($new + $old)

$json = ConvertTo-Json -InputObject @($plugins) -Depth 6
[IO.File]::WriteAllText($manifestPath, $json, [Text.UTF8Encoding]::new($false))
Write-Host "manifest.json aktualisiert: $($new.Count) Einträge für $Version"
