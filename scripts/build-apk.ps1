# Builds an installable Dukaan360 APK on this PC (no Expo account needed).
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\build-apk.ps1
#
# Options:
#   -Install           also install it on a phone connected by USB (USB debugging on)
#   -AllArchitectures  build for every phone type (bigger file, slower build).
#                      Default is arm64-v8a, which covers practically every phone from the last 7 years.
#
# The APK lands in the project folder as Dukaan360-<version>.apk. Copy it to the
# phone (WhatsApp to yourself, USB, Google Drive) and tap it to install.
#
# It is signed with the standard Android debug key: fine for your own phones and
# testers, and every build installs over the previous one. The Play Store needs a
# private upload key; that comes in the release phase.

param(
  [switch]$Install,
  [switch]$AllArchitectures
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$started = Get-Date

function Step($text) { Write-Host ""; Write-Host "==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host ""; Write-Host "BUILD STOPPED: $text" -ForegroundColor Red; exit 1 }

# --- 1. Tools -----------------------------------------------------------------
Step 'Checking Android SDK and Java'
if (-not $env:ANDROID_HOME) {
  $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
  if (Test-Path $sdk) { $env:ANDROID_HOME = $sdk }
}
if (-not $env:ANDROID_HOME -or -not (Test-Path $env:ANDROID_HOME)) {
  Fail 'Android SDK not found. Open Android Studio once (it installs the SDK), then run scripts\fix-android-env.ps1.'
}
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:Path = "$(Join-Path $env:ANDROID_HOME 'platform-tools');$env:Path"

if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME 'bin\java.exe'))) {
  $jbr = 'C:\Program Files\Android\Android Studio\jbr'
  if (Test-Path (Join-Path $jbr 'bin\java.exe')) { $env:JAVA_HOME = $jbr }
  else { Fail 'Java not found. Install Android Studio (it includes Java) or set JAVA_HOME.' }
}
$env:Path = "$(Join-Path $env:JAVA_HOME 'bin');$env:Path"
Write-Host "Android SDK: $env:ANDROID_HOME"
Write-Host "Java:        $env:JAVA_HOME"

if (-not (Test-Path (Join-Path $project 'node_modules'))) {
  Fail 'node_modules is missing. Run "npm install" in the project folder first.'
}
if (-not (Test-Path (Join-Path $project '.env'))) {
  Write-Warning 'No .env file: the APK works fully, but Account and cloud backup will say they are not set up. Add .env (see README, "Firebase setup") and build again when you want them.'
}

# --- 2. Short path ------------------------------------------------------------
# Android's native build breaks on long paths and on spaces ("Mobile Apps").
# A temporary drive letter pointing at the project avoids both, with no copying.
Step 'Mapping the project to a short drive letter'
$letter = $null
foreach ($l in 'R','S','T','U','V','W','X','Y','Z') {
  if (-not (Test-Path "${l}:\")) { $letter = $l; break }
}
if (-not $letter) { Fail 'No free drive letter between R and Z.' }
# Map the parent folder (not the project itself) so the project is not at a drive root.
$parent = Split-Path -Parent $project
$name = Split-Path -Leaf $project
subst "${letter}:" "$parent"
if ($LASTEXITCODE -ne 0) { Fail "Could not map ${letter}: to $parent." }
$root = "${letter}:\$name"
Write-Host "Building from $root"

try {
  Push-Location $root

  # --- 3. Native project ------------------------------------------------------
  Step 'Generating the Android project (expo prebuild)'
  $env:EXPO_NO_GIT_STATUS = '1'
  $env:CI = '1'
  npx expo prebuild --platform android --clean --no-install
  if ($LASTEXITCODE -ne 0) { Fail 'expo prebuild failed (see the messages above).' }

  # --- 4. Build ---------------------------------------------------------------
  $arch = if ($AllArchitectures) { 'armeabi-v7a,arm64-v8a,x86,x86_64' } else { 'arm64-v8a' }
  Step "Building the release APK for $arch (first build takes 10 to 20 minutes)"
  $env:NODE_ENV = 'production'
  Push-Location (Join-Path $root 'android')
  .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$arch" --no-daemon
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -ne 0) {
    Fail 'Gradle build failed. Copy the first red error lines above and send them to Claude.'
  }

  # --- 5. Copy out ------------------------------------------------------------
  $apk = Join-Path $root 'android\app\build\outputs\apk\release\app-release.apk'
  if (-not (Test-Path $apk)) { Fail "Build finished but no APK was found at $apk" }
  $version = (Get-Content (Join-Path $root 'app.json') -Raw | ConvertFrom-Json).expo.version
  $out = Join-Path $project "Dukaan360-$version.apk"
  Copy-Item $apk $out -Force
  $mb = [math]::Round((Get-Item $out).Length / 1MB, 1)
  $mins = [math]::Round(((Get-Date) - $started).TotalMinutes, 1)
  Write-Host ""
  Write-Host "APK ready ($mb MB, $mins min): $out" -ForegroundColor Green

  # --- 6. Optional install ----------------------------------------------------
  if ($Install) {
    Step 'Installing on the connected phone'
    $devices = (adb devices) | Select-String -Pattern "\tdevice$"
    if (-not $devices) {
      Write-Warning ("No phone found. Connect it by USB, turn on USB debugging, accept the prompt on the phone, then run: adb install -r `"$out`"")
    } else {
      adb install -r "$out"
      if ($LASTEXITCODE -eq 0) { Write-Host 'Installed. Open Dukaan360 on the phone.' -ForegroundColor Green }
      else { Write-Warning 'adb install failed. If an Expo Go or older copy with a different signature is installed, uninstall Dukaan360 from the phone first.' }
    }
  } else {
    Write-Host 'Send it to your phone and tap it to install (allow "Install unknown apps" for the app you open it from).'
  }
}
finally {
  Pop-Location -ErrorAction SilentlyContinue
  subst "${letter}:" /D | Out-Null
}
