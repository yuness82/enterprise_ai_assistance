# Deployment Validation (`195.254.165.107`)

- **Core Deployed Services (4 GB VPS):** `ai-api` (port 4010), `ai-admin` (nginx static via `https://aanet.ir/ai-admin/`), `traffic-backend`, `traffic-frontend` (`https://aanet.ir/`), `traffic-oauth`, `postgres18`, `traffic-redis`.
- **Full AI Stack (`qdrant`, `rag-engine`, `document-worker`, `embedding-server`, `llm-server`):** Configured in `docker-compose.yml` for air-gapped 64 GB RAM servers; not active on the 3.8 GiB VPS.
- **Health & Smoke Checks:** Verified after deployment via `curl -I https://aanet.ir/ai-admin/` (`HTTP/1.1 200 OK`) and `curl -s https://aanet.ir/api/v1/health`.
