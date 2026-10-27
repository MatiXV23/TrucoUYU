#!/usr/bin/env bash
# Construye la imagen en esta máquina, la carga en el servidor por SSH y reinicia el stack.
# En el servidor solo quedan docker-compose.yml y .env (en ~/truco).
#
#   scripts/deploy.sh
#
# Se puede cambiar el destino con variables de entorno:
#   DEPLOY_HOST=mati@186.52.253.133  DEPLOY_PORT=6000  DEPLOY_KEY=~/.ssh/ubuntu-server.pem  DEPLOY_DIR=truco
set -euo pipefail

HOST="${DEPLOY_HOST:-mati@186.52.253.133}"
PORT="${DEPLOY_PORT:-6000}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/ubuntu-server.pem}"
DIR="${DEPLOY_DIR:-truco}"
IMAGE="truco-uyu:latest"
PLATFORM="${DEPLOY_PLATFORM:-linux/amd64}"

cd "$(dirname "$0")/.."
ssh_() { ssh -i "$KEY" -p "$PORT" -o BatchMode=yes "$HOST" "$@"; }

if ! docker info >/dev/null 2>&1; then
  echo "✗ Docker no está corriendo en esta compu: abrí Docker Desktop y probá de nuevo." >&2
  exit 1
fi

echo "→ Construyendo $IMAGE para $PLATFORM"
docker build --platform "$PLATFORM" -t "$IMAGE" .

echo "→ Cargando la imagen en $HOST"
docker save "$IMAGE" | gzip | ssh_ 'gunzip | docker load'

echo "→ Subiendo docker-compose.yml"
ssh_ "mkdir -p ~/$DIR"
scp -i "$KEY" -P "$PORT" -o BatchMode=yes -q docker-compose.yml "$HOST:$DIR/docker-compose.yml"
# El .env del servidor no se pisa: solo se crea la primera vez a partir del ejemplo.
ssh_ "test -f ~/$DIR/.env" || scp -i "$KEY" -P "$PORT" -o BatchMode=yes -q .env.example "$HOST:$DIR/.env"

echo "→ Levantando el stack"
ssh_ "cd ~/$DIR && docker compose up -d --remove-orphans"

echo "→ Esperando el chequeo de salud"
for _ in $(seq 1 30); do
  status=$(ssh_ "docker inspect -f '{{.State.Health.Status}}' truco" 2>/dev/null || true)
  if [ "$status" = healthy ]; then
    echo "✓ Listo: https://truco.mperezfrontan.com"
    exit 0
  fi
  sleep 2
done
echo "✗ El contenedor no quedó sano. Logs:" >&2
ssh_ "docker logs --tail 50 truco" >&2
exit 1
