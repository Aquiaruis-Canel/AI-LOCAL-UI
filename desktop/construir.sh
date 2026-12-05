#!/usr/bin/env bash
# Crea la versión para Linux: AppImage (un solo archivo) y .tar.gz, en desktop/dist.
# Ejecútalo en Linux (o en WSL / Docker desde Windows: ver construir-linux.bat).
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Falta Node.js. Instala la versión LTS desde https://nodejs.org"; exit 1; }
if [ ! -x php-linux/php ]; then
  echo "=== 1/3 Descargando PHP portátil para Linux ==="
  bash preparar-php.sh
fi
echo "=== 2/3 Instalando Electron (solo la primera vez tarda) ==="
npm install
echo "=== 3/3 Creando AppImage y .tar.gz ==="
npm run dist:linux
echo
echo "Listo. En la carpeta dist tienes:"
ls -1 dist | grep -E '\.(AppImage|tar\.gz)$' | sed 's/^/  - /'
