import { createHash, randomBytes, scryptSync } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

/**
 * Confeziona la cartella da copiare sulla chiavetta: EXE demo, dati iniziali,
 * progetto e launcher. La build demo va creata prima con
 *   STAIANO_BUILD_DIR=.next-update node scripts/build-executable.mjs --demo
 * Il launcher copia tutto in %LOCALAPPDATA%\StaianoDemo e avvia l'app su 3017,
 * senza licenza, senza rete e senza login.
 */

const root = process.cwd();
const args = process.argv.slice(2);
const value = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};

const exeSource = path.join(root, "dist-demo", "StaianoHVAC-demo.exe");
const releaseSource = path.join(root, "dist-demo", "release.json");
if (!existsSync(exeSource) || !existsSync(releaseSource))
  throw new Error(
    "EXE demo assente. Eseguire prima: $env:STAIANO_BUILD_DIR='.next-update'; node scripts/build-executable.mjs --demo",
  );
const project = path.resolve(value("--project", "tmp/celentano-live.hvacproj"));
if (!existsSync(project)) throw new Error(`Progetto non trovato: ${project}`);
if (!project.toLowerCase().endsWith(".hvacproj"))
  throw new Error("Il progetto deve essere un file .hvacproj.");

const out = path.resolve(value("--out", "dist-demo/usb"));
const release = JSON.parse(readFileSync(releaseSource, "utf8"));
if (release.demo !== true) throw new Error("release.json non è una build demo.");
const profileSource = value("--profile", "");

// Accesso d'emergenza se l'auto-login non parte: utente admin, password "staiano".
// Il file resta accanto alla cartella USB: un secondo confezionamento (per
// aggiungere il profilo Edge precompilato) riusa lo stesso segreto di sessione,
// altrimenti il cookie salvato nel profilo non varrebbe più.
const authPath = path.join(path.dirname(out), "app-auth.json");
if (!existsSync(authPath)) {
  const salt = randomBytes(32);
  writeFileSync(
    authPath,
    `${JSON.stringify(
      {
        version: 1,
        salt: salt.toString("hex"),
        passwordHash: scryptSync("staiano", salt, 64, {
          N: 16384,
          r: 8,
          p: 1,
        }).toString("hex"),
        sessionSecret: randomBytes(32).toString("hex"),
      },
      null,
      2,
    )}\n`,
  );
}
// Il profilo Edge va compilato con lo stesso segreto della cartella: prima si
// crea l'auth, poi si importa il progetto, poi si confeziona.
if (args.includes("--auth-only")) {
  console.log(authPath);
  process.exit(0);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, "dati-iniziali", ".cache"), { recursive: true });
mkdirSync(path.join(out, "demo"), { recursive: true });

cpSync(exeSource, path.join(out, "StaianoHVAC-demo.exe"));

/** Impronta dei contenuti: nomi e dimensioni, non i timestamp della copia. */
function dirFingerprint(directory) {
  if (!existsSync(directory)) return "";
  const hash = createHash("sha256");
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else
        hash.update(
          `${path.relative(directory, full).replaceAll("\\", "/")}:${statSync(full).size}\n`,
        );
    }
  };
  walk(directory);
  return hash.digest("hex");
}

cpSync(authPath, path.join(out, "dati-iniziali", ".cache", "app-auth.json"));
// L'EXE legge sempre questo file: vuoto significa "nessuna variabile".
writeFileSync(path.join(out, "dati-iniziali", ".env.local"), "");

cpSync(project, path.join(out, "demo", path.basename(project)));
if (profileSource) {
  if (!existsSync(profileSource))
    throw new Error(`Profilo browser non trovato: ${profileSource}`);
  cpSync(profileSource, path.join(out, "edge-profile"), { recursive: true });
  for (const lock of [
    "SingletonLock",
    "SingletonSocket",
    "SingletonCookie",
    "lockfile",
    "DevToolsActivePort",
  ])
    rmSync(path.join(out, "edge-profile", lock), { force: true });
}

writeFileSync(
  path.join(out, "demo-release.json"),
  JSON.stringify(
    {
      sha256: release.sha256,
      buildId: release.buildId,
      commit: release.commit,
      dirty: release.dirty === true,
      builtAt: new Date().toISOString(),
      demo: true,
      profilo: dirFingerprint(path.join(out, "edge-profile")),
    },
    null,
    2,
  ),
);

