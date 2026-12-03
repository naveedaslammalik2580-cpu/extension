param([string]$Payload,[string]$StatusFile)
$ErrorActionPreference='Stop'
$script:step=1
$logDir=Join-Path $env:LOCALAPPDATA 'AENural\Logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
Start-Transcript -Path (Join-Path $logDir 'latest-setup.log') -Force | Out-Null
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
function Report([string]$message,[int]$percent=-1){
  Add-Content -LiteralPath (Join-Path $logDir 'progress.log') -Value ((Get-Date -Format s)+' '+$message)
  $state=@{message=$message;step=$script:step;percent=$percent}|ConvertTo-Json -Compress
  [IO.File]::WriteAllText($StatusFile,$state)
}
function DownloadOnce([string]$url,[string]$destination){
  $response=$null;$inputStream=$null;$outputStream=$null
  try{
    Report 'Connecting to Python download server...'
    $request=[Net.HttpWebRequest]::Create($url);$request.Timeout=60000
    $response=$request.GetResponse();$total=$response.ContentLength
    $inputStream=$response.GetResponseStream();$inputStream.ReadTimeout=60000
    $outputStream=[IO.File]::Create($destination);$buffer=New-Object byte[] 65536;$received=0L
    $watch=[Diagnostics.Stopwatch]::StartNew()
    while(($count=$inputStream.Read($buffer,0,$buffer.Length)) -gt 0){
      $outputStream.Write($buffer,0,$count);$received+=$count
      if($watch.ElapsedMilliseconds -ge 400){
        if($total -gt 0){$pct=[int](100*$received/$total);Report ('Downloading Python runtime: {0:N1} / {1:N1} MB ({2}%)' -f ($received/1MB),($total/1MB),$pct) $pct}
        else{Report ('Downloading Python runtime: {0:N1} MB received' -f ($received/1MB))}
        $watch.Restart()
      }
    }
    if($total -gt 0 -and $received -ne $total){throw 'Download was incomplete. Please retry.'}
    Report 'Download complete.' 100
  }finally{if($outputStream){$outputStream.Dispose()};if($inputStream){$inputStream.Dispose()};if($response){$response.Close()}}
}
function Download([string]$url,[string]$destination){
  for($attempt=1;$attempt -le 3;$attempt++){
    try { DownloadOnce $url $destination; return }
    catch {
      Report ('Download attempt {0} failed: {1}' -f $attempt,$_.Exception.Message)
      if($attempt -eq 3){throw}
      Start-Sleep -Seconds (2*$attempt)
    }
  }
}

function Request-LocalCaptionService([string]$path,[string]$body){
  $request=[Net.HttpWebRequest]::Create(('http://127.0.0.1:17843'+$path))
  $request.Proxy=$null
  $request.KeepAlive=$false
  $request.Timeout=if($path -eq '/health'){5000}else{3600000}
  $request.ReadWriteTimeout=$request.Timeout
  if($body){
    $request.Method='POST'
    $request.ContentType='application/json'
    $data=[Text.Encoding]::UTF8.GetBytes($body)
    $request.ContentLength=$data.Length
    $output=$request.GetRequestStream()
    try{$output.Write($data,0,$data.Length)}finally{$output.Dispose()}
  }
  $response=$null
  try {
    $response=$request.GetResponse()
    $reader=New-Object IO.StreamReader($response.GetResponseStream())
    try{return ($reader.ReadToEnd() | ConvertFrom-Json)}finally{$reader.Dispose()}
  } catch [Net.WebException] {
    if($_.Exception.Response) {
      $errorResponse=$_.Exception.Response
      try {
        $reader=New-Object IO.StreamReader($errorResponse.GetResponseStream())
        try{$errorText=$reader.ReadToEnd()}finally{$reader.Dispose()}
        $detail=$null
        try{$detail=($errorText | ConvertFrom-Json).error}catch{}
        if($detail){throw ('Caption service: '+$detail)}
      } finally {$errorResponse.Dispose()}
    }
    throw
  } finally {if($response){$response.Dispose()}}
}

function Stop-InstalledCaptionService([string]$path){
  $worker=Join-Path $path 'runtime\server.py'
  Get-CimInstance Win32_Process |
    Where-Object {$_.Name -match '^python(w)?\.exe$' -and $_.CommandLine -and $_.CommandLine.Contains($worker)} |
    ForEach-Object {
      Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
      Wait-Process -Id $_.ProcessId -Timeout 10 -ErrorAction SilentlyContinue
    }
}

