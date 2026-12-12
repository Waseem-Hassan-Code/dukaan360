# Builds Dukaan360 on this PC (no Expo account needed).
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\build-apk.ps1            # test APK for your phones
#   powershell -ExecutionPolicy Bypass -File .\scripts\build-apk.ps1 -Release   # app bundle for Google Play
#
# Test APK (default)
#   Lands in the project folder as Dukaan360-<version>.apk. Signed with the standard
#   Android debug key: fine for your own phones and testers.
#   -Install           also install it on a phone connected by USB (USB debugging on)
#   -AllArchitectures  build for every phone type (default arm64-v8a covers practically every phone from the last 7 years)
#
# Play Store bundle (-Release)
#   Builds Dukaan360-<version>-<versionCode>.aab signed with YOUR upload key, for
#   Play Console. The first time, it creates the key in credentials\dukaan360-upload.keystore
#   and asks you to choose a password. Back up that file and the password: every
#   future update must be signed with the same key.
#   Each release build raises android.versionCode in app.json by 1 (Play needs a new
#   number for every upload). -KeepVersionCode rebuilds with the same number.

param(
  [switch]$Install,
  [switch]$AllArchitectures,
  [switch]$Release,
  [switch]$KeepVersionCode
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
  Write-Warning 'No .env file: the app works fully, but Google Drive backup will say it is not set up. Add .env (see README, "Google Cloud setup") and build again.'
}

# --- 1b. Upload key and version code (Play Store bundle only) ------------------
$keystore = Join-Path $project 'credentials\dukaan360-upload.keystore'
$alias = 'upload'
$plainPassword = $null
$appJson = Join-Path $project 'app.json'
$oldAppJson = $null
if ($Release) {
  Step 'Upload key for Google Play'
  function Read-Secret($prompt) {
    $secure = Read-Host -Prompt $prompt -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  }
  if (-not (Test-Path $keystore)) {
    Write-Host 'No upload key yet. Creating one now (only the first time).'
    Write-Host 'Choose a password of at least 8 characters and WRITE IT DOWN. Without it you can never update the app.' -ForegroundColor Yellow
    $p1 = Read-Secret 'New upload key password'
    $p2 = Read-Secret 'Type it again'
    if ($p1 -ne $p2) { Fail 'The two passwords are different. Run the script again.' }
    if ($p1.Length -lt 8) { Fail 'The password must have at least 8 characters.' }
    $owner = Read-Host -Prompt 'Your name or company (shown inside the key, e.g. Waseem)'
    if (-not $owner) { $owner = 'Dukaan360' }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $keystore) | Out-Null
    $env:DUKAAN_KEY_PASS = $p1
    keytool -genkeypair -v -storetype PKCS12 -keystore "$keystore" -alias $alias -keyalg RSA -keysize 2048 -validity 10000 `
      -dname "CN=$owner, O=Dukaan360, C=PK" -storepass:env DUKAAN_KEY_PASS -keypass:env DUKAAN_KEY_PASS
    $code = $LASTEXITCODE
    Remove-Item Env:\DUKAAN_KEY_PASS -ErrorAction SilentlyContinue
    if ($code -ne 0) { Fail 'Could not create the upload key (see the messages above).' }
    Write-Host "Upload key created: $keystore" -ForegroundColor Green
    Write-Host 'BACK IT UP NOW: copy this file to your Google Drive and a USB stick, and keep the password safe.' -ForegroundColor Yellow
    $plainPassword = $p1
  } else {
    $plainPassword = Read-Secret 'Upload key password'
  }
  # Check the password before a 15 minute build, not after.
  $env:DUKAAN_KEY_PASS = $plainPassword
  keytool -list -keystore "$keystore" -alias $alias -storepass:env DUKAAN_KEY_PASS | Out-Null
  $code = $LASTEXITCODE
  Remove-Item Env:\DUKAAN_KEY_PASS -ErrorAction SilentlyContinue
  if ($code -ne 0) { Fail 'Wrong upload key password.' }

  # Play needs a higher versionCode for every upload.
  $oldAppJson = Get-Content $appJson -Raw
  $m = [regex]::Match($oldAppJson, '"versionCode"\s*:\s*(\d+)')
  if (-not $m.Success) { Fail 'app.json has no android.versionCode. Add "versionCode": 1 under "android".' }
  $versionCode = [int]$m.Groups[1].Value
  if (-not $KeepVersionCode) {
    $versionCode += 1
    $newJson = [regex]::Replace($oldAppJson, '"versionCode"\s*:\s*\d+', "`"versionCode`": $versionCode")
    [IO.File]::WriteAllText($appJson, $newJson, (New-Object Text.UTF8Encoding $false))
  }
  Write-Host "versionCode for this upload: $versionCode"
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
  $env:NODE_ENV = 'production'
  Push-Location (Join-Path $root 'android')
  if ($Release) {
    # A bundle carries every phone type; Play sends each phone only what it needs.
    Step 'Building the Play Store bundle (.aab) for every phone type (first build takes 15 to 25 minutes)'
    .\gradlew.bat bundleRelease "-PreactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64" --no-daemon `
      "-Pandroid.injected.signing.store.file=$keystore" "-Pandroid.injected.signing.store.password=$plainPassword" `
      "-Pandroid.injected.signing.key.alias=$alias" "-Pandroid.injected.signing.key.password=$plainPassword"
  } else {
    $arch = if ($AllArchitectures) { 'armeabi-v7a,arm64-v8a,x86,x86_64' } else { 'arm64-v8a' }
    Step "Building the test APK for $arch (first build takes 10 to 20 minutes)"
    .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$arch" --no-daemon
  }
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -ne 0) {
    if ($Release -and -not $KeepVersionCode -and $oldAppJson) { [IO.File]::WriteAllText($appJson, $oldAppJson, (New-Object Text.UTF8Encoding $false)) }
    Fail 'Gradle build failed. Copy the first red error lines above and send them to Claude.'
  }

  # --- 5. Copy out ------------------------------------------------------------
  if ($Release) {
    $aab = Join-Path $root 'android\app\build\outputs\bundle\release\app-release.aab'
    if (-not (Test-Path $aab)) { Fail "Build finished but no bundle was found at $aab" }
    $version = (Get-Content (Join-Path $root 'app.json') -Raw | ConvertFrom-Json).expo.version
    $out = Join-Path $project "Dukaan360-$version-$versionCode.aab"
    Copy-Item $aab $out -Force
    $mb = [math]::Round((Get-Item $out).Length / 1MB, 1)
    $mins = [math]::Round(((Get-Date) - $started).TotalMinutes, 1)
    Write-Host ""
    Write-Host "Play Store bundle ready ($mb MB, $mins min): $out" -ForegroundColor Green
    Step 'Signed with'
    keytool -printcert -jarfile "$out" | Select-String -Pattern 'Owner:|SHA1:|SHA256:'
    Write-Host ''
    Write-Host 'Upload it in Play Console: Test and release > Testing > Closed testing > Create new release.'
    return
  }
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
  $plainPassword = $null
  Pop-Location -ErrorAction SilentlyContinue
  subst "${letter}:" /D | Out-Null
}
