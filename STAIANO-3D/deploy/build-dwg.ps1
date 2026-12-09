$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$env:DOTNET_CLI_HOME = Join-Path $taskRoot '.cache/dotnet'
$env:NUGET_PACKAGES = Join-Path $taskRoot '.cache/nuget'
# Il lock globale in %TEMP%\NuGetScratch può essere inaccessibile a un token
# ristretto: il restore usa una cartella locale al progetto.
$env:NUGET_SCRATCH = Join-Path $taskRoot '.cache/nuget-scratch'
# Anche MSBuild scrive file temporanei: senza una cartella scrivibile il
# publish fallisce con accesso negato sui file .rsp.
$env:TEMP = Join-Path $taskRoot '.cache/build-temp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
$taskLocalSdk = Join-Path $taskRoot '.cache/dotnet-sdk/dotnet.exe'
$taskDotnet = if (Test-Path -LiteralPath $taskLocalSdk) { $taskLocalSdk } else { (Get-Command dotnet -ErrorAction Stop).Source }
Push-Location $taskRoot
try {
    # OPT-BE-5: stamp sugli input (native/**/*.cs, *.csproj, Directory.Build.*,
    # packages.lock.json dei progetti bridge), esclusi obj/bin generati.
    # Se invariato e output presenti, niente restore da nuget.org né publish.
    # Lo stamp vive lato chiamante (questo script).
    $taskNativeRoot = Join-Path $taskRoot 'native'
    $taskStampFile = Join-Path $taskRoot '.cache\build-dwg.stamp'
    $taskStampLines = @(
        Get-ChildItem -LiteralPath $taskNativeRoot -Recurse -File |
            Where-Object {
                $_.FullName -notmatch '\\(obj|bin)\\' -and
                ($_.Extension -eq '.cs' -or $_.Extension -eq '.csproj' -or $_.Name -like 'Directory.Build.*' -or $_.Name -eq 'packages.lock.json')
            } |
            Sort-Object FullName |
            ForEach-Object {
                $taskRelative = $_.FullName.Substring($taskNativeRoot.Length)
                $taskRelative + ' ' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
            }
    )
    $taskStampText = ($taskStampLines -join "`n") + "`n"
    # Output minimi attesi dal publish in native/runtime (build-executable
    # copia tutta la cartella, .pdb esclusi): exe/dll/deps/runtimeconfig dei
    # due bridge e, per DwgBridge, ACadSharp.dll caricata dalla stessa
    # cartella a runtime. Senza uno di questi il publish è incompleto anche
    # se i soli exe/dll principali esistono.
    $taskOutputs = @(
        (Join-Path $taskNativeRoot 'runtime\DwgBridge.exe'),
        (Join-Path $taskNativeRoot 'runtime\DwgBridge.dll'),
        (Join-Path $taskNativeRoot 'runtime\DwgBridge.deps.json'),
        (Join-Path $taskNativeRoot 'runtime\DwgBridge.runtimeconfig.json'),
        (Join-Path $taskNativeRoot 'runtime\ACadSharp.dll'),
        (Join-Path $taskNativeRoot 'runtime\SketchUpBridge.exe'),
        (Join-Path $taskNativeRoot 'runtime\SketchUpBridge.dll'),
        (Join-Path $taskNativeRoot 'runtime\SketchUpBridge.deps.json'),
        (Join-Path $taskNativeRoot 'runtime\SketchUpBridge.runtimeconfig.json'),
        (Join-Path $taskNativeRoot 'runtime\ACadSharp-MIT.txt')
    )
    $taskOutputsPresent = $true
    foreach ($taskOutput in $taskOutputs) {
        if (-not (Test-Path -LiteralPath $taskOutput)) { $taskOutputsPresent = $false }
    }
    $taskStampMatches = $false
    if ((Test-Path -LiteralPath $taskStampFile) -and $taskOutputsPresent) {
        $taskStampMatches = ([IO.File]::ReadAllText($taskStampFile) -eq $taskStampText)
    }
    if ($taskStampMatches) {
        Write-Output 'Bridge DWG invariati (stamp combacia): restore e publish saltati.'
    } else {
        & $taskDotnet restore native/DwgBridge/DwgBridge.csproj --locked-mode --source https://api.nuget.org/v3/index.json --nologo
        if ($LASTEXITCODE -ne 0) { throw 'Restore del lettore DWG non riuscito.' }
        & $taskDotnet restore native/SketchUpBridge/SketchUpBridge.csproj --source https://api.nuget.org/v3/index.json --nologo
        if ($LASTEXITCODE -ne 0) { throw 'Restore del bridge SketchUp non riuscito.' }
        & $taskDotnet publish native/DwgBridge/DwgBridge.csproj -c Release -o native/runtime --no-restore --nologo -p:ContinuousIntegrationBuild=true
        if ($LASTEXITCODE -ne 0) { throw 'Build del lettore DWG non riuscita.' }
        & $taskDotnet publish native/SketchUpBridge/SketchUpBridge.csproj -c Release -o native/runtime --no-restore --nologo -p:ContinuousIntegrationBuild=true
        if ($LASTEXITCODE -ne 0) { throw 'Build del bridge SketchUp non riuscita.' }
        Copy-Item -LiteralPath 'native/notices/ACadSharp-MIT.txt' -Destination 'native/runtime/ACadSharp-MIT.txt'
        [IO.File]::WriteAllText($taskStampFile, $taskStampText)
        Write-Output 'Bridge DWG MIT compilato. Nessuna attivazione ODA commerciale.'
    }
} finally { Pop-Location }
