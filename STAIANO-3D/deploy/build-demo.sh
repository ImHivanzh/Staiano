#!/usr/bin/env bash
# Equivalente di build-demo.ps1: demo su chiavetta USB dalla versione corrente.
#   deploy/build-demo.sh [progetto.hvacproj] [senzaprofilo]
set -euo pipefail

project=tmp/celentano-live.hvacproj
skip_profile=0
for a in "$@"; do
  if [ "$a" = senzaprofilo ]; then skip_profile=1; else project="$a"; fi
done
expected_node=v24.22.3

cd "$(dirname "${BASH_SOURCE[0]}")/.."
step() { printf '\n== %s ==\n' "$1"; }
fail() { printf '\nERRORE: %s\n' "$1" >&2; exit 1; }

command -v node >/dev/null || fail 'Node.js non trovato nel PATH.'
command -v git >/dev/null || fail 'Git non trovato nel PATH.'
echo "Staiano HVAC - demo per chiavetta USB"; echo "Cartella: $PWD"

step 'Versione di Node'
version="$(node -v)"
[ "$version" = "$expected_node" ] || fail "serve Node $expected_node (trovato $version)."
echo "$version ok"

step 'Versione del codice'
head_rev="$(git rev-parse --short HEAD)"
dirty="$(git status --porcelain | wc -l)"
if [ "$dirty" -gt 0 ]; then echo "revisione $head_rev con $dirty modifiche non committate"; else echo "revisione $head_rev pulita"; fi

[ -e "$project" ] || fail "progetto non trovato: $project"

step 'EXE demo'
STAIANO_BUILD_DIR=.next-demo node scripts/build-executable.mjs --demo

step 'Segreto di accesso'
node scripts/build-demo-usb.mjs --auth-only

if [ "$skip_profile" = 1 ]; then
  step 'Profilo Edge'; echo 'saltato (senzaprofilo): il progetto si apre da File > Apri progetto'
else
  step 'Profilo Edge con il progetto'
  node scripts/demo-profile.mjs create --project "$project"
fi

step 'Cartella USB'
args=(scripts/build-demo-usb.mjs --project "$project")
[ "$skip_profile" = 1 ] || args+=(--profile tmp/edge-demo-profile)
node "${args[@]}"

echo; echo 'Demo pronta.'
echo "  cartella:  $PWD/dist-demo/usb ($(du -sm dist-demo/usb | cut -f1) MB)"
echo '  copiare TUTTA la cartella sulla chiavetta e provarla su un PC diverso.'
