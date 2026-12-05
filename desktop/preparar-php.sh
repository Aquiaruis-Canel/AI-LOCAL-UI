#!/usr/bin/env bash
# Descarga un PHP 8.3 estático para Linux (static-php-cli, paquete «common»: trae curl, pdo_sqlite, mbstring, openssl,
# dom, fileinfo… ya incluidos) y los certificados raíz de curl.se. Lo deja en desktop/php-linux, que la app empaqueta.
set -euo pipefail
cd "$(dirname "$0")"
DEST=php-linux
case "${ARCH:-$(uname -m)}" in
  x86_64|amd64) ARCH=x86_64 ;;
  aarch64|arm64) ARCH=aarch64 ;;
  *) echo "Arquitectura no soportada: $(uname -m)"; exit 1 ;;
esac
BASE=https://dl.static-php.dev/static-php-cli/common
echo "Buscando la última versión 8.3 de PHP para linux-$ARCH…"
FILE=$(curl -fsSL "$BASE/?format=json" | grep -o "\"name\":\"php-8\.3\.[0-9]*-cli-linux-$ARCH\.tar\.gz\"" \
  | cut -d'"' -f4 | sort -V | tail -n 1)
[ -n "$FILE" ] || { echo "No se encontró PHP 8.3 en $BASE"; exit 1; }
echo "Descargando $FILE"
rm -rf "$DEST"; mkdir -p "$DEST"
curl -fL --progress-bar "$BASE/$FILE" -o "$DEST/php.tar.gz"
tar -xzf "$DEST/php.tar.gz" -C "$DEST"
rm "$DEST/php.tar.gz"
chmod +x "$DEST/php"
echo "Descargando cacert.pem"
curl -fsSL https://curl.se/ca/cacert.pem -o "$DEST/cacert.pem"
# Comprueba que tiene todo lo que usa la app
MISSING=$("$DEST/php" -n -r 'echo implode(",", array_filter(["curl","pdo_sqlite","mbstring","openssl","dom","fileinfo"], fn($e) => !extension_loaded($e)));')
[ -z "$MISSING" ] || { echo "A este PHP le faltan extensiones: $MISSING"; exit 1; }
"$DEST/php" -n -v | head -n 1
echo "PHP listo en desktop/$DEST"
