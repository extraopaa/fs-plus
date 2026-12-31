#!/bin/sh
# Construit FS Plus pour Linux : libfsplus.so et l'archive FS-Plus-Linux-x86_64.tar.gz (dans dist/linux/).
set -eu
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' loader/Cargo.toml | head -n 1)"
LINUX_VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' linux/Cargo.toml | head -n 1)"
if [ "$VERSION" != "$LINUX_VERSION" ]; then
  echo "ECHEC : la version de linux/Cargo.toml ($LINUX_VERSION) differe de loader/Cargo.toml ($VERSION)"
  exit 1
fi

ARCH="$(uname -m)"
OUT="$ROOT/dist/linux"
STAGE="$OUT/FS-Plus-Linux-$VERSION-$ARCH"

# 1. Page (WebAssembly converti en JavaScript), comme sous Windows et macOS.
cargo build --manifest-path glass/Cargo.toml --target wasm32-unknown-unknown --release
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
fi
mkdir -p glass/pkg
node tools/convert.mjs strip glass/target/wasm32-unknown-unknown/release/glass.wasm glass/pkg/glass.raw.wasm
wasm-bindgen --target no-modules --no-typescript --out-dir glass/pkg --out-name glass glass/pkg/glass.raw.wasm
node tools/convert.mjs js glass/pkg/glass_bg.wasm glass/pkg/glass_module.js

# 2. Addon Linux (libfsplus.so).
cargo build --manifest-path linux/Cargo.toml --release
mkdir -p "$OUT" dist
cp linux/target/release/libfsplus.so "$OUT/libfsplus.so"
cp linux/target/release/libfsplus.so dist/libfsplus.so

# 3. Archive prête à installer.
rm -rf "$STAGE" "$OUT/FS-Plus-Linux-$ARCH.tar.gz"
mkdir -p "$STAGE"
cp "$OUT/libfsplus.so" "$STAGE/libfsplus.so"
cp linux/pack/fs-plus "$STAGE/fs-plus"
cp linux/pack/install.sh "$STAGE/install.sh"
cp linux/pack/uninstall.sh "$STAGE/uninstall.sh"
cp linux/pack/fs-plus.desktop "$STAGE/fs-plus.desktop"
cp linux/pack/README.txt "$STAGE/LISEZ-MOI.txt"
chmod +x "$STAGE/fs-plus" "$STAGE/install.sh" "$STAGE/uninstall.sh"
tar -C "$OUT" -czf "$OUT/FS-Plus-Linux-$ARCH.tar.gz" "FS-Plus-Linux-$VERSION-$ARCH"
rm -rf "$STAGE"

echo "version $VERSION prete : dist/libfsplus.so et dist/linux/FS-Plus-Linux-$ARCH.tar.gz"
