# bash rust/run-negotiate.sh [file.hvacproj ...]   (DETAILS=1 per i messaggi)
set -e
~/.cargo/bin/cargo.exe build --release --target wasm32-unknown-unknown --manifest-path rust/Cargo.toml 2>&1 | grep -v Compiling | tail -20
npx esbuild rust/bench-negotiate.ts --bundle --platform=node --packages=external --log-level=warning --outfile=tmp/bench-negotiate.cjs
node tmp/bench-negotiate.cjs "$@"
