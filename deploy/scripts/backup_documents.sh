#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/common.sh"

ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../env/stack.env}"
load_env "$ENV_FILE"
require_cmd tar
require_cmd pg_dump

BACKUP_ROOT="${MH_BACKUP_ROOT:-$SCRIPT_DIR/../backups}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DIR="$BACKUP_ROOT/documents/$TS"
mkdir -p "$OUT_DIR"

DB_HOST="${DB_HOST:-${POSTGRES_HOST:-127.0.0.1}}"
DB_PORT="${DB_PORT:-${MH_DB_PORT:-55432}}"
DB_NAME="${DB_NAME:-${POSTGRES_DB:-medical_hub}}"
DB_USER="${DB_USER:-${POSTGRES_USER:-medical_hub}}"
export PGPASSWORD="${DB_PASSWORD:-${POSTGRES_PASSWORD:-}}"

# Metadata tables (document service schema objects)
log "Dumping document metadata tables"
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
  -t documents -t document_versions -t document_links -t document_events -t schema_migrations \
  --no-owner --no-privileges -f "$OUT_DIR/documents-metadata.sql" || log "WARN: metadata dump failed or tables missing"

# Storage files: prefer explicit STORAGE_PATH, else local service storage
STORAGE_PATH="${DOCUMENT_STORAGE_PATH:-${STORAGE_PATH:-$SCRIPT_DIR/../../../MEDICAL_HUB_DOCUMENT_SERVICE/storage}}"
if [[ -d "$STORAGE_PATH/documents" ]]; then
  log "Archiving document files from $STORAGE_PATH/documents"
  tar -czf "$OUT_DIR/document-files.tar.gz" -C "$STORAGE_PATH" documents
  log "Generating file checksum manifest"
  (cd "$STORAGE_PATH/documents" && find . -type f -print0 | sort -z | while IFS= read -r -d '' f; do printf '%s  %s\n' "$(sha256_file "$f")" "${f#./}"; done) > "$OUT_DIR/document-files.sha256" || true
elif [[ -d "$STORAGE_PATH" ]]; then
  log "Archiving storage directory $STORAGE_PATH"
  tar -czf "$OUT_DIR/document-files.tar.gz" -C "$(dirname "$STORAGE_PATH")" "$(basename "$STORAGE_PATH")"
else
  log "WARN: storage path not found ($STORAGE_PATH); metadata-only backup created"
fi

( cd "$OUT_DIR" && printf '%s  %s\n' "$(sha256_file documents-metadata.sql 2>/dev/null || echo NA)" "documents-metadata.sql" > SHA256SUMS.meta || true )
[[ -f "$OUT_DIR/document-files.tar.gz" ]] && ( cd "$OUT_DIR" && printf '%s  %s\n' "$(sha256_file document-files.tar.gz)" "document-files.tar.gz" >> SHA256SUMS.meta )

log "Document backup completed: $OUT_DIR"
KEEP_DAILY="${BACKUP_KEEP_DAILY:-14}"
if [[ "$KEEP_DAILY" =~ ^[0-9]+$ ]] && [[ "$KEEP_DAILY" -gt 0 ]]; then
  ls -1dt "$BACKUP_ROOT/documents"/* 2>/dev/null | tail -n +$((KEEP_DAILY+1)) | xargs -r rm -rf
fi
