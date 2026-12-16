param(
  [switch]$CheckOnly,
  [switch]$Dev,
  [string]$AppUrl = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$TauriDir = Join-Path $RepoRoot "src-tauri"

Write-Host "=== Personal & Workspace OS - Windows .exe Build Helper ===" -ForegroundColor Cyan

function Find-VsWhere {
  $candidates = @(
    "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe",
    "$env:ProgramFiles\Microsoft Visual Studio\Installer\vswhere.exe"
  )
  foreach ($c in $candidates) {
    if (Test-Path $c) { return $c }
  }
  return $null
}

# 1. Check WebView2 Runtime
$wv2Keys = @(
  "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
  "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
)
$hasWebView2 = $false
foreach ($k in $wv2Keys) {
  if (Test-Path $k) { $hasWebView2 = $true; break }
}

# 2. Check Rust & Cargo (prepend %USERPROFILE%\.cargo\bin if installed in same session)
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
  $env:Path = "$cargoBin;$env:Path"
}
$rustcCmd = Get-Command rustc -ErrorAction SilentlyContinue
$cargoCmd = Get-Command cargo -ErrorAction SilentlyContinue
$hasRust = ($null -ne $rustcCmd) -and ($null -ne $cargoCmd)

# 3. Check MSVC C++ Build Tools (cl.exe or vswhere VC tools)
$clCmd = Get-Command cl -ErrorAction SilentlyContinue
$hasMsvc = ($null -ne $clCmd)
if (-not $hasMsvc) {
  $vswhere = Find-VsWhere
  if ($vswhere) {
    $vcPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
    if ($vcPath) { $hasMsvc = $true }
  }
}

# 4. Check Tauri CLI (cargo tauri) cleanly without NativeCommandError on stderr
$hasTauriCli = $false
if ($hasRust) {
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  & cargo tauri --version 1>$null 2>$null
  if ($LASTEXITCODE -eq 0) { $hasTauriCli = $true }
  $ErrorActionPreference = $prevPref
}

Write-Host ("WebView2 Runtime : " + ($(if ($hasWebView2) { "OK" } else { "MISSING" })))
Write-Host ("Rust (rustc/cargo): " + ($(if ($hasRust) { "OK ($($rustcCmd.Source))" } else { "MISSING" })))
Write-Host ("MSVC C++ Tools   : " + ($(if ($hasMsvc) { "OK" } else { "MISSING" })))
Write-Host ("Tauri CLI v2     : " + ($(if ($hasTauriCli) { "OK" } else { "MISSING (can install via 'cargo install tauri-cli --version ^2')" })))

if (-not $hasRust -or -not $hasMsvc) {
  Write-Host "`nLenh cai dat nhanh tren Windows (PowerShell / winget):" -ForegroundColor Yellow
  if (-not $hasRust) {
    Write-Host "  winget install Rustlang.Rustup"
  }
  if (-not $hasMsvc) {
    Write-Host '  winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"'
  }
  Write-Host "  cargo install tauri-cli --version ^2"
}

if ($CheckOnly) {
  exit 0
}

if (-not $hasRust -or -not $hasMsvc) {
  Write-Error "Thieu Rust hoac MSVC C++ Build Tools. Hay cai dat theo huong dan o tren va mo lai terminal."
  exit 1
}

if (-not $hasTauriCli) {
  Write-Error "Chua co Tauri CLI. Hay chay: cargo install tauri-cli --version ^2"
  exit 1
}

if ($AppUrl -ne "") {
  $uri = $null
  if (-not [System.Uri]::TryCreate($AppUrl, [System.UriKind]::Absolute, [ref]$uri)) {
    Write-Error "AppUrl phai la URL tuyet doi hop le (VD: https://workspace.vercel.app)."
    exit 1
  }
  $isLocal = ($uri.Host -eq "localhost" -or $uri.Host -eq "127.0.0.1")
  if (-not (($uri.Scheme -eq "https") -or ($uri.Scheme -eq "http" -and $isLocal))) {
    Write-Error "AppUrl chi chap nhan https:// hoac http://localhost / http://127.0.0.1."
    exit 1
  }
  if ($uri.Host -eq "tauri.localhost") {
    Write-Error "AppUrl khong hop le: tauri.localhost."
    exit 1
  }
  $env:WORKSPACE_DESKTOP_URL = $uri.GetLeftPart([System.UriPartial]::Authority)
  Write-Host "Da gan mac dinh WORKSPACE_DESKTOP_URL=$($env:WORKSPACE_DESKTOP_URL)" -ForegroundColor Green
} elseif ($env:WORKSPACE_DESKTOP_URL) {
  Write-Host "Xoa WORKSPACE_DESKTOP_URL cu trong phien shell de build launcher nhap URL linh hoat." -ForegroundColor Yellow
  Remove-Item Env:WORKSPACE_DESKTOP_URL -ErrorAction SilentlyContinue
}

# Ensure icons exist
$icoFile = Join-Path $TauriDir "icons\icon.ico"
if (-not (Test-Path $icoFile)) {
  $pythonCmd = Get-Command python -ErrorAction SilentlyContinue
  if (-not $pythonCmd) {
    Write-Error "Chua tim thay Python de tao icon. Hay chay python scripts\generate-tauri-icons.py truoc."
    exit 1
  }
  Write-Host "Dang sinh icons cho Windows .exe..." -ForegroundColor Cyan
  python (Join-Path $RepoRoot "scripts\generate-tauri-icons.py")
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Push-Location $TauriDir
try {
  if ($Dev) {
    Write-Host "Khoi chay Workspace OS Desktop o che do Dev..." -ForegroundColor Cyan
    cargo tauri dev
  } else {
    Write-Host "Dang build file cai dat Windows (.exe / NSIS)..." -ForegroundColor Cyan
    cargo tauri build --bundles nsis
  }
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
