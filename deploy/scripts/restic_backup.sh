#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/common.sh"

# Wrapper for encrypted, versioned, off-host backups via restic (when configured).
# Requires: restic installed, RESTIC_REPOSITORY and RESTIC_PASSWORD/RESTIC_PASSWORD_FILE set.
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../env/stack.env}"
load_env "$ENV_FILE"
require_cmd restic

: "${RESTIC_REPOSITORY:?RESTIC_REPOSITORY not set}"
if [[ -z "${RESTIC_PASSWORD:-}" && -z "${RESTIC_PASSWORD_FILE:-}" ]]; then
  die "Set RESTIC_PASSWORD or RESTIC_PASSWORD_FILE"
fi

BACKUP_ROOT="${MH_BACKUP_ROOT:-$SCRIPT_DIR/../backups}"
ACTION="${1:-backup}" # backup|snapshots|check|forget-prune
shift || true

case "$ACTION" in
  backup)
    # Ensure local backup artifacts exist first (DB + docs)
    "$SCRIPT_DIR/backup_postgres.sh"
    "$SCRIPT_DIR/backup_documents.sh"
    log "Running restic backup of $BACKUP_ROOT"
    restic backup "$BACKUP_ROOT" --tag medical-hub --tag backup-artifacts "$@"
    log "Restic backup complete"
    ;;
  snapshots)
    restic snapshots "$@"
    ;;
  check)
    restic check "$@"
    ;;
  forget-prune)
    restic forget --prune \
      --keep-daily "${BACKUP_KEEP_DAILY:-14}" \
      --keep-weekly "${BACKUP_KEEP_WEEKLY:-8}" \
      --keep-monthly "${BACKUP_KEEP_MONTHLY:-6}" \
      --tag medical-hub "$@"
    ;;
  *)
    die "Unknown action: $ACTION (backup|snapshots|check|forget-prune)"
    ;;
esac