function Restore-PreviousInstallation([string]$record,[string]$expectedTarget){
  if(-not $record -or -not (Test-Path -LiteralPath $record -PathType Leaf)){return $false}
  $state=Get-Content -LiteralPath $record -Raw | ConvertFrom-Json
  if(-not $state.backup -or -not (Test-Path -LiteralPath $state.backup -PathType Container)){return $false}
  $targetPath=[IO.Path]::GetFullPath($state.target)
  $backupPath=[IO.Path]::GetFullPath($state.backup)
  $backupRoot=Join-Path (Split-Path -Parent (Split-Path -Parent $expectedTarget)) 'AE-Nural-Backups'
  if($targetPath -ne [IO.Path]::GetFullPath($expectedTarget) -or (Split-Path -Parent $backupPath) -ne $backupRoot){
    throw 'Unexpected rollback path.'
  }
  if((Get-Item -LiteralPath $backupPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){
    throw 'Rollback backup is not a regular folder.'
  }
  if(Test-Path -LiteralPath $targetPath){
    if((Get-Item -LiteralPath $targetPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){
      throw 'Rollback target is not a regular folder.'
    }
    Stop-InstalledCaptionService $targetPath
    $failed=Join-Path $backupRoot ('failed-'+[guid]::NewGuid().ToString('N'))
    Move-Item -LiteralPath $targetPath -Destination $failed
  }
  Move-Item -LiteralPath $backupPath -Destination $targetPath
  return $true
}

try {
  Report 'Checking Premiere Pro…'
  if(Get-Process -Name 'Adobe Premiere Pro' -ErrorAction SilentlyContinue){throw 'Close Premiere Pro, then click Install again.'}
  $stage=Join-Path ([IO.Path]::GetTempPath()) ('AENural-Setup-'+[guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $stage | Out-Null
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($Payload, $stage)
  $source=Join-Path $stage 'AENural_Premiere_0.6.10'
  $target=Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.aenural.captions.premiere'
  $transactionFile=Join-Path $stage 'install-transaction.json'
  $script:step=2
  if(Test-Path -LiteralPath $target){
    if((Get-Item -LiteralPath $target -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){
      throw 'This Premiere panel is linked to its development source. Reload the panel to use source changes.'
    }
    Report 'Existing AE Nural installation detected.'
  } else { Report 'Installing AE Nural for this Windows user.' }
  Stop-InstalledCaptionService $target
  & (Join-Path $source 'tools\install-windows.ps1') -TransactionFile $transactionFile
  if(-not(Test-Path (Join-Path $target 'index.html'))){throw 'Extension installation did not finish.'}
  $script:step=3
  Report 'Preparing private Python runtime...'
  $pythonDir=Join-Path $target 'runtime\.venv\Scripts'
  $python=Join-Path $pythonDir 'python.exe'
  if(-not(Test-Path -LiteralPath $python -PathType Leaf) -or -not(Test-Path (Join-Path $pythonDir 'aenural-portable.txt'))){
    $download=Join-Path $stage 'python-embed.zip'
    Download 'https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip' $download
    $portableStage=Join-Path $stage 'portable'
    [IO.Compression.ZipFile]::ExtractToDirectory($download,$portableStage)
    $sig=Get-AuthenticodeSignature -LiteralPath (Join-Path $portableStage 'python.exe')
    if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Python Software Foundation'){throw 'Portable Python signature validation failed.'}
    New-Item -ItemType Directory -Force -Path $pythonDir | Out-Null
    Copy-Item -Path (Join-Path $portableStage '*') -Destination $pythonDir -Recurse -Force
    [IO.File]::WriteAllText((Join-Path $pythonDir 'python311._pth'),"python311.zip`r`n.`r`n..\..`r`nLib\site-packages`r`nimport site`r`n")
    Download 'https://bootstrap.pypa.io/get-pip.py' (Join-Path $stage 'get-pip.py')
    Report 'Preparing the Python package manager...'
    $pipJob=Start-Process -FilePath $python -ArgumentList ('"'+(Join-Path $stage 'get-pip.py')+'" --no-warn-script-location') -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput (Join-Path $logDir 'pip-output.log') -RedirectStandardError (Join-Path $logDir 'pip-error.log')
    if($pipJob.ExitCode -ne 0){throw ('Package manager failed. See '+$logDir)}
    [IO.File]::WriteAllText((Join-Path $pythonDir 'aenural-portable.txt'),'AE Nural private Python 3.11.9')
  }
  Report ('Using Python runtime: '+$python) 100
  $script:step=4
  Report 'Preparing caption components…'
  $bootstrap=Join-Path $target 'runtime\bootstrap.py'
  $job=Start-Process -FilePath $python -ArgumentList ('"'+$bootstrap+'"') -WindowStyle Hidden -PassThru
  while(-not $job.HasExited){Start-Sleep -Milliseconds 700;$job.Refresh();$statusPath=Join-Path $target 'runtime\setup-status.json';if(Test-Path $statusPath){try{$state=Get-Content -LiteralPath $statusPath -Raw | ConvertFrom-Json;if($state.detail){Report $state.detail}}catch{}}}
  $job.WaitForExit()
  if($job.ExitCode -ne 0){
    $runtimePath=Join-Path $target 'runtime'
    foreach($name in @('setup.log','engine.log','setup-status.json')){
      $file=Join-Path $runtimePath $name
      if(Test-Path -LiteralPath $file){Copy-Item -LiteralPath $file -Destination $logDir -Force}
    }
    throw 'Caption components could not be prepared. Check the setup log and retry.'
  }
  $script:step=5
  Report 'Downloading and preparing speech recognition…'
  $health=Request-LocalCaptionService '/health'
  if($health.version -ne '0.6.10'){throw 'Old audio service is running. Close Premiere and retry setup.'}
  $model=if($health.models.tiny){'tiny'}elseif($health.models.small){'small'}else{'tiny'}
  $body=@{model=$model}|ConvertTo-Json
  for($attempt=1;$attempt -le 2;$attempt++){
    try{$result=Request-LocalCaptionService '/models/download' $body;break}
    catch {
      Report ('Caption preparation attempt {0} failed: {1}' -f $attempt,$_.Exception.Message)
      if($attempt -eq 2){throw}
      Start-Sleep -Seconds 3
    }
  }
  if(-not $result.ok){throw 'Speech recognition preparation failed.'}
  $script:step=6
  Report 'Installed. Open Premiere → Window → Extensions → AE Nural.' 100
  exit 0
}catch{
  $failure=$_
  $failure | Out-String | Add-Content (Join-Path $logDir 'error.log')
  try {
    if(Restore-PreviousInstallation $transactionFile $target){
      Report 'Setup could not finish. Your previous AE Nural installation was restored.'
      exit 11
    }
  } catch {
    $_ | Out-String | Add-Content (Join-Path $logDir 'error.log')
  }
  Report ('Setup could not finish: '+$failure.Exception.Message+' | Logs: '+$logDir)
  exit 1
}



