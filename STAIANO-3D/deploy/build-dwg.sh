#!/usr/bin/env bash
# Equivalente Linux/macOS di build-dwg.ps1: compila i bridge DWG e SketchUp in native/runtime.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export DOTNET_CLI_HOME="$root/.cache/dotnet"
export NUGET_PACKAGES="$root/.cache/nuget"
export NUGET_SCRATCH="$root/.cache/nuget-scratch"
export TMPDIR="$root/.cache/build-temp"
export DOTNET_CLI_TELEMETRY_OPTOUT=1
export DOTNET_GENERATE_ASPNET_CERTIFICATE=false
mkdir -p "$TMPDIR"

dotnet_bin="$root/.cache/dotnet-sdk/dotnet"
[ -x "$dotnet_bin" ] || dotnet_bin="$(command -v dotnet || true)"
[ -n "$dotnet_bin" ] || { echo "dotnet non trovato (serve SDK 8+)." >&2; exit 1; }

cd "$root"
native=native
stamp_file=.cache/build-dwg.stamp
# Stamp sugli input (come nella versione PowerShell): se invariato e output presenti, niente restore/publish.
stamp_text="$(find "$native" -type f \( -name '*.cs' -o -name '*.csproj' -o -name 'Directory.Build.*' -o -name packages.lock.json \) \
  -not -path '*/obj/*' -not -path '*/bin/*' | LC_ALL=C sort | while read -r f; do echo "$f $(sha256sum "$f" | cut -d' ' -f1)"; done)"

# L'apphost ha estensione .exe solo su Windows.
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) ext=.exe ;; *) ext= ;; esac
present=1
for o in DwgBridge$ext DwgBridge.dll DwgBridge.deps.json DwgBridge.runtimeconfig.json ACadSharp.dll \
         SketchUpBridge$ext SketchUpBridge.dll SketchUpBridge.deps.json SketchUpBridge.runtimeconfig.json ACadSharp-MIT.txt; do
  [ -e "$native/runtime/$o" ] || present=0
done

if [ "$present" = 1 ] && [ -f "$stamp_file" ] && [ "$(cat "$stamp_file")" = "$stamp_text" ]; then
  echo 'Bridge DWG invariati (stamp combacia): restore e publish saltati.'
  exit 0
fi

src=https://api.nuget.org/v3/index.json
"$dotnet_bin" restore native/DwgBridge/DwgBridge.csproj --locked-mode --source "$src" --nologo || { echo 'Restore del lettore DWG non riuscito.' >&2; exit 1; }
"$dotnet_bin" restore native/SketchUpBridge/SketchUpBridge.csproj --source "$src" --nologo || { echo 'Restore del bridge SketchUp non riuscito.' >&2; exit 1; }
"$dotnet_bin" publish native/DwgBridge/DwgBridge.csproj -c Release -o native/runtime --no-restore --nologo -p:ContinuousIntegrationBuild=true || { echo 'Build del lettore DWG non riuscita.' >&2; exit 1; }
"$dotnet_bin" publish native/SketchUpBridge/SketchUpBridge.csproj -c Release -o native/runtime --no-restore --nologo -p:ContinuousIntegrationBuild=true || { echo 'Build del bridge SketchUp non riuscita.' >&2; exit 1; }
cp native/notices/ACadSharp-MIT.txt native/runtime/ACadSharp-MIT.txt
printf '%s' "$stamp_text" > "$stamp_file"
echo 'Bridge DWG MIT compilato. Nessuna attivazione ODA commerciale.'
