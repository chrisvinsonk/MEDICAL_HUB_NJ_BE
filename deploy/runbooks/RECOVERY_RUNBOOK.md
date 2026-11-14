# Coordinated Recovery Runbook (FHR-064)

## Objectives
- Reconstruct a working Medical Hub with consistent PostgreSQL and document storage.
- Meet documented RPO/RTO targets for the target host (to be validated in environment).
- Preserve clinical integrity and access controls (no unauthorized exposure during recovery).

## Recovery ordering (recommended)
1. **Stabilize environment:** secure host/network (private), ensure sufficient disk on encrypted storage, stage verified backups.
2. **Restore PostgreSQL:** `scripts/restore_postgres.sh <postgres-backup-dir> [--custom|--sql]` to a clean/target database.
3. **Restore document files and metadata:** `scripts/restore_documents.sh <documents-backup-dir>` (coordinate with DB restore to avoid reference drift).
4. **Apply migrations/config:** run required migrations and verify schema compatibility.
5. **Start services:** postgres → clinical-api/document-service → web; confirm health checks.
6. **Integrity & functional verification:** spot-check document downloads/range reads and SHA-256 checksums vs metadata; verify key clinical records/timeline/search; verify audit/access controls.
7. **Resume operations:** re-enable monitoring/alerts/backups; document incident, data loss window (RPO), and recovery duration (RTO).

## Key recovery notes
- **Secrets/keys:** keep backup encryption keys and required config recoverable but out of repo/plaintext. Loss of encryption keys may make off-host backups unrecoverable.
- **Consistency:** DB and document bytes must correspond; prefer restoring from coordinated backup set timestamps.
- **Auth posture:** if `AUTH_DISABLED=true` was used in dev, do not treat recovered environment as production-safe until enforced auth is configured/tested.
- **No real records before gates pass:** access control, encryption, backup/restore verification, and security review must be satisfied.

## Validation drill template (record evidence)
- Date/time, operator, environment, backup set IDs/timestamps
- Restore commands run and exit codes
- Health checks and sample workflow results
- Checksum/reference verification results
- RPO/RTO observed, issues, follow-ups
