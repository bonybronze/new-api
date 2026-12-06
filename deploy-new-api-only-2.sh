#!/usr/bin/env bash
set -Eeuo pipefail

# 第二组配置（从实际运行的容器中提取）
APP_DIR="${APP_DIR:-/opt/newtoken}"
TAR_FILE="${TAR_FILE:-$APP_DIR/new-api-custom.tar}"
IMAGE_NAME="${IMAGE_NAME:-new-api-custom:latest}"
CONTAINER_NAME="${CONTAINER_NAME:-newapi-vip}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"
NETWORK_NAME="${NETWORK_NAME:-newapi-vip-net}"  # 实际使用的网络

cd "$APP_DIR"

echo "[1/7] Sanity checks"
if [ ! -f "$TAR_FILE" ]; then
  echo "ERROR: image tar not found: $TAR_FILE" >&2
  exit 1
fi

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: runtime environment file not found: $ENV_FILE" >&2
  echo "Create it with the required R2_* variables before deploying." >&2
  exit 1
fi

for required_var in R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY; do
  if ! grep -Eq "^[[:space:]]*${required_var}=.+" "$ENV_FILE"; then
    echo "ERROR: $required_var is missing or empty in $ENV_FILE" >&2
    exit 1
  fi
done

# 检查第二组的MySQL容器（实际名称：newapi-vip-mysql）
if ! docker ps --format '{{.Names}}' | grep -qx 'newapi-vip-mysql'; then
  echo "ERROR: newapi-vip-mysql is not running. Refusing to deploy newapi-vip." >&2
  exit 1
fi

if ! docker network inspect "$NETWORK_NAME" >/dev/null 2>&1; then
  echo "ERROR: docker network not found: $NETWORK_NAME" >&2
  exit 1
fi

echo "[2/7] Load image from tar"
docker load -i "$TAR_FILE"

echo "[3/7] Record old newapi-vip image"
OLD_IMAGE=""
if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER_NAME"; then
  OLD_IMAGE="$(docker inspect "$CONTAINER_NAME" --format '{{.Config.Image}}' || true)"
  echo "Old image: ${OLD_IMAGE:-unknown}"
else
  echo "Old container does not exist"
fi

echo "[4/7] Stop old newapi-vip only"
if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER_NAME"; then
  docker stop "$CONTAINER_NAME" >/dev/null
  docker rm "$CONTAINER_NAME" >/dev/null
fi

echo "[5/7] Start new newapi-vip container"
docker run -d \
  --name "$CONTAINER_NAME" \
  --restart always \
  --network "$NETWORK_NAME" \
  --env-file "$ENV_FILE" \
  -p 3001:3000 \
  -e TZ=Asia/Shanghai \
  -e 'SQL_DSN=oneapi:Laky_373155210@tcp(newapi-vip-mysql:3306)/oneapi' \
  "$IMAGE_NAME" >/dev/null

echo "[6/7] Show status"
docker ps --filter "name=^/${CONTAINER_NAME}$"
docker exec "$CONTAINER_NAME" sh -c 'test -n "$R2_ACCESS_KEY_ID" && test -n "$R2_SECRET_ACCESS_KEY"' \
  && echo "R2 runtime configuration: OK"

echo "[7/7] Recent logs"
docker logs --tail 80 "$CONTAINER_NAME"

echo "Done. Database container newapi-vip-mysql was not modified."
if [ -n "$OLD_IMAGE" ]; then
  echo "Rollback image, if needed: $OLD_IMAGE"
fi
