#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./backups/$(date +%Y%m%d_%H%M%S)}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
mkdir -p "$BACKUP_DIR"

echo "[1/4] Backing up PostgreSQL operational database..."
docker exec ai-postgres pg_dump -U "${INTERNAL_DB_USER:-ai_admin}" "${INTERNAL_DB_NAME:-ai_assistant}" > "$BACKUP_DIR/postgres.sql"

echo "[2/4] Backing up MongoDB conversations database..."
docker exec ai-mongodb mongodump \
  --username="${MONGODB_USER:-ai_mongo_admin}" \
  --password="${MONGODB_PASSWORD:-CHANGE_ME_MONGO_PASSWORD}" \
  --authenticationDatabase=admin \
  --db="${MONGODB_DB:-ai_conversations}" \
  --archive > "$BACKUP_DIR/mongodb_conversations.archive"

echo "[3/4] Backing up Qdrant snapshot..."
curl -s -X POST "http://localhost:6333/collections/enterprise_docs/snapshots" > "$BACKUP_DIR/qdrant_snapshot.json" || true

cp .env "$BACKUP_DIR/.env.bak" 2>/dev/null || true

echo "[4/4] Applying backup retention policy (${BACKUP_RETENTION_DAYS} days)..."
find ./backups -mindepth 1 -maxdepth 1 -type d -mtime +"${BACKUP_RETENTION_DAYS}" -exec rm -rf {} + 2>/dev/null || true

echo "Backup completed at $BACKUP_DIR"
