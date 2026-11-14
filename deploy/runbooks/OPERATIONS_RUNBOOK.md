# Operations Runbook (M7)

> Private family deployment. Follow security/privacy constraints (no public DB/internal exposure, VPN/private access, least privilege). Validate in target environment.

## Start / Stop
- **Start stack:** `docker compose -f compose/docker-compose.yml --env-file env/stack.env up -d --build`
- **Status:** `docker compose -f compose/docker-compose.yml --env-file env/stack.env ps`
- **Logs:** `docker compose -f compose/docker-compose.yml --env-file env/stack.env logs -f --tail=200 [service]`
- **Stop:** `docker compose -f compose/docker-compose.yml --env-file env/stack.env down` (keeps volumes)
- **Health checks:** `scripts/health_check.sh` and `GET /health` on clinical API/document service.

## Upgrade (controlled)
1. Announce maintenance window; ensure recent verified backups (DB + documents) and record snapshot IDs.
2. Pull/build new images from reviewed commits/tags: `docker compose ... pull && docker compose ... up -d --build`.
3. Run migrations in order as required by release notes (`npm run migrate` in services or startup migration job).
4. Verify: health checks, login/access (when auth enabled), core workflows (patient/case/encounter/document/timeline), logs clean.
5. Keep rollback artifacts (previous image tags/commit refs, DB/doc backups) until stability confirmed.

## Routine backups
- Run: `scripts/backup_postgres.sh`, `scripts/backup_documents.sh`, `scripts/verify_backup_integrity.sh <dir>`.
- Encrypted off-host (when configured): `scripts/restic_backup.sh backup`, periodic `scripts/restic_backup.sh check`.
- Record success/failure, timestamps, locations, and retention actions.

## Restore (emergency, high impact)
- Prefer restore to **clean/staging** environment first; validate before production cutover.
- Use `scripts/coordinated_recovery.sh --postgres-backup <dir> --documents-backup <dir>` and follow `runbooks/RECOVERY_RUNBOOK.md`.
- Reconcile app/schema state, verify document checksums/references, and re-enable enforced auth controls before user access.

## User/device access incidents
- **Lost device:** revoke VPN/device access immediately; invalidate sessions/tokens (when auth enabled); rotate affected secrets; audit recent access.
- **Revoke user:** disable membership/grants in admin flows/API; verify patient-scope access denied; audit event recorded.
- **Rotate secrets:** rotate DB/JWT/service credentials per env; restart services; verify connectivity and auth flows; never store plaintext secrets in repo.

## Common failures
- **DB unavailable:** check container/host, disk space, credentials, `pg_isready`; restore from latest verified backup if corrupted.
- **Disk full:** stop writes/uploads, expand/clean per policy, run `scripts/disk_check.sh`, verify services recover, ensure backups not blocked.
- **Document download/preview issues:** verify document-service health, storage mount/permissions, DB-to-file checksum/reference integrity, authz/signed URL config.
- **Service crash/restart loop:** inspect logs, env/config drift, migration state, dependency health; roll back to last known-good release if needed.
