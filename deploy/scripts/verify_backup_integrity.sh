#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/common.sh"

[[ $# -lt 1 ]] && { echo "Usage: $0 <backup-dir>"; exit 1; }
DIR="$1"; [[ -d "$DIR" ]] || die "Not a directory: $DIR"
FAIL=0

check_file(){ [[ -f "$1" ]] || { log "WARN missing: $1"; FAIL=1; }; }

if [[ -f "$DIR/SHA256SUMS" ]]; then
  log "Verifying SHA256SUMS in $DIR"
  (cd "$DIR" && (sha256sum -c SHA256SUMS >/dev/null 2>&1 || shasum -a 256 -c SHA256SUMS >/dev/null 2>&1)) && log "OK: checksums verified" || { log "ERROR: checksum verification failed"; FAIL=1; }
fi
if [[ -f "$DIR/SHA256SUMS.meta" ]]; then
  log "Verifying SHA256SUMS.meta in $DIR"
  (cd "$DIR" && (sha256sum -c SHA256SUMS.meta >/dev/null 2>&1 || shasum -a 256 -c SHA256SUMS.meta >/dev/null 2>&1 || true)) && log "Checked meta checksums (best effort)"
fi
[[ -f "$DIR/document-files.tar.gz" ]] && { tar -tzf "$DIR/document-files.tar.gz" >/dev/null && log "OK: document-files.tar.gz readable" || { log "ERROR: unreadable tarball"; FAIL=1; }; }
[[ -f "$DIR/documents-metadata.sql" ]] && { grep -q . "$DIR/documents-metadata.sql" && log "OK: metadata SQL non-empty" || { log "WARN: metadata SQL empty"; FAIL=1; }; }
[[ -f "$DIR/medical_hub.dump" || -n "$(ls "$DIR"/*.dump 2>/dev/null || true)" ]] && log "Found postgres custom dump"
[[ -f "$DIR/medical_hub.sql" || -n "$(ls "$DIR"/*.sql 2>/dev/null || true)" ]] && log "Found SQL dump"

[[ $FAIL -eq 0 ]] || die "Integrity verification reported issues"
log "Integrity verification passed (available artifacts)"
