#!/usr/bin/env sh
PROJECT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$PROJECT_DIR/index.html"
elif command -v open >/dev/null 2>&1; then
  open "$PROJECT_DIR/index.html"
else
  printf 'Откройте файл в браузере: %s/index.html\n' "$PROJECT_DIR"
fi
