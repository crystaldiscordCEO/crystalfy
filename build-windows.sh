#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
target=x86_64-pc-windows-gnu
out="$PWD/target/$target/release"
cargo build --release -p crystalfy --features tauri/custom-protocol --target "$target"
export CRYSTALFY_LOADER="$out/WebView2Loader.dll"
CRYSTALFY_PAYLOAD="$out/crystalfy.exe" cargo build --release -p crystalfy-setup --features tauri/custom-protocol --target "$target"
CRYSTALFY_SETUP="$out/crystalfy-setup.exe" cargo build --release -p crystalfy-bootstrap --target "$target"
mkdir -p dist
cp "$out/crystalfy-bootstrap.exe" dist/Crystalfy-Setup.exe
ls -la dist
