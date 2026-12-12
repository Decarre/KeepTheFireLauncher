$ErrorActionPreference = 'Stop'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$version = (Get-Content (Join-Path $workspace 'package.json') -Raw | ConvertFrom-Json).version
$installer = Join-Path $workspace "dist\KeepTheFireLauncher-Setup-$version.exe"
$selectedDir = [IO.Path]::GetFullPath((Join-Path $workspace ".cache\install-verification\$version\SelectedLocation"))
$targetDir = Join-Path $selectedDir 'KeepTheFireLauncher'
if (-not $targetDir.StartsWith((Join-Path $workspace '.cache\'), [StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected verification path' }
if ((Test-Path 'HKCU:\Software\KeepTheFireLauncher') -or (Test-Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher')) { throw 'An existing installed application must not be overwritten by verification.' }
if (Test-Path -LiteralPath $targetDir) { throw 'Installer verification requires a fresh target directory.' }
$links = @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'KeepTheFireLauncher.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'KeepTheFireLauncher.lnk'))
$backups = @{}
foreach ($link in $links) { if (Test-Path -LiteralPath $link) { $backups[$link] = [IO.File]::ReadAllBytes($link) } }
$temporary = Join-Path $workspace '.cache\installer-temp'
New-Item -ItemType Directory -Path $temporary -Force | Out-Null
$env:TEMP = $temporary
$env:TMP = $temporary
$cachedInstaller = Join-Path $env:LOCALAPPDATA 'easylauncher-updater\installer.exe'
$hadCache = Test-Path -LiteralPath $cachedInstaller
function Install-VerificationCopy {
    $process = Start-Process -FilePath $installer -ArgumentList @('/S', "/D=$selectedDir") -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw "Installer failed: $($process.ExitCode)" }
    if (-not (Test-Path -LiteralPath (Join-Path $targetDir 'KeepTheFireLauncher.exe'))) { throw 'Installer did not append KeepTheFireLauncher to the selected parent' }
}
function Uninstall-VerificationCopy {
    $uninstaller = Join-Path $targetDir 'Uninstall KeepTheFireLauncher.exe'
    if (Test-Path -LiteralPath $uninstaller) {
        $process = Start-Process -FilePath $uninstaller -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
        for ($attempt = 0; $attempt -lt 80; $attempt++) {
            if (-not (Test-Path -LiteralPath (Join-Path $targetDir 'KeepTheFireLauncher.exe'))) { break }
            Start-Sleep -Milliseconds 100
        }
    }
}
try {
    Install-VerificationCopy
    if ((Get-ItemProperty 'HKCU:\Software\KeepTheFireLauncher').InstallLocation -ne $targetDir) { throw 'Incorrect install registry path' }
    if ((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher').DisplayVersion -ne $version) { throw 'Incorrect installed version' }
    if (Test-Path -LiteralPath (Join-Path $targetDir 'data\accounts.enc')) { throw 'Installer contained account data' }
    $sentinel = Join-Path $targetDir 'data\preserve-test.txt'
    Set-Content -LiteralPath $sentinel -Value 'KeepTheFireLauncher verification data' -Encoding utf8
    & node (Join-Path $PSScriptRoot 'verify-package.js') (Join-Path $targetDir 'KeepTheFireLauncher.exe') --quality
    if ($LASTEXITCODE -ne 0) { throw 'Installed application verification failed' }
    $settingsFile = Join-Path $targetDir 'data\settings.json'
    $settingsHash = (Get-FileHash -LiteralPath $settingsFile).Hash
    Install-VerificationCopy
    if (-not (Test-Path -LiteralPath $sentinel)) { throw 'Reinstall deleted data' }
    if ((Get-FileHash -LiteralPath $settingsFile).Hash -ne $settingsHash) { throw 'Reinstall changed settings' }
    Uninstall-VerificationCopy
    if (Test-Path -LiteralPath (Join-Path $targetDir 'KeepTheFireLauncher.exe')) { throw 'Uninstall left the application installed' }
    if (-not (Test-Path -LiteralPath $sentinel)) { throw 'Silent uninstall deleted data' }
    if ((Test-Path 'HKCU:\Software\KeepTheFireLauncher') -or (Test-Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher')) { throw 'Uninstall left registry entries' }
    foreach ($link in $links) { if (Test-Path -LiteralPath $link) { throw 'Uninstall left a test shortcut' } }
    if (-not $hadCache -and (Test-Path -LiteralPath $cachedInstaller)) { throw 'Installer created a user-profile update cache' }
    $report = @{passed=$true;version=$version;selectedDirectory=$selectedDir;installDirectory=$targetDir;finalFolderName='KeepTheFireLauncher';reinstallPreservedData=$true;uninstallPreservedData=$true;updaterCacheCreated=$false}
    $report | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $workspace '.cache\verification\installer.json') -Encoding utf8
    Write-Output 'Install, path normalization, packaged Flash, reinstall and uninstall checks passed.'
} finally {
    Uninstall-VerificationCopy
    foreach ($link in $links) { if ($backups.ContainsKey($link)) { [IO.File]::WriteAllBytes($link, $backups[$link]) } }
}
