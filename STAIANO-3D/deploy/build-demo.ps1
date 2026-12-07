# Compila la demo su chiavetta USB dalla versione corrente del repository.
#
#   compila-demo.bat                     progetto demo predefinito, profilo Edge incluso
#   compila-demo.bat tmp/altro.hvacproj  altro progetto
#   compila-demo.bat senzaprofilo        niente profilo Edge: il progetto si apre a mano
#
# Non pubblica nulla e non tocca .next / .next-update: la build va in .next-demo,
# così il server in esecuzione non viene disturbato.
# Richiede: Node 24.14.0 su Windows x64 e Microsoft Edge sul PC di compilazione.
param(
  [string] $Project = 'tmp/celentano-live.hvacproj',
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]] $Flags = @()
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$skipProfile = ($Flags -contains 'senzaprofilo') -or ($Project -eq 'senzaprofilo')
if ($Project -eq 'senzaprofilo') { $Project = 'tmp/celentano-live.hvacproj' }
$expectedNode = 'v24.14.0'

function Write-Step([string] $title) {
  Write-Host ''
  Write-Host "== $title ==" -ForegroundColor Cyan
}

function Write-Fail([string] $message) {
  Write-Host ''
  Write-Host "ERRORE: $message" -ForegroundColor Red
  exit 1
}

function Invoke-Native([string] $file, [string[]] $arguments) {
  & $file @arguments
  if ($LASTEXITCODE -ne 0) {
    Write-Fail "comando non riuscito ($file $($arguments -join ' ')), codice $LASTEXITCODE."
  }
}

$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) { Write-Fail 'Node.js non trovato nel PATH.' }
$git = (Get-Command git.exe -ErrorAction SilentlyContinue).Source
if (-not $git) { Write-Fail 'Git non trovato nel PATH.' }

Write-Host 'Staiano HVAC - demo per chiavetta USB' -ForegroundColor White
Write-Host "Cartella: $root"

Write-Step 'Versione di Node'
$version = (& $node -v).Trim()
if ($version -ne $expectedNode) {
  Write-Fail "serve Node $expectedNode (trovato $version)."
}
Write-Host "$version ok"

# La demo si compila anche con modifiche non committate: conta il codice attuale.
Write-Step 'Versione del codice'
$head = (& $git rev-parse --short HEAD).Trim()
$dirty = @(& $git status --porcelain)
if ($dirty.Count -gt 0) {
  Write-Host "revisione $head con $($dirty.Count) modifiche non committate"
} else {
  Write-Host "revisione $head pulita"
}

if (-not (Test-Path -LiteralPath $Project)) {
  Write-Fail "progetto non trovato: $Project"
}

Write-Step 'EXE demo'
$env:STAIANO_BUILD_DIR = '.next-demo'
Invoke-Native $node @('scripts/build-executable.mjs', '--demo')

Write-Step 'Segreto di accesso'
Invoke-Native $node @('scripts/build-demo-usb.mjs', '--auth-only')

if ($skipProfile) {
  Write-Step 'Profilo Edge'
  Write-Host 'saltato (senzaprofilo): il progetto si apre da File > Apri progetto'
} else {
  Write-Step 'Profilo Edge con il progetto'
  Invoke-Native $node @('scripts/demo-profile.mjs', 'create', '--project', $Project)
}

Write-Step 'Cartella USB'
$package = @('scripts/build-demo-usb.mjs', '--project', $Project)
if (-not $skipProfile) { $package += @('--profile', 'tmp/edge-demo-profile') }
Invoke-Native $node $package

$release = Get-Content -LiteralPath 'dist-demo/release.json' -Raw | ConvertFrom-Json
$size = [math]::Round(((Get-ChildItem 'dist-demo/usb' -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 0)
Write-Host ''
Write-Host 'Demo pronta.' -ForegroundColor Green
Write-Host "  build:     $($release.buildId)"
Write-Host "  revisione: $($release.commit.Substring(0, 7))$(if ($release.dirty) { ' (con modifiche non committate)' } else { '' })"
Write-Host "  cartella:  $(Join-Path $root 'dist-demo\usb') ($size MB)"
Write-Host '  copiare TUTTA la cartella sulla chiavetta e provarla su un PC diverso.'
# L'ultimo comando era un eseguibile: senza questo, cmd legge il suo codice d'uscita.
exit 0
