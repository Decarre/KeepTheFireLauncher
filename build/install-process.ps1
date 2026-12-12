param(
    [Parameter(Mandatory=$true)][string]$InstallDirectory,
    [Parameter(Mandatory=$true)][string]$Manifest,
    [ValidateSet('Close','Verify')][string]$Mode = 'Close'
)
$ErrorActionPreference = 'Stop'
try {
    $root = [IO.Path]::GetFullPath($InstallDirectory).TrimEnd('\')
    $executable = Join-Path $root 'KeepTheFireLauncher.exe'
    $files = @()
    foreach ($line in [IO.File]::ReadAllLines($Manifest)) {
        $separator = $line.IndexOf('|')
        if ($separator -ne 64) { throw 'Invalid installer file manifest.' }
        $file = [IO.Path]::GetFullPath((Join-Path $root $line.Substring(65)))
        if (-not $file.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) {
            throw 'Installer file is outside the selected directory.'
        }
        $files += New-Object PSObject -Property @{ Path=$file; Hash=$line.Substring(0,64) }
    }
    function Get-TargetProcesses {
        foreach ($process in @(Get-WmiObject Win32_Process -Filter "Name='KeepTheFireLauncher.exe'" -EnableAllPrivileges)) {
            if ($process.ExecutablePath -and [string]::Equals($process.ExecutablePath, $executable,
                [StringComparison]::OrdinalIgnoreCase)) { $process }
        }
    }
    if ($Mode -eq 'Close') {
        $running = @(Get-TargetProcesses)
        foreach ($process in $running) {
            try { [Diagnostics.Process]::GetProcessById($process.ProcessId).CloseMainWindow() | Out-Null }
            catch { } # It may have exited while the process list was being read.
        }
        if ($running.Count -gt 0) { Start-Sleep -Seconds 2 }
        $deadline = [DateTime]::UtcNow.AddSeconds(10)
        while ($true) {
            $running = @(Get-TargetProcesses)
            if ($running.Count -eq 0) { break }
            foreach ($process in $running) {
                try { Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop }
                catch {
                    if (@(Get-TargetProcesses | Where-Object { $_.ProcessId -eq $process.ProcessId }).Count -gt 0) {
                        throw 'Cannot exit KeepTheFireLauncher. Exit it from the tray or run the installer with matching privileges.'
                    }
                }
            }
            if ([DateTime]::UtcNow -ge $deadline) { throw 'KeepTheFireLauncher did not exit within the time limit.' }
            Start-Sleep -Milliseconds 200
        }
        foreach ($file in $files) {
            if ([IO.File]::Exists($file.Path)) {
                $stream = [IO.File]::Open($file.Path, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite,
                    [IO.FileShare]::None)
                $stream.Dispose()
            }
        }
        Write-Output 'KeepTheFireLauncher has exited and the program files are ready for replacement.'
    } else {
        foreach ($file in $files) {
            $stream = [IO.File]::OpenRead($file.Path)
            $algorithm = [Security.Cryptography.SHA256]::Create()
            try { $actual = [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-','') }
            finally { $stream.Dispose(); $algorithm.Dispose() }
            if ($actual -ne $file.Hash) { throw ('Installed file verification failed: ' + $file.Path) }
        }
        Write-Output 'All installed program files have been verified.'
    }
    exit 0
} catch {
    Write-Output $_.Exception.Message
    exit 1
}
