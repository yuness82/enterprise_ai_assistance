$ErrorActionPreference = "Stop"
Write-Host "=== Enterprise Central AI Assistant — 100% Offline Installation (Windows) ==="

if (Test-Path "offline/images/all-enterprise-images.tar") {
  Write-Host "[1/3] Loading all application Docker images..."
  docker load -i offline/images/all-enterprise-images.tar
} elseif (Test-Path "offline/images/base-images.tar") {
  Write-Host "[1/3] Loading base Docker images and building offline..."
  docker load -i offline/images/base-images.tar
  docker compose build
} else {
  throw "No Docker image archive found in offline/images/."
}

if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
  Write-Host "[2/3] Created .env from .env.example. Please update secrets."
}

Write-Host "[3/3] Starting Docker Compose..."
docker compose up -d
Write-Host "Done! Open http://localhost/ in your browser."