const launcher = String.raw`$ErrorActionPreference = 'Stop'
$usb = Split-Path -Parent $PSCommandPath
$local = Join-Path $env:LOCALAPPDATA 'StaianoDemo'
$port = 3017

function Show-DemoError([string]$text) {
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show($text, 'Staiano demo') | Out-Null
}

New-Item -ItemType Directory -Force -Path $local | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $local 'data\.cache') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $local 'demo') | Out-Null

$release = Get-Content -LiteralPath (Join-Path $usb 'demo-release.json') -Raw | ConvertFrom-Json
$exe = Join-Path $local 'StaianoHVAC-demo.exe'
$marker = Join-Path $local 'installed.txt'
$installed = if (Test-Path -LiteralPath $marker) { (Get-Content -LiteralPath $marker -Raw).Trim() } else { '' }
if ($installed -ne $release.sha256 -or -not (Test-Path -LiteralPath $exe)) {
  Copy-Item -LiteralPath (Join-Path $usb 'StaianoHVAC-demo.exe') -Destination $exe -Force
  Set-Content -LiteralPath $marker -Value $release.sha256 -Encoding ASCII
  # Il runtime decompresso appartiene alla build precedente.
  Remove-Item -LiteralPath (Join-Path $local 'runtime') -Recurse -Force -ErrorAction SilentlyContinue
}

Copy-Item -Path (Join-Path $usb 'dati-iniziali\*') -Destination (Join-Path $local 'data') -Recurse -Force
Copy-Item -Path (Join-Path $usb 'demo\*') -Destination (Join-Path $local 'demo') -Recurse -Force

if (Test-Path -LiteralPath (Join-Path $usb 'edge-profile')) {
  $profileMarker = Join-Path $local 'profile.txt'
  $profileVersion = if (Test-Path -LiteralPath $profileMarker) { (Get-Content -LiteralPath $profileMarker -Raw).Trim() } else { '' }
  $edgeDir = Join-Path $local 'edge'
  if ($profileVersion -ne $release.profilo -or -not (Test-Path -LiteralPath $edgeDir)) {
    Remove-Item -LiteralPath $edgeDir -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item -LiteralPath (Join-Path $usb 'edge-profile') -Destination $edgeDir -Recurse -Force
    foreach ($lock in @('SingletonLock','SingletonSocket','SingletonCookie','lockfile','DevToolsActivePort')) {
      Remove-Item -LiteralPath (Join-Path $edgeDir $lock) -Force -ErrorAction SilentlyContinue
    }
    Set-Content -LiteralPath $profileMarker -Value $release.profilo -Encoding ASCII
  }
}

Get-Process -Name 'StaianoHVAC-demo' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 400
$env:STAIANO_EXE_TEST_PORT = [string]$port
$data = Join-Path $local 'data'
$process = Start-Process -FilePath $exe -ArgumentList @('--serve','--data-dir', ('"' + $data + '"')) -WorkingDirectory $local -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $local 'demo.out.log') -RedirectStandardError (Join-Path $local 'demo.err.log')

$ready = $false
$url = 'http://127.0.0.1:' + $port + '/'
for ($attempt = 0; $attempt -lt 360; $attempt++) {
  if ($process.HasExited) { break }
  try {
    # MaximumRedirection 0: un redirect verso /accedi diventa un errore e il
    # ciclo continua, invece di dichiarare pronta una pagina di login.
    $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0
    if ([int]$response.StatusCode -eq 200) { $ready = $true; break }
  } catch { }
  Start-Sleep -Milliseconds 500
}

if (-not $ready) {
  $log = Join-Path $local 'demo.err.log'
  $detail = if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Raw } else { '' }
  $nl = [Environment]::NewLine
  Show-DemoError ('La demo non si e'' avviata.' + $nl + $nl + 'Log: ' + $log + $nl + $detail)
  exit 1
}

$edgeDir = Join-Path $local 'edge'
# Stringa unica: con un array PS 5.1 puo' rompere le virgolette di --user-data-dir.
$edgeArgs = '--app=' + $url + ' --start-maximized --no-first-run --no-default-browser-check --disable-session-crashed-bubble --hide-crash-restore-bubble'
if (Test-Path -LiteralPath $edgeDir) { $edgeArgs += ' --user-data-dir="' + $edgeDir + '"' }
$x86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
$edgeCandidates = @()
if ($env:ProgramFiles) { $edgeCandidates += (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe') }
if ($x86) { $edgeCandidates += (Join-Path $x86 'Microsoft\Edge\Application\msedge.exe') }
$edge = $edgeCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
$opened = $false
$title = ''
if ($edge) {
  $edgeProcess = Start-Process -FilePath $edge -ArgumentList $edgeArgs -PassThru -ErrorAction SilentlyContinue
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    $window = $null
    $candidates = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like ('*' + $edgeDir + '*') -or $_.CommandLine -like '*3017*' }
    foreach ($candidate in $candidates) {
      $proc = Get-Process -Id $candidate.ProcessId -ErrorAction SilentlyContinue
      if ($proc -and $proc.MainWindowTitle) { $window = $proc; break }
    }
    if (-not $window -and $edgeProcess -and -not $edgeProcess.HasExited) {
      $edgeProcess.Refresh()
      if ($edgeProcess.MainWindowTitle) { $window = $edgeProcess }
    }
    if ($window) { $opened = $true; $title = $window.MainWindowTitle; break }
    Start-Sleep -Milliseconds 500
  }
}
if (-not $opened) {
  Start-Process $url
} elseif ($title) {
  try { (New-Object -ComObject WScript.Shell).AppActivate($title) | Out-Null } catch { }
}
`;

