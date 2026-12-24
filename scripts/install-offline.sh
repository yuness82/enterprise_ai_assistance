#!/usr/bin/env bash
set -euo pipefail

echo "[1/4] Verifying bundle checksums..."
if [ -f SHA256SUMS ]; then
  sha256sum -c SHA256SUMS
fi

echo "[2/4] Loading Docker images offline..."
docker load -i images/docker-images.tar

echo "[3/4] Preparing environment file..."
if [ ! -f .env ]; then
  cp config/.env.example .env
  echo "Created .env from .env.example. Please update secrets before production use."
fi

echo "[4/4] Validating compose & starting services..."
docker compose -f config/docker-compose.yml config > /dev/null
docker compose -f config/docker-compose.yml up -d
echo "Enterprise Central AI Assistant is starting. Access Admin Setup Wizard on http://localhost/"
