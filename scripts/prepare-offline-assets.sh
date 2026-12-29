#!/usr/bin/env bash
set -euo pipefail

echo "=== Preparing 100% Offline Assets Inside Project ==="
mkdir -p offline/images offline/wheels offline/npm-cache models/llm models/embeddings models/reranker models/ocr

echo "[1/4] Populating offline npm cache..."
npm ci --cache ./offline/npm-cache --ignore-scripts

echo "[2/4] Downloading Linux x86_64 Python 3.12 wheels..."
python3 -m pip download --retries 10 --timeout 120 --dest offline/wheels \
  --extra-index-url https://download.pytorch.org/whl/cpu \
  --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu \
  -r services/rag-engine/requirements.txt \
  -r services/document-worker/requirements.txt \
  -r services/embedding-server/requirements.txt \
  -r services/llm-server/requirements.txt || true

echo "[3/4] Pulling & saving base + infrastructure Docker images..."
BASE_IMAGES=(
  "nginx:1.27-alpine"
  "node:22-alpine"
  "python:3.12-slim"
  "postgres:16-alpine"
  "redis:7-alpine"
  "qdrant/qdrant:v1.12.1"
  "mongo:7.0"
)
for img in "${BASE_IMAGES[@]}"; do
  docker pull "$img"
done
docker save -o offline/images/base-images.tar "${BASE_IMAGES[@]}"

echo "[4/4] Building & saving all application Docker images..."
docker compose build
APP_IMAGES=$(docker compose config --images)
docker save -o offline/images/all-enterprise-images.tar $APP_IMAGES

echo "Generating SHA256SUMS..."
(cd offline && find . -type f ! -name "SHA256SUMS" -exec sha256sum {} + > SHA256SUMS)
echo "Done! Copy the entire project directory to the offline server and run ./scripts/install-offline.sh"
