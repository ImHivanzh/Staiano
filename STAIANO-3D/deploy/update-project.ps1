param([switch]$SkipPull)

$ErrorActionPreference = 'Stop'
$updateRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $updateRoot
$updateTask = Get-ScheduledTask -TaskName 'Staiano HVAC' -ErrorAction SilentlyContinue
if ($updateTask) {
    $updateIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $updatePrincipal = [Security.Principal.WindowsPrincipal]::new($updateIdentity)
    if (-not $updatePrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        $updateArguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'))
        if ($SkipPull) { $updateArguments += '-SkipPull' }
        $updateElevated = Start-Process -FilePath powershell.exe -ArgumentList $updateArguments -Verb RunAs -WindowStyle Hidden -Wait -PassThru
        exit $updateElevated.ExitCode
    }
}
New-Item -ItemType Directory -Path (Join-Path $updateRoot '.cache') -Force | Out-Null
Start-Transcript -Path (Join-Path $updateRoot '.cache\update-project.log') -Append | Out-Null

function Invoke-Checked([string]$Command, [string[]]$Arguments) {
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command non riuscito (codice $LASTEXITCODE). Server non aggiornato." }
}

function Stop-StaianoTask {
    if ((Get-ScheduledTask -TaskName 'Staiano HVAC').State -eq 'Running') {
        Invoke-Checked schtasks.exe @('/End', '/TN', 'Staiano HVAC')
    }
    $updateStopDeadline = (Get-Date).AddSeconds(30)
    do {
        $updateState = (Get-ScheduledTask -TaskName 'Staiano HVAC').State
        if ($updateState -eq 'Ready') { return }
        Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $updateStopDeadline)
    throw 'Attivita non arrestata entro 30 secondi. Aggiornamento interrotto.'
}

