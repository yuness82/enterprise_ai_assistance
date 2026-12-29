$ErrorActionPreference = "Stop"
Write-Host "=== Preparing 100% Offline Assets Inside Project (Windows) ==="
New-Item -ItemType Directory -Force -Path offline/images,offline/wheels,offline/npm-cache,models/llm,models/embeddings,models/reranker,models/ocr | Out-Null

Write-Host "[1/3] Populating offline npm cache..."
npm ci --cache ./offline/npm-cache --ignore-scripts

Write-Host "[2/3] Downloading Linux x86_64 Python 3.12 wheels via python:3.12-slim..."
docker run --rm -v "${PWD}:/work" -w /work python:3.12-slim `
  pip download --retries 10 --timeout 120 --dest /work/offline/wheels `
  --extra-index-url https://download.pytorch.org/whl/cpu `
  --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu `
  -r services/rag-engine/requirements.txt `
  -r services/document-worker/requirements.txt `
  -r services/embedding-server/requirements.txt `
  -r services/llm-server/requirements.txt

Write-Host "[3/3] Pulling & saving Docker images..."
$imgs = @("nginx:1.27-alpine","node:22-alpine","python:3.12-slim","postgres:16-alpine","redis:7-alpine","qdrant/qdrant:v1.12.1","mongo:7.0")
foreach ($i in $imgs) { docker pull $i }
docker save -o offline/images/base-images.tar $imgs

docker compose build
$appImgs = docker compose config --images
docker save -o offline/images/all-enterprise-images.tar $appImgs
Write-Host "Done! Copy the project directory to your offline server."
