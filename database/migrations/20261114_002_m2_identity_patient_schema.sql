-- FHR-022: Identity and patient schema (M2 baseline)
-- Target: PostgreSQL
-- Scope: families, users, family memberships, patients, patient access grants

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS families (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_families_status ON families(status) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_families_updated_at ON families;
CREATE TRIGGER trg_families_updated_at BEFORE UPDATE ON families FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NULL,
  username TEXT NULL,
  password_hash TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'disabled', 'locked')),
  email_verified_at TIMESTAMPTZ NULL,
  last_login_at TIMESTAMPTZ NULL,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT users_email_or_username_chk CHECK (email IS NOT NULL OR username IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_active ON users (lower(email)) WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_active ON users (lower(username)) WHERE username IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS family_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer', 'caregiver')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'revoked', 'suspended')),
  invited_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  invited_at TIMESTAMPTZ NULL,
  accepted_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  revoked_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_family_memberships_family_id ON family_memberships(family_id);
CREATE INDEX IF NOT EXISTS idx_family_memberships_user_id ON family_memberships(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_family_memberships_active ON family_memberships(family_id, user_id) WHERE status = 'active' AND revoked_at IS NULL AND deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_family_memberships_updated_at ON family_memberships;
CREATE TRIGGER trg_family_memberships_updated_at BEFORE UPDATE ON family_memberships FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  linked_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  legal_name TEXT NOT NULL,
  preferred_name TEXT NULL,
  date_of_birth DATE NULL,
  sex_at_birth TEXT NULL,
  gender_identity TEXT NULL,
  blood_group TEXT NULL CHECK (blood_group IS NULL OR blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-','unknown')),
  phone TEXT NULL,
  email TEXT NULL,
  address_line1 TEXT NULL,
  address_line2 TEXT NULL,
  city TEXT NULL,
  state TEXT NULL,
  postal_code TEXT NULL,
  country TEXT NULL,
  emergency_contact_name TEXT NULL,
  emergency_contact_relationship TEXT NULL,
  emergency_contact_phone TEXT NULL,
  medical_background_summary TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'monitoring', 'resolved', 'closed', 'inactive')),
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_patients_family_id ON patients(family_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_patients_linked_user_id ON patients(linked_user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_patients_family_status ON patients(family_id, status) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_patients_family_legal_name_dob_active ON patients(family_id, lower(legal_name), date_of_birth) WHERE deleted_at IS NULL AND date_of_birth IS NOT NULL;
DROP TRIGGER IF EXISTS trg_patients_updated_at ON patients;
CREATE TRIGGER trg_patients_updated_at BEFORE UPDATE ON patients FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS patient_access_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  granted_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  access_level TEXT NOT NULL DEFAULT 'read' CHECK (access_level IN ('read', 'write', 'manage')),
  can_view_documents BOOLEAN NOT NULL DEFAULT TRUE,
  can_edit_clinical BOOLEAN NOT NULL DEFAULT FALSE,
  can_manage_access BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ NULL,
  revoked_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_patient_access_grants_patient_id ON patient_access_grants(patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_access_grants_user_id ON patient_access_grants(user_id);
CREATE INDEX IF NOT EXISTS idx_patient_access_grants_family_user ON patient_access_grants(family_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_patient_access_grants_active ON patient_access_grants(patient_id, user_id) WHERE revoked_at IS NULL AND deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_patient_access_grants_updated_at ON patient_access_grants;
CREATE TRIGGER trg_patient_access_grants_updated_at BEFORE UPDATE ON patient_access_grants FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
