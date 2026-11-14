# Deployment (now included in MEDICAL_HUB_NJ_BE/deploy)

Deployment, operations, backup/restore, and host-reliability scaffolding for Medical Hub (private family deployment).

**Note:** Deployment assets were consolidated into `MEDICAL_HUB_NJ_BE/deploy/` per project direction (no separate deployment repository).

> **Status:** workspace implementation scaffold (2026-11-14). Treat all procedures as requiring validation in the target environment before use with real records. Do **not** use real family/patient records until M7 gates pass (access control enforced, encryption, backups, restore/DR verified, security review closed).

## Contents
- `deploy/compose/docker-compose.yml` — reference stack (Postgres, Clinical API, Document Service, Web FE)
- `deploy/env/*.env.example` — environment templates (no secrets committed)
- `deploy/scripts/` — backup, restore, integrity verification, coordinated recovery, and host checks
- `deploy/runbooks/` — operational procedures (start/stop, upgrade, backup/restore, revoke access, incidents)
- `deploy/ops/` — host reliability (macOS launchd/systemd examples), disk monitoring, restart policies
- `deploy/security/` — M7 security review checklist and local evidence report template/output
- `deploy/monitoring/` (if added) — healthcheck helpers

## Quick start (local/reference)
```bash
cp env/stack.env.example env/stack.env
# edit env/stack.env (secrets, paths, host bindings)
cd deploy && docker compose -f compose/docker-compose.yml --env-file env/stack.env config
cd deploy && docker compose -f compose/docker-compose.yml --env-file env/stack.env up -d --build
```

## Backups
- Database: `scripts/backup_postgres.sh` (custom + SQL formats), retention/manifest support.
- Documents: `scripts/backup_documents.sh` (storage archive + DB metadata dump) with checksum manifest.
- Optional encrypted off-host: `scripts/restic_backup.sh` wrapper (requires `restic` + configured repo).
- Integrity: `scripts/verify_backup_integrity.sh`.

## Restore / recovery
- Database: `scripts/restore_postgres.sh`
- Documents: `scripts/restore_documents.sh`
- Coordinated procedure: `scripts/coordinated_recovery.sh` and `runbooks/RECOVERY_RUNBOOK.md`

## Notes
- Keep services private (VPN/localhost bindings by default in compose). No public exposure of DB/internal services.
- Current project directive may run with `AUTH_DISABLED=true` for development; production/real-record use requires enforced authentication and service-to-service validation.
