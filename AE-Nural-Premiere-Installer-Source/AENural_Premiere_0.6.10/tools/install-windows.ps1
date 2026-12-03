param(
  [string]$ExtensionId = "com.aenural.captions.premiere",
  [string]$TransactionFile
)

$ErrorActionPreference = "Stop"

$sourceRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$extensionsRoot = Join-Path $env:APPDATA "Adobe\CEP\extensions"
$targetRoot = Join-Path $extensionsRoot $ExtensionId
$runtimeItems = @("assets", "css", "CSXS", "js", "jsx", "mogrts", "presets", "runtime", "tools", "hub.config.json", "index.html")

if ($ExtensionId -notmatch "^[A-Za-z0-9._-]+$") {
  throw "Invalid extension identifier."
}

$premiere = Get-Process -ErrorAction SilentlyContinue |
  Where-Object { $_.ProcessName -eq "Adobe Premiere Pro" }
if ($premiere) {
  throw "Premiere Pro is running. Close it, then run INSTALL_ME.bat again."
}

New-Item -ItemType Directory -Force -Path $extensionsRoot | Out-Null
$resolvedExtensionsRoot = (Resolve-Path $extensionsRoot).Path.TrimEnd("\")
$resolvedTargetParent = [System.IO.Path]::GetDirectoryName(
  [System.IO.Path]::GetFullPath($targetRoot)
).TrimEnd("\")
if ($resolvedTargetParent -ne $resolvedExtensionsRoot) {
  throw "Installer safety check failed for the CEP extension path."
}

foreach ($item in $runtimeItems) { if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot $item))) { throw "Missing package file: $item" } }
if (Test-Path -LiteralPath $targetRoot) {
  if ((Get-Item -LiteralPath $targetRoot -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw "This Premiere panel is linked to its development source. Reload the panel to use changes."
  }
  $installedManifest = Join-Path $targetRoot 'CSXS\manifest.xml'
  if (Test-Path -LiteralPath $installedManifest -PathType Leaf) {
    $installedText = Get-Content -LiteralPath $installedManifest -Raw
    $installedVersion = [regex]::Match($installedText, 'ExtensionBundleVersion="([0-9]+\.[0-9]+\.[0-9]+)"')
    $packageConfig = Get-Content -LiteralPath (Join-Path $sourceRoot 'hub.config.json') -Raw | ConvertFrom-Json
    if ($installedVersion.Success -and [version]$installedVersion.Groups[1].Value -gt [version]$packageConfig.version) {
      throw 'A newer AE Nural version is already installed.'
    }
  }
  $backupParent = Join-Path (Split-Path -Parent $extensionsRoot) 'AE-Nural-Backups'
  New-Item -ItemType Directory -Force -Path $backupParent | Out-Null
  if ((Get-Item -LiteralPath $backupParent -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'The AE Nural backup directory must be a regular folder.'
  }
  $backupRoot = Join-Path $backupParent ($ExtensionId + '-' + [guid]::NewGuid().ToString('N'))
}
if ($TransactionFile) {
  @{ target = $targetRoot; backup = $backupRoot } | ConvertTo-Json -Compress |
    Set-Content -LiteralPath $TransactionFile -Encoding UTF8
}
if ($backupRoot) { Move-Item -LiteralPath $targetRoot -Destination $backupRoot }
New-Item -ItemType Directory -Force -Path $targetRoot | Out-Null

foreach ($item in $runtimeItems) {
  $source = Join-Path $sourceRoot $item
  if (-not (Test-Path -LiteralPath $source)) {
    throw "Installation package is incomplete. Missing: $item"
  }
  Copy-Item -LiteralPath $source -Destination $targetRoot -Recurse -Force
}

# Keep completed downloads and dependencies across this upgrade.
if ($backupRoot -and (Test-Path -LiteralPath $backupRoot)) {
  foreach ($cacheName in @('.venv','models')) {
    $cacheSource = Join-Path $backupRoot ('runtime\' + $cacheName)
    $cacheTarget = Join-Path $targetRoot ('runtime\' + $cacheName)
    if ((Test-Path -LiteralPath $cacheSource) -and -not (Test-Path -LiteralPath $cacheTarget)) {
      if ((Get-Item -LiteralPath $cacheSource -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
      if (-not ([IO.Path]::GetFullPath($cacheSource).StartsWith($backupRoot + '\',[StringComparison]::OrdinalIgnoreCase))) { throw 'Invalid cache source' }
      if (-not ([IO.Path]::GetFullPath($cacheTarget).StartsWith($resolvedExtensionsRoot + '\'))) { throw 'Invalid cache target' }
      Copy-Item -LiteralPath $cacheSource -Destination $cacheTarget -Recurse -Force
    }
  }
}
$csxsVersions = @("9", "10", "11", "12", "13", "14")
foreach ($version in $csxsVersions) {
  $key = "HKCU:\Software\Adobe\CSXS.$version"
  New-Item -Path $key -Force | Out-Null
  New-ItemProperty -Path $key -Name "PlayerDebugMode" -Value "1" -PropertyType String -Force | Out-Null
}

Write-Host "Installed to $targetRoot"
Write-Host "Caption components prepare automatically when you open the panel."
Write-Host "Restart Premiere Pro, then open Window > Extensions > AE Nural."
