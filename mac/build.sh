#!/bin/sh
# Construit FS Plus pour macOS : fsplus.dylib, le lanceur et FS Plus.app (dans dist/).
# À lancer sur un Mac avec Rust (cibles wasm32-unknown-unknown, aarch64-apple-darwin,
# x86_64-apple-darwin), wasm-bindgen-cli 0.2.100, Node.js et les outils Xcode.
set -eu
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' loader/Cargo.toml | head -n 1)"
MAC_VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' mac/Cargo.toml | head -n 1)"
if [ "$VERSION" != "$MAC_VERSION" ]; then
  echo "ECHEC : la version de mac/Cargo.toml ($MAC_VERSION) differe de loader/Cargo.toml ($VERSION)"
  exit 1
fi
BUILD="${VERSION%%-*}"
OUT="$ROOT/dist/mac"
APP="$OUT/FS Plus.app"

# 1. Page (WebAssembly converti en JavaScript), comme sous Windows.
cargo build --manifest-path glass/Cargo.toml --target wasm32-unknown-unknown --release
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
fi
mkdir -p glass/pkg
node tools/convert.mjs strip glass/target/wasm32-unknown-unknown/release/glass.wasm glass/pkg/glass.raw.wasm
wasm-bindgen --target no-modules --no-typescript --out-dir glass/pkg --out-name glass glass/pkg/glass.raw.wasm
node tools/convert.mjs js glass/pkg/glass_bg.wasm glass/pkg/glass_module.js

# 2. Addon universel (Apple Silicon et Intel), signé ad-hoc comme dyld l'exige sur arm64.
for target in aarch64-apple-darwin x86_64-apple-darwin; do
  cargo build --manifest-path mac/Cargo.toml --release --target "$target"
done
mkdir -p "$OUT" dist
lipo -create \
  mac/target/aarch64-apple-darwin/release/libfsplus.dylib \
  mac/target/x86_64-apple-darwin/release/libfsplus.dylib \
  -output "$OUT/fsplus.dylib"
codesign --force --sign - "$OUT/fsplus.dylib"
cp "$OUT/fsplus.dylib" dist/fsplus.dylib

# 3. Lanceur universel.
mkdir -p "$OUT/launcher"
clang -arch arm64 -arch x86_64 -O2 -Wall -Wextra -o "$OUT/launcher/launcher" mac/launcher/launcher.c
codesign --force --sign - "$OUT/launcher/launcher"

# 4. Application FS Plus.app.
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
sed -e "s/__VERSION__/$VERSION/g" -e "s/__BUILD__/$BUILD/g" \
  "mac/pack/FS Plus.app/Contents/Info.plist" > "$APP/Contents/Info.plist"
cp "mac/pack/FS Plus.app/Contents/MacOS/fsplus" "$APP/Contents/MacOS/fsplus"
chmod +x "$APP/Contents/MacOS/fsplus"
cp "$OUT/fsplus.dylib" "$APP/Contents/Resources/fsplus.dylib"
cp "$OUT/launcher/launcher" "$APP/Contents/Resources/launcher"
chmod +x "$APP/Contents/Resources/launcher"

# Signature (Developer ID + notarisation si les variables Apple sont definies, sinon ad-hoc).
xattr -cr "$APP" 2>/dev/null || true
if [ -n "${APPLE_SIGN_IDENTITY:-}" ]; then
  codesign --force --options runtime --timestamp --sign "$APPLE_SIGN_IDENTITY" "$APP/Contents/Resources/fsplus.dylib"
  codesign --force --options runtime --timestamp --sign "$APPLE_SIGN_IDENTITY" "$APP/Contents/Resources/launcher"
  codesign --force --deep --options runtime --timestamp --sign "$APPLE_SIGN_IDENTITY" "$APP"
else
  if ! codesign --force --deep --sign - "$APP" 2>/dev/null; then
    echo "note : FS Plus.app reste en signature ad-hoc (sans certificat Apple Developer ID)"
  fi
fi

# 5. Image disque.
STAGE="$OUT/dmg"
DMG="$OUT/FS-Plus-macOS.dmg"
rm -rf "$STAGE" "$DMG"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/"
cp mac/pack/README.txt "$STAGE/LISEZ-MOI.txt"
ln -s /Applications "$STAGE/Applications"
xattr -cr "$STAGE" 2>/dev/null || true
hdiutil create -volname "FS Plus" -srcfolder "$STAGE" -ov -format UDZO "$DMG"
rm -rf "$STAGE"

if [ -n "${APPLE_SIGN_IDENTITY:-}" ]; then
  codesign --force --timestamp --sign "$APPLE_SIGN_IDENTITY" "$DMG"
  if [ -n "${APPLE_ID:-}" ] && [ -n "${APPLE_TEAM_ID:-}" ] && [ -n "${APPLE_APP_PASSWORD:-}" ]; then
    xcrun notarytool submit "$DMG" \
      --apple-id "$APPLE_ID" \
      --team-id "$APPLE_TEAM_ID" \
      --password "$APPLE_APP_PASSWORD" \
      --wait
    xcrun stapler staple "$DMG"
  fi
fi

echo "version $VERSION prete : dist/fsplus.dylib et dist/mac/FS-Plus-macOS.dmg"
