param([Parameter(Mandatory=$true)][string]$Installer,[Parameter(Mandatory=$true)][string]$Publisher)
$ErrorActionPreference='Stop'
$allowed=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'AENural\PremiereCaptions\updates'))+[IO.Path]::DirectorySeparatorChar
$resolved=[IO.Path]::GetFullPath($Installer)
if(-not $resolved.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetExtension($resolved) -ne '.exe'){throw 'Invalid installer location'}
$signature=Get-AuthenticodeSignature -LiteralPath $resolved
if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -ne $Publisher){throw 'Invalid publisher signature'}
$installed = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.aenural.captions.premiere'
if ((Test-Path -LiteralPath $installed) -and ((Get-Item -LiteralPath $installed -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
  throw 'The development panel uses a linked folder. Reload the panel to apply source changes.'
}
Start-Process -FilePath $resolved -ArgumentList '--background-update' -WindowStyle Hidden
