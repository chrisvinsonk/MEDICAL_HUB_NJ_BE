# FHR-022 — Identity and Patient Schema (ERD / Review Notes)

**Migration:** `database/migrations/20261114_002_m2_identity_patient_schema.sql` (PostgreSQL, UUID PKs, timestamps, soft-delete, FK/unique constraints)

> **Scope update (2026-11-14):** in-app allergies/conditions background and patient access grants were removed from product scope (see `20261114_011_remove_allergies_access_grants.sql`). Access will be handled by an external auth service later. Sections below describing `patient_access_grants` are historical to M2.

## Entities and relationships

- **families** (1) — workspace/tenancy boundary
  - has many **family_memberships**
  - has many **patients**
  - has many **patient_access_grants**

- **users** (1) — authenticated actor
  - has many **family_memberships** (`family_memberships.user_id`)
  - may be linked to zero/one-or-more **patients** as `patients.linked_user_id` (optional account association; patient is the clinical subject)
  - has many **patient_access_grants** (`patient_access_grants.user_id`)

- **family_memberships** (N) — family/user membership and role
  - belongs to **families** (`family_id`)
  - belongs to **users** (`user_id`)
  - optional actor refs: `invited_by`, `revoked_by`
  - active uniqueness: one active membership per `(family_id, user_id)` where not revoked/deleted

- **patients** (N) — family members/patient profiles (clinical subjects)
  - belongs to **families** (`family_id`)
  - optionally linked to **users** (`linked_user_id`)
  - audit actor refs: `created_by`, `updated_by`
  - soft-delete via `deleted_at`

- **patient_access_grants** (N) — explicit patient-level access (deny by default)
  - belongs to **patients** (`patient_id`)
  - belongs to **families** (`family_id`) for scoped querying/integrity
  - belongs to **users** (`user_id`)
  - actor refs: `granted_by`, `revoked_by`
  - revocation/soft-delete fields: `revoked_at`, `deleted_at`
  - active uniqueness: one active grant per `(patient_id, user_id)` where not revoked/deleted

## ERD (text)

```text
families (id PK)
  1---N family_memberships (id PK, family_id FK, user_id FK)
  1---N patients (id PK, family_id FK, linked_user_id FK nullable)
  1---N patient_access_grants (id PK, family_id FK, patient_id FK, user_id FK)

users (id PK)
  1---N family_memberships.user_id
  1---N patients.linked_user_id (nullable)
  1---N patient_access_grants.user_id
```

## Constraints / policy notes

- **UUID PKs** on all core tables (`gen_random_uuid()` via `pgcrypto`).
- **Timestamps**: `created_at`, `updated_at` on all tables; trigger maintains `updated_at`.
- **Soft-delete**: `deleted_at` on core tables; memberships/grants also use status/revocation timestamps.
- **Uniqueness**: active user email/username (case-insensitive, non-deleted), active membership per family/user, active access grant per patient/user, best-effort non-duplicate patient per family/name/DOB when DOB present.
- **FKs**: enforce referential integrity; restrictive deletes on core ownership links, `SET NULL` for optional actor refs.
- **Access model alignment**: family membership and patient access are separate concepts; grants are explicit and can be revoked.

## Follow-ups (outside FHR-022 scope)

- Align existing scaffold runtime (`src/config/database.js`, models/routes) from MySQL-style placeholders/callbacks to PostgreSQL UUID schema and parameterization.
- Add auth/session tables/fields and RBAC enforcement (FHR-017/018).
- Add audit event tables/writes and API/service layers (FHR-019, FHR-023/024).
- Validate migration in a real PostgreSQL environment and add automated migration/integration tests as test foundation matures (FHR-021).
