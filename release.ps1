# Prepare une version signee : les fichiers a joindre dans dist\, l'annonce dans updates\.
# -Page : page des changements, montree avant l'installation. Deduite de l'adresse avec GitHub.
# La version est celle de loader\Cargo.toml. Il faut la cle privee (voir tools\sign).
param([string]$Page)
Set-Location $PSScriptRoot
$sign = 'tools\sign\target\release\sign.exe'
cmd /c "cargo build --release --manifest-path tools\sign\Cargo.toml 2>&1"
if ($LASTEXITCODE) { exit 1 }
# La cle integree doit etre celle qui signe, sinon les mises a jour seraient refusees.
if ((& $sign key) -ne (Get-Content loader\release.pub).Trim()) { 'ECHEC : loader\release.pub ne correspond pas a la cle privee'; exit 1 }
$url = "$(Get-Content loader\update-url.txt)".Trim()
if (-not $url) { 'ECHEC : loader\update-url.txt est vide, cette version ne trouverait jamais les suivantes'; exit 1 }
$version = [regex]::Match((Get-Content loader\Cargo.toml -Raw), '(?m)^version = "([^"]+)"').Groups[1].Value
if (-not $Page -and $url -match '^https://raw\.githubusercontent\.com/([^/]+/[^/]+)/') { $Page = "https://github.com/$($Matches[1])/releases/tag/v$version" }
if (-not $Page) { 'ECHEC : indiquer -Page, la page qui presente les changements'; exit 1 }
& .\build.ps1
if ($LASTEXITCODE) { exit 1 }
Copy-Item loader\target\release\msimg32.dll dist\msimg32.dll
New-Item -ItemType Directory -Force updates | Out-Null
& $sign file $version dist\msimg32.dll updates\fs-plus.txt $Page
if ($LASTEXITCODE) { exit 1 }
# Version macOS, si l'addon a ete compile (mac/build.sh ou la CI).
if (Test-Path dist\fsplus.dylib) {
  & $sign mac $version dist\fsplus.dylib updates\fs-plus-mac.txt $Page
  if ($LASTEXITCODE) { exit 1 }
}
# Le bouton de telechargement du README mene a cette version.
$readme = "$PSScriptRoot\README.md"
[IO.File]::WriteAllText($readme, ([IO.File]::ReadAllText($readme) -replace 'releases/download/v[^/]+/', "releases/download/v$version/"))
"version $version prete : dist\FS-Plus-Setup.exe, dist\msimg32.dll et les fichiers macOS a joindre, puis updates\ et README.md a envoyer"
