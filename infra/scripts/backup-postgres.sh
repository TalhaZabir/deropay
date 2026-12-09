#!/usr/bin/env bash
set -euo pipefail

CONTAINER_NAME="${1:-deropay-postgres}"
DB_USER="${2:-deropay}"
DB_NAME="${3:-deropay_db}"
OUTPUT_DIR="${4:-./backups}"

mkdir -p "$OUTPUT_DIR"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${OUTPUT_DIR}/deropay_${DB_NAME}_${TIMESTAMP}.sql.gz"

docker exec "$CONTAINER_NAME" pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists | gzip > "$OUT_FILE"
echo "Backup created: $OUT_FILE"