const close = `@echo off
taskkill /IM StaianoHVAC-demo.exe /F >nul 2>&1
`;

const readme = `STAIANO HVAC - DEMO SU CHIAVETTA
================================

Cosa serve: Windows 10/11 a 64 bit con Microsoft Edge. Nessuna installazione,
nessuna licenza, nessuna connessione a Internet.

1. Copiare TUTTA questa cartella sulla chiavetta (non solo l'EXE).
2. Sul PC della presentazione aprire la cartella e fare doppio clic su
   AVVIA-DEMO.bat.
3. Il primo avvio copia il programma in %LOCALAPPDATA%\\StaianoDemo e prepara
   il runtime: attendere 20-90 secondi, poi si apre la finestra Edge con l'app.
4. Con questa cartella il progetto "${path.basename(project)}" si apre da solo.
   Se non compare (profilo Edge non compatibile): menu File > Apri progetto,
   incollare %LOCALAPPDATA%\\StaianoDemo\\demo nella barra del percorso e
   scegliere ${path.basename(project)}.
5. Per chiudere: CHIUDI-DEMO.bat, oppure chiudere la finestra Edge e il
   processo si ferma al successivo avvio.

NOTE
- Il programma parte su http://127.0.0.1:3017 e non tocca l'installazione
  normale di Staiano HVAC (porta 3015).
- I progetti restano nel profilo Edge della demo su quel PC, non sulla chiavetta.
- Se Windows SmartScreen blocca l'avvio: "Ulteriori informazioni" >
  "Esegui comunque". Su un PC nuovo conviene provarlo una volta prima.
- Accesso d'emergenza se la finestra chiede la password: utente admin,
  password "staiano".
- Spazio richiesto nel profilo utente: circa 1 GB. WebGL/GPU richiesti per il 3D.
- Log: %LOCALAPPDATA%\\StaianoDemo\\demo.out.log e demo.err.log
`;

writeFileSync(path.join(out, "AVVIA-DEMO.ps1"), launcher.replaceAll("\n", "\r\n"), "utf8");
writeFileSync(
  path.join(out, "AVVIA-DEMO.bat"),
  `@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0AVVIA-DEMO.ps1"\r\n`,
);
writeFileSync(path.join(out, "CHIUDI-DEMO.bat"), close.replaceAll("\n", "\r\n"));
writeFileSync(path.join(out, "LEGGIMI.txt"), readme.replaceAll("\n", "\r\n"), "utf8");

const sha = createHash("sha256")
  .update(readFileSync(path.join(out, "StaianoHVAC-demo.exe")))
  .digest("hex");
if (sha !== release.sha256) throw new Error("EXE copiato diverso dalla build.");
console.log(
  `Chiavetta pronta: ${out}\nEXE: ${(statSync(path.join(out, "StaianoHVAC-demo.exe")).size / 1048576).toFixed(1)} MB, build ${release.buildId}\nProgetto: ${path.basename(project)}${profileSource ? `\nProfilo: ${profileSource}` : ""}`,
);
