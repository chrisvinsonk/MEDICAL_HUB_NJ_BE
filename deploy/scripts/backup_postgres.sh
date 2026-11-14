#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"

ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../env/stack.env}"
load_env "$ENV_FILE"

require_cmd pg_dump
require_cmd pg_isready

BACKUP_ROOT="${MH_BACKUP_ROOT:-$SCRIPT_DIR/../backups}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DIR="$BACKUP_ROOT/postgres/$TS"
mkdir -p "$OUT_DIR"

DB_HOST="${DB_HOST:-${POSTGRES_HOST:-127.0.0.1}}"
DB_PORT="${DB_PORT:-${MH_DB_PORT:-55432}}"
DB_NAME="${DB_NAME:-${POSTGRES_DB:-medical_hub}}"
DB_USER="${DB_USER:-${POSTGRES_USER:-medical_hub}}"
export PGPASSWORD="${DB_PASSWORD:-${POSTGRES_PASSWORD:-}}"

log "Checking PostgreSQL readiness ($DB_HOST:$DB_PORT/$DB_NAME)"
pg_isready -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" >/dev/null || die "Database not ready"

log "Creating custom-format dump"
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -Fc -f "$OUT_DIR/${DB_NAME}.dump"

log "Creating plain SQL dump"
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges -f "$OUT_DIR/${DB_NAME}.sql"

log "Writing manifest/checksums"
(
  cd "$OUT_DIR"
  echo "timestamp_utc=$TS"
  echo "database=$DB_NAME"
  echo "host=$DB_HOST"
  echo "port=$DB_PORT"
  echo "format=custom+sql"
) > "$OUT_DIR/manifest.txt"
( cd "$OUT_DIR" && { sha256_file "${DB_NAME}.dump"; sha256_file "${DB_NAME}.sql"; } > "$OUT_DIR/checksums.sha256" 2>/dev/null || true )
# better checksum format
( cd "$OUT_DIR" && printf '%s  %s\n' "$(sha256_file "${DB_NAME}.dump")" "${DB_NAME}.dump" "$(sha256_file "${DB_NAME}.sql")" "${DB_NAME}.sql" > "$OUT_DIR/SHA256SUMS" )

log "Backup completed: $OUT_DIR"

# Retention (simple count-based per backup set dir)
KEEP_DAILY="${BACKUP_KEEP_DAILY:-14}"
if [[ "$KEEP_DAILY" =~ ^[0-9]+$ ]] && [[ "$KEEP_DAILY" -gt 0 ]]; then
  log "Applying retention: keep latest $KEEP_DAILY postgres backup sets"
  ls -1dt "$BACKUP_ROOT/postgres"/* 2>/dev/null | tail -n +$((KEEP_DAILY+1)) | xargs -r rm -rf
fi
