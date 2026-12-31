#!/bin/sh
# Installe FS Plus pour l'utilisateur courant (~/.local).
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"

mkdir -p "$HOME/.local/lib/fs-plus" "$HOME/.local/bin" "$HOME/.local/share/applications"
# Ne pas tronquer la bibliothèque si l'application l'utilise encore.
LIB="$HOME/.local/lib/fs-plus/libfsplus.so"
TMP=$(mktemp "$LIB.XXXXXX")
trap 'rm -f "$TMP"' EXIT
cp "$DIR/libfsplus.so" "$TMP"
chmod 644 "$TMP"
mv -f "$TMP" "$LIB"
trap - EXIT
cp "$DIR/fs-plus" "$HOME/.local/bin/fs-plus"
chmod +x "$HOME/.local/bin/fs-plus"
sed "s|__BIN__|$HOME/.local/bin/fs-plus|g" "$DIR/fs-plus.desktop" > "$HOME/.local/share/applications/fs-plus.desktop"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
fi

echo "FS Plus installe ! Lance-le depuis le menu d'applications ou via : ~/.local/bin/fs-plus"
