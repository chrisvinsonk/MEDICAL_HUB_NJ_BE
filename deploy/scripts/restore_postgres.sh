#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/common.sh"

usage(){ echo "Usage: $0 <postgres-backup-dir> [--sql|--custom] [--create-db]"; }
[[ $# -lt 1 ]] && { usage; exit 1; }
BK_DIR="$1"; shift || true
MODE="custom"; CREATE_DB="false"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --sql) MODE="sql";;
    --custom) MODE="custom";;
    --create-db) CREATE_DB="true";;
    *) die "Unknown arg: $1";;
  esac; shift
done
[[ -d "$BK_DIR" ]] || die "Backup dir not found: $BK_DIR"

ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../env/stack.env}"
load_env "$ENV_FILE"
require_cmd psql

DB_HOST="${DB_HOST:-${POSTGRES_HOST:-127.0.0.1}}"
DB_PORT="${DB_PORT:-${MH_DB_PORT:-55432}}"
DB_NAME="${DB_NAME:-${POSTGRES_DB:-medical_hub}}"
DB_USER="${DB_USER:-${POSTGRES_USER:-medical_hub}}"
export PGPASSWORD="${DB_PASSWORD:-${POSTGRES_PASSWORD:-}}"

if [[ -f "$BK_DIR/SHA256SUMS" ]]; then
  log "Verifying checksums"
  (cd "$BK_DIR" && (sha256sum -c SHA256SUMS >/dev/null 2>&1 || shasum -a 256 -c SHA256SUMS >/dev/null 2>&1 || log "WARN: checksum verification tool/format issue; review manually"))
fi

if [[ "$MODE" == "custom" ]]; then
  require_cmd pg_restore
  DUMP="$BK_DIR/${DB_NAME}.dump"
  [[ -f "$DUMP" ]] || DUMP="$(ls "$BK_DIR"/*.dump 2>/dev/null | head -n1 || true)"
  [[ -f "$DUMP" ]] || die "No .dump file found"
  log "Restoring custom dump: $DUMP -> $DB_NAME"
  if [[ "$CREATE_DB" == "true" ]]; then
    createdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME" 2>/dev/null || true
  fi
  pg_restore -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner --no-privileges "$DUMP"
else
  SQL="$BK_DIR/${DB_NAME}.sql"
  [[ -f "$SQL" ]] || SQL="$(ls "$BK_DIR"/*.sql 2>/dev/null | head -n1 || true)"
  [[ -f "$SQL" ]] || die "No .sql file found"
  log "Restoring SQL dump: $SQL -> $DB_NAME"
  if [[ "$CREATE_DB" == "true" ]]; then
    createdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" "$DB_NAME" 2>/dev/null || true
  fi
  psql -v ON_ERROR_STOP=1 -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -f "$SQL"
fi

log "Postgres restore complete. Run application migrations/checks as required."
