# Compile tout : la page (WebAssembly), le composant, puis l'installateur dans dist\.
# -Test : composant d'essai, qui peut s'ouvrir a cote de l'application deja lancee.
# -SkipTests : saute les tests unitaires work-core pour un build rapide.
# -Install : ferme FranceStudent IA si ouvert et installe directement dist\FS-Plus-Setup.exe.
param([switch]$Test, [switch]$SkipTests, [switch]$Install, [switch]$ChecksOnly)
Set-Location $PSScriptRoot
$ErrorActionPreference = 'Stop'
if ($ChecksOnly -and ($Install -or $Test -or $SkipTests)) { throw 'ChecksOnly doit etre utilise seul.' }
if ((Test-Path -LiteralPath 'WINDOWS-HOLD.md') -and -not $ChecksOnly) {
  if ($Install -or $env:GITHUB_ACTIONS -eq 'true') {
    throw 'Installation et publication suspendues : voir WINDOWS-HOLD.md'
  }
  Write-Warning 'Compilation locale seulement. Ne pas installer ni diffuser pendant la verification Defender.'
}
function Run($command) { cmd /c "$command 2>&1"; if ($LASTEXITCODE) { Write-Output "ECHEC : $command"; exit 1 } }
foreach ($tool in @('cargo', 'node', 'wasm-bindgen')) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    Write-Output "ECHEC : outil manquant dans le PATH -> $tool"
    exit 1
  }
}
if (-not $Test -and (Get-Process -Name '*FranceStudent*' -ErrorAction SilentlyContinue)) {
  Write-Output "ATTENTION : FranceStudent est ouvert. Ferme-le avant de lancer dist\FS-Plus-Setup.exe."
}
# Contourne le bug MinGW lorsque le chemin du depot contient un caractere non-ASCII (ex. "é").
if (-not $env:CARGO_TARGET_DIR -and $PSScriptRoot -match '[^\x00-\x7F]') {
  $asciiBase = if ($env:TEMP -and $env:TEMP -notmatch '[^\x00-\x7F]') { $env:TEMP } else { 'C:\Temp' }
  $env:CARGO_TARGET_DIR = Join-Path $asciiBase 'fs-plus-target'
}
$targetDir = $env:CARGO_TARGET_DIR
function PackageVersion($manifest) {
  $match = [regex]::Match((Get-Content $manifest -Raw), '(?m)^version = "([^"]+)"')
  if (-not $match.Success) { throw "Version introuvable : $manifest" }
  $match.Groups[1].Value
}
if ((PackageVersion 'loader\Cargo.toml') -ne (PackageVersion 'setup\Cargo.toml')) {
  throw 'Versions loader et setup incompatibles'
}
if (-not $SkipTests) {
  Run 'cargo test --locked --manifest-path work-core\Cargo.toml'
}
# Les chemins de ce PC (donc le nom d'utilisateur) ne doivent pas finir dans les fichiers publies.
$cargoHome = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { "$env:USERPROFILE\.cargo" }
$sysroot = "$(rustc --print sysroot)"
$remap = @("--remap-path-prefix=$PSScriptRoot=fs-plus", "--remap-path-prefix=$cargoHome=cargo", "--remap-path-prefix=$sysroot=rust")
if ($targetDir) { $remap += "--remap-path-prefix=$targetDir=target" }
$sep = [string][char]31
$env:CARGO_ENCODED_RUSTFLAGS = $remap -join $sep
Run 'cargo build --locked --manifest-path glass\Cargo.toml --target wasm32-unknown-unknown --release'
if (-not (Test-Path node_modules)) { Run 'npm ci --ignore-scripts --no-audit --no-fund' }
New-Item -ItemType Directory -Force glass\pkg | Out-Null
$glassWasm = if ($targetDir) { Join-Path $targetDir 'wasm32-unknown-unknown\release\glass.wasm' } else { 'glass\target\wasm32-unknown-unknown\release\glass.wasm' }
Run "node tools\convert.mjs strip `"$glassWasm`" glass\pkg\glass.raw.wasm"
Run 'wasm-bindgen --target no-modules --no-typescript --out-dir glass\pkg --out-name glass glass\pkg\glass.raw.wasm'
Run 'node tools\convert.mjs js glass\pkg\glass_bg.wasm glass\pkg\glass_module.js'
Run 'cargo build --locked --manifest-path tools\check\Cargo.toml --target wasm32-unknown-unknown --release'
$check = if ($targetDir) { Join-Path $targetDir 'wasm32-unknown-unknown\release\check.wasm' } else { 'tools\check\target\wasm32-unknown-unknown\release\check.wasm' }
Run "node tools\convert.mjs js `"$check`" glass\pkg\check.js"
Run "node tools\check.mjs `"$check`" glass\pkg\check.js"
if (-not $SkipTests) {
  Run 'node tools\test-offline.mjs'
  Run 'cargo test --locked --manifest-path setup\Cargo.toml'
  Run 'cargo test --locked --manifest-path loader\Cargo.toml --lib -- update::tests windows_files::tests control::session::tests'
}
if ($ChecksOnly) { return }
$env:CARGO_ENCODED_RUSTFLAGS = ($remap + '-C' + 'target-feature=+crt-static') -join $sep
Set-Location loader
if ($Test) {
  $essaiTarget = if ($targetDir) { Join-Path $targetDir 'essai' } else { 'target\essai' }
  Run "cargo build --locked --release --features side-by-side --target-dir `"$essaiTarget`""
  exit 0
}
Run 'cargo build --locked --release'
if ($targetDir) {
  # setup/src/main.rs embarque ../../loader/target/release/msimg32.dll via include_bytes!.
  New-Item -ItemType Directory -Force target\release | Out-Null
  Copy-Item (Join-Path $targetDir 'release\msimg32.dll') target\release\msimg32.dll -Force
}
Set-Location ..\setup
Run 'cargo build --locked --release'
Set-Location ..
New-Item -ItemType Directory -Force dist | Out-Null
$setupExe = if ($targetDir) { Join-Path $targetDir 'release\fs-plus-setup.exe' } else { 'setup\target\release\fs-plus-setup.exe' }
Copy-Item $setupExe dist\FS-Plus-Setup.exe -Force
Copy-Item loader\target\release\msimg32.dll dist\msimg32.dll -Force
Run 'node tools\windows-integrity.mjs --dir dist'
Get-FileHash dist\FS-Plus-Setup.exe -Algorithm SHA256 | ForEach-Object { "dist\FS-Plus-Setup.exe $($_.Hash)" }
if ($Install) {
  Get-Process -Name 'francestudent-gpt' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 600
  $p = Start-Process -FilePath (Resolve-Path 'dist\FS-Plus-Setup.exe') -ArgumentList '--install' -Wait -PassThru
  if ($p.ExitCode -ne 0) { Write-Output 'ECHEC : installation FS Plus (--install).'; exit 1 }
  Write-Output 'OK : FS Plus a ete installe dans FranceStudent IA. Tu peux rouvrir FranceStudent IA.'
} elseif (-not (Test-Path -LiteralPath 'WINDOWS-HOLD.md')) {
  Write-Output 'IMPORTANT : ferme FranceStudent IA puis lance .\dist\FS-Plus-Setup.exe --install pour appliquer les changements.'
}
