# Prepare une version signee : les fichiers a joindre dans dist\, l'annonce dans updates\.
# -Page : page des changements, montree avant l'installation. Deduite de l'adresse avec GitHub.
# La version est celle de loader\Cargo.toml. Il faut la cle privee (voir tools\sign).
# -AssetsDir : dossier des fichiers telecharges de la Release, sans recompilation.
param([string]$Page, [string]$AssetsDir)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (Test-Path -LiteralPath 'WINDOWS-HOLD.md') {
  throw 'Publication FS Plus suspendue : voir WINDOWS-HOLD.md'
}
node tools/windows-integrity.mjs --release
if ($LASTEXITCODE) { throw 'Publication refusee par le controle de version.' }
if (-not $env:CARGO_TARGET_DIR -and $PSScriptRoot -match '[^\x00-\x7F]') {
  $env:CARGO_TARGET_DIR = Join-Path $env:TEMP 'fs-plus-target'
}
$sign = if ($env:CARGO_TARGET_DIR) { Join-Path $env:CARGO_TARGET_DIR 'release\sign.exe' } else { 'tools\sign\target\release\sign.exe' }
cmd /c "cargo build --locked --release --manifest-path tools\sign\Cargo.toml 2>&1"
if ($LASTEXITCODE) { exit 1 }
# La cle integree doit etre celle qui signe, sinon les mises a jour seraient refusees.
$keyFile = if ($env:FS_PLUS_KEY) { $env:FS_PLUS_KEY } else { Join-Path $env:USERPROFILE '.fs-plus\release.key' }
if (-not (Test-Path -LiteralPath $keyFile -PathType Leaf)) { throw 'Cle de signature historique absente' }
if ((& $sign key) -ne (Get-Content loader\release.pub).Trim()) { 'ECHEC : loader\release.pub ne correspond pas a la cle privee'; exit 1 }
$url = "$(Get-Content loader\update-url.txt)".Trim()
if (-not $url) { 'ECHEC : loader\update-url.txt est vide, cette version ne trouverait jamais les suivantes'; exit 1 }
$version = [regex]::Match((Get-Content loader\Cargo.toml -Raw), '(?m)^version = "([^"]+)"').Groups[1].Value
if (-not $Page -and $url -match '^https://raw\.githubusercontent\.com/([^/]+/[^/]+)/') { $Page = "https://github.com/$($Matches[1])/releases/tag/v$version" }
if ($Page -cne "https://github.com/hugoberl/fs-plus/releases/tag/v$version") { throw 'Page de version incorrecte' }
if ($AssetsDir) {
  node tools/windows-integrity.mjs --release --dir $AssetsDir --sums
  if ($LASTEXITCODE) { throw 'Les artefacts Windows ne correspondent pas.' }
  # Ne jamais signer une recompilation locale a la place des octets de la Release.
  $sums = Get-Content -LiteralPath (Join-Path $AssetsDir 'SHA256SUMS.txt')
  if ($sums -cnotcontains "# FS Plus v$version") { throw 'Version des artefacts absente ou incorrecte' }
  foreach ($name in @('msimg32.dll', 'fsplus.dylib')) {
    $asset = Get-Item -LiteralPath (Join-Path $AssetsDir $name)
    if ($asset.Length -le 0 -or $asset.Length -gt 30MB) { throw "Taille invalide : $name" }
    $hash = (Get-FileHash -LiteralPath $asset.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($sums -cnotcontains "$hash  $name") { throw "SHA256 incorrect : $name" }
  }
} else {
  & .\build.ps1
  if ($LASTEXITCODE) { exit 1 }
  $AssetsDir = 'dist'
}
node tools/windows-integrity.mjs --release --dir $AssetsDir
if ($LASTEXITCODE) { throw 'Signature refusee : paire Windows incoherente.' }
New-Item -ItemType Directory -Force updates | Out-Null
& $sign file $version (Join-Path $AssetsDir 'msimg32.dll') updates\fs-plus.txt $Page
if ($LASTEXITCODE) { exit 1 }
$mac = Join-Path $AssetsDir 'fsplus.dylib'
if (Test-Path -LiteralPath $mac) {
  & $sign mac $version $mac updates\fs-plus-mac.txt $Page
  if ($LASTEXITCODE) { exit 1 }
}
# Le bouton de telechargement du README mene a cette version.
$readme = "$PSScriptRoot\README.md"
[IO.File]::WriteAllText($readme, ([IO.File]::ReadAllText($readme) -replace 'releases/download/v[^/]+/', "releases/download/v$version/"))
"version $version prete : dist\FS-Plus-Setup.exe, dist\msimg32.dll et les fichiers macOS a joindre, puis updates\ et README.md a envoyer"