$updateTaskStopped = $false
try {
    if (-not $SkipPull) {
        $updateChanges = & git status --porcelain
        if ($LASTEXITCODE -ne 0) { throw 'Impossibile leggere lo stato Git.' }
        if ($updateChanges) { throw 'Modifiche locali presenti: eseguire commit o stash prima di aggiornare. Nessun file sovrascritto.' }
        # SEC-EXE-5: solo il remote atteso, e nessun pull cieco su commit che
        # toccano dipendenze o script di build/deploy.
        $updateRemoteUrl = & git remote get-url origin
        if ($LASTEXITCODE -ne 0) { throw 'Remote origin assente: aggiornamento rifiutato.' }
        $updateRemoteUrl = ([string]$updateRemoteUrl).Trim()
        if ($updateRemoteUrl -notmatch '^(https://gitlab\.com/imhivanzh/Staiano3D(\.git)?|git@gitlab\.com:imhivanzh/Staiano3D(\.git)?|ssh://git@gitlab\.com/imhivanzh/Staiano3D(\.git)?)/?$') {
            throw ('Remote origin non atteso: ' + $updateRemoteUrl + '. Aggiornamento rifiutato.')
        }
        Invoke-Checked git @('fetch', 'origin', 'main')
        $updateOldHead = & git rev-parse HEAD
        if ($LASTEXITCODE -ne 0) { throw 'Impossibile leggere HEAD locale.' }
        $updateOldHead = ([string]$updateOldHead).Trim()
        $updateNewHead = & git rev-parse 'origin/main'
        if ($LASTEXITCODE -ne 0) { throw 'Impossibile leggere origin/main dopo il fetch.' }
        $updateNewHead = ([string]$updateNewHead).Trim()
        if ($updateOldHead -ne $updateNewHead) {
            $updateDiffFiles = @(& git diff --name-only --relative "$updateOldHead..origin/main")
            if ($LASTEXITCODE -ne 0) { throw 'Impossibile confrontare HEAD con origin/main.' }
            $updateSensitive = @($updateDiffFiles | Where-Object {
                $updatePath = ([string]$_ -replace '\\', '/')
                $updatePath -eq 'package.json' -or $updatePath -eq 'package-lock.json' -or $updatePath -like 'scripts/*' -or $updatePath -like 'deploy/*'
            })
            if ($updateSensitive.Count -gt 0) {
                throw ('Aggiornamento sensibile: eseguire manualmente. File sensibili nel nuovo commit: ' + ($updateSensitive -join ', '))
            }
        }
        # Pull dello SHA esatto verificato nel diff: un push tra fetch e pull
        # non entra senza controllo (niente upstream cieco).
        Invoke-Checked git @('merge', '--ff-only', $updateNewHead)
        $updateHeadAfterMerge = (& git rev-parse HEAD)
        if ($LASTEXITCODE -ne 0 -or ([string]$updateHeadAfterMerge).Trim() -ne $updateNewHead) { throw 'HEAD diverso dallo SHA verificato dopo il merge: aggiornamento interrotto.' }
    }
    $updateNode = & node -p 'process.versions.node'
    if ($LASTEXITCODE -ne 0 -or [version]$updateNode -lt [version]'22.13.0') { throw 'Installare Node.js >=22.13.0.' }

    $updateStart = Join-Path $PSScriptRoot 'start-production.ps1'
    if ($updateTask -and -not ($updateTask.Actions | Where-Object { $_.Arguments -like ('*"' + $updateStart + '"*') })) {
        throw 'Attivita Staiano HVAC associata a una copia diversa. Eseguire lo script nella copia del server.'
    }
    $updateRecordPath = Join-Path $updateRoot '.cache\production-server.json'
    $updatePrevious = if (Test-Path -LiteralPath $updateRecordPath) { Get-Content -LiteralPath $updateRecordPath -Raw | ConvertFrom-Json }
    $updateDirectory = if ($updatePrevious.buildDirectory -eq '.next') { '.next-update' } else { '.next' }
    $env:STAIANO_BUILD_DIR = $updateDirectory
    # OPT-BE-1: il server resta attivo durante la build nella directory
    # alternativa; lo stop avviene solo alla fase di swap (sotto).
    # OPT-BE-1: npm ci solo se lockfile o versione Node sono cambiati.
    $updateLockHash = (Get-FileHash -LiteralPath (Join-Path $updateRoot 'package-lock.json') -Algorithm SHA256).Hash.ToLowerInvariant()
    $updateStampFile = Join-Path $updateRoot '.cache\npm-ci-stamp.json'
    $updateStamp = $null
    if (Test-Path -LiteralPath $updateStampFile) {
        try { $updateStamp = Get-Content -LiteralPath $updateStampFile -Raw | ConvertFrom-Json } catch { $updateStamp = $null }
    }
    if ($updateStamp -and ([string]$updateStamp.lockfileSha256).ToLowerInvariant() -eq $updateLockHash -and [string]$updateStamp.nodeVersion -eq ([string]$updateNode).Trim() -and (Test-Path -LiteralPath (Join-Path $updateRoot 'node_modules')) -and (Test-Path -LiteralPath (Join-Path $updateRoot 'node_modules\.package-lock.json'))) {
        Write-Output 'npm ci saltato: lockfile e versione Node invariati.'
    } else {
        Invoke-Checked npm.cmd @('ci')
        @{ lockfileSha256 = $updateLockHash; nodeVersion = ([string]$updateNode).Trim() } | ConvertTo-Json | Set-Content -LiteralPath $updateStampFile -Encoding UTF8
    }
    if (-not $SkipPull) {
        $updateHeadBeforeBuild = (& git rev-parse HEAD)
        if ($LASTEXITCODE -ne 0 -or ([string]$updateHeadBeforeBuild).Trim() -ne $updateNewHead) { throw 'HEAD diverso dallo SHA verificato: aggiornamento interrotto prima della build.' }
    }
    $updateNextEnv = Join-Path $updateRoot 'next-env.d.ts'
    $updateNextEnvText = [IO.File]::ReadAllText($updateNextEnv)
    try {
        # next build type-checka già: niente passaggio tsc duplicato.
        Invoke-Checked npm.cmd @('run', 'build')
    } finally {
        # Next rewrites this tracked generated file with the active distDir.
        [IO.File]::WriteAllText($updateNextEnv, $updateNextEnvText)
    }
    $updateBuild = (Get-Content -LiteralPath (Join-Path $updateRoot "$updateDirectory\BUILD_ID") -Raw).Trim()
    if (-not $updateBuild) { throw 'La compilazione non ha prodotto un BUILD_ID.' }

    if ($updateTask) {
        # Swap: solo ora il server viene fermato (build già pronta nell'altra directory).
        Stop-StaianoTask
        $updateTaskStopped = $true
        if ($updatePrevious) {
            $updateListener = Get-NetTCPConnection -State Listen -LocalPort 3015 -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($updateListener) {
                $updateOwner = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $updateListener.OwningProcess)
                $updateKnownCommand = $updateOwner.CommandLine -like ('*' + (Join-Path $updateRoot 'node_modules\next\dist\bin\next') + '*start*--port 3015*')
                $updateRecordedStart = [DateTimeOffset]::Parse([string]$updatePrevious.startedAt)
                $updateSameProcess = $updateOwner.ProcessId -eq $updatePrevious.pid -and [Math]::Abs(([DateTimeOffset]$updateOwner.CreationDate - $updateRecordedStart).TotalSeconds) -lt 5
                if (-not $updateSameProcess -or ($updateOwner.CommandLine -and -not $updateKnownCommand)) {
                    throw 'La porta 3015 appartiene a un processo non riconosciuto. Nessun processo terminato.'
                }
                Stop-Process -Id $updateOwner.ProcessId -ErrorAction Stop
                Start-Sleep -Seconds 1
            }
        }
        $updateLastRun = (Get-ScheduledTaskInfo -TaskName 'Staiano HVAC').LastRunTime
        Invoke-Checked schtasks.exe @('/Run', '/TN', 'Staiano HVAC')
        Start-Sleep -Seconds 2
        if ((Get-ScheduledTaskInfo -TaskName 'Staiano HVAC').LastRunTime -le $updateLastRun) {
            Start-ScheduledTask -TaskName 'Staiano HVAC'
        }
    } else {
        # On a development PC, start locally without registering a server task.
        & $updateStart
        if ($LASTEXITCODE -ne 0) { throw 'Avvio locale non riuscito.' }
    }
    $updateDeadline = (Get-Date).AddSeconds(45)
    $updateReady = $false
    do {
        try {
            $updateRecord = Get-Content -LiteralPath $updateRecordPath -Raw | ConvertFrom-Json
            $updateResponse = Invoke-WebRequest 'http://127.0.0.1:3015/' -UseBasicParsing -TimeoutSec 3
            $updateProcess = Get-Process -Id $updateRecord.pid -ErrorAction Stop
            $updateReady = $updateRecord.buildId -eq $updateBuild -and $updateRecord.buildDirectory -eq $updateDirectory -and
                $updateProcess -and $updateResponse.StatusCode -eq 200 -and
                $updateResponse.Content -match '<title>[^<]*(Configuratore HVAC|Accesso)' -and
                (-not $updatePrevious -or $updateRecord.pid -ne $updatePrevious.pid)
            if ($updateReady) { break }
        } catch { }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $updateDeadline)
    if (-not $updateReady) { throw 'Nuova build non verificata su porta 3015. Consultare .cache/server.stderr.log e production-server.json.' }
    $updateTaskStopped = $false
    Write-Output "Staiano aggiornato: build $updateBuild, PID $($updateRecord.pid), http://127.0.0.1:3015"
    Stop-Transcript | Out-Null
} catch {
    Write-Error $_ -ErrorAction Continue
    if ($updateTaskStopped) {
        # Il task era fermato da questo script e il riavvio riuscito non c'è
        # stato: riprova schtasks /Run prima di uscire, server non fermo.
        try { Invoke-Checked schtasks.exe @('/Run', '/TN', 'Staiano HVAC') } catch { Write-Warning ('Riavvio del task dopo fallimento non riuscito: ' + $_.Exception.Message) }
    }
    Stop-Transcript | Out-Null
    exit 1
}
