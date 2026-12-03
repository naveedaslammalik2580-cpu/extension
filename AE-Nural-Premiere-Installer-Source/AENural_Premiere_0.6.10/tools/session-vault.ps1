param([ValidateSet('load','save','clear')][string]$Action)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$directory=Join-Path $env:LOCALAPPDATA 'AENural\PremiereCaptions'
$file=Join-Path $directory 'session.bin'
if($Action -eq 'clear'){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file};exit}
if($Action -eq 'load'){if(Test-Path -LiteralPath $file){$bytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Write([Text.Encoding]::UTF8.GetString($bytes))};exit}
$value=[Console]::In.ReadToEnd()
if($value.Length -lt 1 -or $value.Length -gt 16384){throw 'Invalid session'}
[IO.Directory]::CreateDirectory($directory) | Out-Null
$protected=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($value),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
$temp=$file+'.tmp'
[IO.File]::WriteAllBytes($temp,$protected)
Move-Item -LiteralPath $temp -Destination $file -Force
