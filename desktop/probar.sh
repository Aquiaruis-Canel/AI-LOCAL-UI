#!/usr/bin/env bash
# Abre la app sin empaquetar (para probar cambios). Usa el PHP de php-linux o, si no está, el del sistema.
set -euo pipefail
cd "$(dirname "$0")"
[ -x php-linux/php ] || command -v php >/dev/null || bash preparar-php.sh
[ -d node_modules/electron ] || npm install
npm start
