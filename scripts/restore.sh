#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:?Usage: ./restore.sh <backup-dir>}"

if [ -f "$BACKUP_DIR/postgres.sql" ]; then
  echo "Restoring PostgreSQL from $BACKUP_DIR/postgres.sql..."
  cat "$BACKUP_DIR/postgres.sql" | docker exec -i ai-postgres psql -U "${INTERNAL_DB_USER:-ai_admin}" "${INTERNAL_DB_NAME:-ai_assistant}"
fi

if [ -f "$BACKUP_DIR/mongodb_conversations.archive" ]; then
  echo "Restoring MongoDB conversations from $BACKUP_DIR/mongodb_conversations.archive..."
  cat "$BACKUP_DIR/mongodb_conversations.archive" | docker exec -i ai-mongodb mongorestore \
    --username="${MONGODB_USER:-ai_mongo_admin}" \
    --password="${MONGODB_PASSWORD:-CHANGE_ME_MONGO_PASSWORD}" \
    --authenticationDatabase=admin \
    --drop \
    --archive
fi

echo "Restore completed."
