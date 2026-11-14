#!/usr/bin/env bash
set -euo pipefail
# Simple disk and container/service health check for host monitoring/alerts.
THRESHOLD_PCT="${DISK_WARN_PCT:-85}"
PATHS=("${MH_DATA_ROOT:-.}" "${MH_BACKUP_ROOT:-./backups}" "${DOCUMENT_STORAGE_PATH:-.}")
fail=0
for p in "${PATHS[@]}"; do
  [[ -e "$p" ]] || continue
  use=$(df -P "$p" | awk 'NR==2 {gsub(/%/, "", $5); print $5}')
  if [[ -n "$use" && "$use" -ge "$THRESHOLD_PCT" ]]; then
    echo "ALERT: disk usage ${use}% >= ${THRESHOLD_PCT}% on path $p"
    fail=1
  else
    echo "OK: disk usage ${use}% on path $p"
  fi
done
if command -v docker >/dev/null 2>&1; then
  echo "--- docker compose ps (best effort) ---"
  docker compose ps 2>/dev/null || true
fi
exit $fail
