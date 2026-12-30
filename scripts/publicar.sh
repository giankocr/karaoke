#!/bin/bash
# Compila la página y la sube a la rama gh-pages.
set -euo pipefail
cd "$(dirname "$0")/.."
REMOTE=$(git remote get-url origin); NAME=$(git config user.name); EMAIL=$(git config user.email)
rm -rf out && npm run build && touch out/.nojekyll
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
cp -R out/. "$TMP" && cd "$TMP"
git init -q -b gh-pages && git add -A
git -c user.name="$NAME" -c user.email="$EMAIL" commit -qm "Publicar página"
git push -qf "$REMOTE" gh-pages
