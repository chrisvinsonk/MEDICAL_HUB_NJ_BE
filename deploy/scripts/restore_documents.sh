#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/common.sh"

[[ $# -lt 1 ]] && { echo "Usage: $0 <documents-backup-dir> [--storage-path PATH]"; exit 1; }
BK_DIR="$1"; shift || true
STORAGE_PATH=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --storage-path) STORAGE_PATH="$2"; shift 2;;
    *) die "Unknown arg: $1";;
  esac
done
[[ -d "$BK_DIR" ]] || die "Backup dir not found: $BK_DIR"

ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../env/stack.env}"
load_env "$ENV_FILE"

DB_HOST="${DB_HOST:-${POSTGRES_HOST:-127.0.0.1}}"
DB_PORT="${DB_PORT:-${MH_DB_PORT:-55432}}"
DB_NAME="${DB_NAME:-${POSTGRES_DB:-medical_hub}}"
DB_USER="${DB_USER:-${POSTGRES_USER:-medical_hub}}"
export PGPASSWORD="${DB_PASSWORD:-${POSTGRES_PASSWORD:-}}"

if [[ -f "$BK_DIR/documents-metadata.sql" ]]; then
  require_cmd psql
  log "Restoring document metadata SQL (review/coordinate with DB state before production use)"
  psql -v ON_ERROR_STOP=1 -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -f "$BK_DIR/documents-metadata.sql" || log "WARN: metadata restore reported errors; inspect and reconcile"
fi

STORAGE_PATH="${STORAGE_PATH:-${DOCUMENT_STORAGE_PATH:-${STORAGE_PATH:-$SCRIPT_DIR/../../../MEDICAL_HUB_DOCUMENT_SERVICE/storage}}}"
if [[ -f "$BK_DIR/document-files.tar.gz" ]]; then
  require_cmd tar
  mkdir -p "$STORAGE_PATH"
  log "Extracting document files archive to $STORAGE_PATH"
  tar -xzf "$BK_DIR/document-files.tar.gz" -C "$STORAGE_PATH"
fi

log "Document restore step complete. Verify DB/file references and checksums (see verify_backup_integrity.sh / runbook)."
