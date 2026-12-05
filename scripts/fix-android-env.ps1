# Fixes the Android environment variables for Expo (current user only, no admin needed).
# - Backs up your current user PATH to %USERPROFILE%\path-backup-<date>.txt
# - Removes the wrong D:\Android\Sdk entries, duplicates of the system PATH,
#   and folders that no longer exist (e.g. an entry cut off by setx)
# - Sets ANDROID_HOME to the real SDK and adds platform-tools (adb) to PATH
# - Sets JAVA_HOME to Android Studio's bundled JDK if JAVA_HOME is not set
#
# Run from PowerShell:  powershell -ExecutionPolicy Bypass -File .\scripts\fix-android-env.ps1

$ErrorActionPreference = 'Stop'

$sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$platformTools = Join-Path $sdk 'platform-tools'
$studioJbr = 'C:\Program Files\Android\Android Studio\jbr'

$oldUserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
$backup = Join-Path $env:USERPROFILE ("path-backup-{0}.txt" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
Set-Content -Path $backup -Value $oldUserPath -Encoding UTF8
Write-Host "Backed up your user PATH to $backup"

function Normalize([string]$p) {
  return ([Environment]::ExpandEnvironmentVariables($p)).Trim().TrimEnd('\').ToLowerInvariant()
}

$systemEntries = @{}
foreach ($p in ([Environment]::GetEnvironmentVariable('Path', 'Machine') -split ';')) {
  if ($p.Trim()) { $systemEntries[(Normalize $p)] = $true }
}

$keep = New-Object System.Collections.Generic.List[string]
$seen = @{}
$removed = @()
foreach ($p in ($oldUserPath -split ';')) {
  if (-not $p.Trim()) { continue }
  $n = Normalize $p
  if ($n -like 'd:\android\sdk*') { $removed += "$p  (wrong SDK path)"; continue }
  if ($systemEntries.ContainsKey($n)) { $removed += "$p  (already in system PATH)"; continue }
  if ($seen.ContainsKey($n)) { $removed += "$p  (duplicate)"; continue }
  if (-not (Test-Path ([Environment]::ExpandEnvironmentVariables($p)))) { $removed += "$p  (folder does not exist)"; continue }
  $seen[$n] = $true
  $keep.Add($p)
}

if (Test-Path (Join-Path $platformTools 'adb.exe')) {
  if (-not $seen.ContainsKey((Normalize $platformTools))) { $keep.Add($platformTools) }
  [Environment]::SetEnvironmentVariable('ANDROID_HOME', $sdk, 'User')
  Write-Host "ANDROID_HOME = $sdk"
  Write-Host "Added $platformTools to PATH"
} else {
  [Environment]::SetEnvironmentVariable('ANDROID_HOME', $null, 'User')
  Write-Warning "Android SDK not found at $sdk. Removed the wrong ANDROID_HOME. Run this script again after Android Studio has installed the SDK."
}

if (-not [Environment]::GetEnvironmentVariable('JAVA_HOME', 'User') -and -not [Environment]::GetEnvironmentVariable('JAVA_HOME', 'Machine')) {
  if (Test-Path (Join-Path $studioJbr 'bin\java.exe')) {
    [Environment]::SetEnvironmentVariable('JAVA_HOME', $studioJbr, 'User')
    Write-Host "JAVA_HOME = $studioJbr"
  }
}

[Environment]::SetEnvironmentVariable('Path', ($keep -join ';'), 'User')

Write-Host ""
if ($removed.Count) {
  Write-Host "Removed from your user PATH:"
  $removed | ForEach-Object { Write-Host "  - $_" }
} else {
  Write-Host "Nothing needed removing from your user PATH."
}
Write-Host ""
Write-Host "Done. Close ALL terminals (and VS Code) and open a new one, then run:  adb --version"
