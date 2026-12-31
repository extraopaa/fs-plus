#!/bin/sh
# Desinstalle FS Plus pour l'utilisateur courant.
set -eu
rm -rf "$HOME/.local/lib/fs-plus"
rm -f "$HOME/.local/bin/fs-plus" "$HOME/.local/share/applications/fs-plus.desktop"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
fi
echo "FS Plus desinstalle."
