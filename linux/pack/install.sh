#!/bin/sh
# Installe FS Plus pour l'utilisateur courant (~/.local).
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"

mkdir -p "$HOME/.local/lib/fs-plus" "$HOME/.local/bin" "$HOME/.local/share/applications"
cp "$DIR/libfsplus.so" "$HOME/.local/lib/fs-plus/libfsplus.so"
cp "$DIR/fs-plus" "$HOME/.local/bin/fs-plus"
chmod +x "$HOME/.local/bin/fs-plus"
sed "s|__BIN__|$HOME/.local/bin/fs-plus|g" "$DIR/fs-plus.desktop" > "$HOME/.local/share/applications/fs-plus.desktop"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
fi

echo "FS Plus v1.1.0 installe ! Lance-le depuis le menu d'applications ou via : ~/.local/bin/fs-plus"
