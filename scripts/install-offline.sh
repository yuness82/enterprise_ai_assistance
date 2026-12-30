#!/usr/bin/env bash
set -euo pipefail

echo "=== Enterprise Central AI Assistant — 100% Offline Installation ==="

if [ -f offline/SHA256SUMS ]; then
  echo "[1/4] Verifying offline checksums..."
  (cd offline && sha256sum -c SHA256SUMS)
fi

echo "[2/4] Loading Docker images from offline/images/..."
if [ -f offline/images/all-enterprise-images.tar ]; then
  docker load -i offline/images/all-enterprise-images.tar
elif [ -f offline/images/base-images.tar ]; then
  docker load -i offline/images/base-images.tar
  echo "Base images loaded. Building application images offline using offline/npm-cache & offline/wheels..."
  docker compose build --no-cache
elif [ -f images/docker-images.tar ]; then
  docker load -i images/docker-images.tar
else
  echo "ERROR: No Docker image archive found in offline/images/."
  exit 1
fi

echo "[3/4] Preparing .env configuration..."
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example — please update secrets before production use."
fi

echo "[4/4] Validating Docker Compose & starting services..."
docker compose config > /dev/null
docker compose up -d --pull never --no-build || docker compose up -d --pull never

echo "Installation complete! Open http://localhost/ to run the Persian Initial Setup Wizard."
