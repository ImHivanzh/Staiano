#!/usr/bin/env bash
# Compila il modulo e lo copia dove l'app lo serve. Il .wasm sta in Git: per
# compilare l'EXE Rust non serve.
set -e
cd "$(dirname "$0")"
"${CARGO:-$HOME/.cargo/bin/cargo}" build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/staiano_geometry.wasm ../public/wasm/
