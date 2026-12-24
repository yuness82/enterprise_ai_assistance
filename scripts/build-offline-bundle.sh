#!/usr/bin/env bash
set -euo pipefail

OUT_DIR="${1:-./offline-bundle}"
mkdir -p "$OUT_DIR/images" "$OUT_DIR/models" "$OUT_DIR/config"

echo "[1/4] Building all Docker images locally..."
docker compose build

echo "[2/4] Exporting Docker images to $OUT_DIR/images/docker-images.tar..."
IMAGES=$(docker compose config --images)
docker save -o "$OUT_DIR/images/docker-images.tar" $IMAGES

echo "[3/4] Copying compose, nginx, models, and scripts..."
cp docker-compose.yml .env.example "$OUT_DIR/config/"
cp -r infrastructure "$OUT_DIR/"
cp -r scripts "$OUT_DIR/"
if [ -d "./models" ]; then
  cp -r ./models/* "$OUT_DIR/models/" 2>/dev/null || true
fi

echo "[4/4] Generating SHA-256 checksums..."
(cd "$OUT_DIR" && find . -type f ! -name "SHA256SUMS" -exec sha256sum {} + > SHA256SUMS)
echo "Offline bundle ready at $OUT_DIR"
