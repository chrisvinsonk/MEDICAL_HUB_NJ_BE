#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/common.sh"

usage(){ cat <<EOF
Usage: $0 --postgres-backup <dir> --documents-backup <dir> [--storage-path PATH] [--env FILE]
Coordinates restore order: (1) ensure target DB/service state, (2) restore Postgres, (3) restore document files/metadata, (4) run integrity checks.
Always validate in a clean/staging environment before production recovery.
EOF
}
PG_BK=""; DOC_BK=""; STORAGE_PATH=""; ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../env/stack.env}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --postgres-backup) PG_BK="$2"; shift 2;;
    --documents-backup) DOC_BK="$2"; shift 2;;
    --storage-path) STORAGE_PATH="$2"; shift 2;;
    --env) ENV_FILE="$2"; shift 2;;
    -h|--help) usage; exit 0;;
    *) die "Unknown arg: $1";;
  esac
done
[[ -n "$PG_BK" && -n "$DOC_BK" ]] || { usage; exit 1; }
load_env "$ENV_FILE"

log "Step 1/4: Verify backup artifacts"
"$SCRIPT_DIR/verify_backup_integrity.sh" "$PG_BK"
"$SCRIPT_DIR/verify_backup_integrity.sh" "$DOC_BK"

log "Step 2/4: Restore PostgreSQL"
"$SCRIPT_DIR/restore_postgres.sh" "$PG_BK" --custom

log "Step 3/4: Restore documents (files + metadata)"
if [[ -n "$STORAGE_PATH" ]]; then
  "$SCRIPT_DIR/restore_documents.sh" "$DOC_BK" --storage-path "$STORAGE_PATH"
else
  "$SCRIPT_DIR/restore_documents.sh" "$DOC_BK"
fi

log "Step 4/4: Post-restore guidance"
cat <<'EON'
- Start services in dependency order (postgres -> clinical-api/document-service -> web) and check /health endpoints.
- Run DB migrations if backup predates schema changes; reconcile schema_migrations as needed.
- Verify document DB rows reference restored files and SHA-256 checksums (sample downloads/range reads).
- Validate family/patient access controls in enforced-auth mode before exposing to users.
- Record RPO/RTO, anomalies, and evidence in PROJECT_STATE/ops logs.
EON
log "Coordinated recovery procedure completed (scripted steps). Manual validation required."
