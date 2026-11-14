-- FHR-028/FHR-030/FHR-032: M3 taxonomy, medical cases, providers and facilities
BEGIN;

-- FHR-028: speciality master (seedable, deactivatable, aliases, ordering)
CREATE TABLE IF NOT EXISTS specialities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NULL,
  aliases TEXT[] NOT NULL DEFAULT '{}',
  description TEXT NULL,
  display_order INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_specialities_name_active_ci ON specialities (lower(name)) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_specialities_active_order ON specialities(is_active, display_order, name);
DROP TRIGGER IF EXISTS trg_specialities_updated_at ON specialities;
CREATE TRIGGER trg_specialities_updated_at BEFORE UPDATE ON specialities FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- FHR-028: document categories (configurable taxonomy)
CREATE TABLE IF NOT EXISTS document_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NULL,
  description TEXT NULL,
  display_order INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_document_categories_name_active_ci ON document_categories (lower(name)) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_document_categories_active_order ON document_categories(is_active, display_order, name);
DROP TRIGGER IF EXISTS trg_document_categories_updated_at ON document_categories;
CREATE TRIGGER trg_document_categories_updated_at BEFORE UPDATE ON document_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- FHR-028: configurable tags
CREATE TABLE IF NOT EXISTS taxonomy_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  tag_type TEXT NOT NULL DEFAULT 'general',
  description TEXT NULL,
  display_order INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_taxonomy_tags_name_type_active_ci ON taxonomy_tags (lower(name), lower(tag_type)) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_taxonomy_tags_active_order ON taxonomy_tags(is_active, tag_type, display_order, name);
DROP TRIGGER IF EXISTS trg_taxonomy_tags_updated_at ON taxonomy_tags;
CREATE TRIGGER trg_taxonomy_tags_updated_at BEFORE UPDATE ON taxonomy_tags FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Seed baseline taxonomy (idempotent by active-name uniqueness)
INSERT INTO specialities (name, code, display_order)
VALUES
  ('General Medicine', 'general_medicine', 10),
  ('Cardiology', 'cardiology', 20),
  ('Dermatology', 'dermatology', 30),
  ('Orthopedics', 'orthopedics', 40),
  ('Pediatrics', 'pediatrics', 50),
  ('Radiology', 'radiology', 60),
  ('Pathology', 'pathology', 70)
ON CONFLICT DO NOTHING;

INSERT INTO document_categories (name, code, display_order)
VALUES
  ('Prescription', 'prescription', 10),
  ('Lab Report', 'lab_report', 20),
  ('Imaging', 'imaging', 30),
  ('Discharge Summary', 'discharge_summary', 40),
  ('Referral', 'referral', 50),
  ('Other', 'other', 90)
ON CONFLICT DO NOTHING;

-- FHR-032: facilities (hospitals/labs/clinics)
CREATE TABLE IF NOT EXISTS facilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  facility_type TEXT NOT NULL DEFAULT 'other' CHECK (facility_type IN ('hospital','clinic','laboratory','imaging_centre','pharmacy','other')),
  address TEXT NULL,
  phone TEXT NULL,
  email TEXT NULL,
  external_identifiers JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_facilities_type_active ON facilities(facility_type, is_active, name);

-- FHR-032: providers (doctors, labs, hospitals, etc.)
CREATE TABLE IF NOT EXISTS providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_type TEXT NOT NULL CHECK (provider_type IN ('doctor','nurse','laboratory','imaging_centre','hospital','clinic','pharmacy','other')),
  name TEXT NOT NULL,
  registration_identifier TEXT NULL,
  primary_speciality_id UUID NULL REFERENCES specialities(id) ON DELETE SET NULL,
  facility_id UUID NULL REFERENCES facilities(id) ON DELETE SET NULL,
  phone TEXT NULL,
  email TEXT NULL,
  address TEXT NULL,
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  duplicate_of_provider_id UUID NULL REFERENCES providers(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_providers_type_active_name ON providers(provider_type, is_active, name);
CREATE INDEX IF NOT EXISTS idx_providers_speciality ON providers(primary_speciality_id) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_providers_facility ON providers(facility_id);

-- Provider-speciality associations (many-to-many)
CREATE TABLE IF NOT EXISTS provider_specialities (
  provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  speciality_id UUID NOT NULL REFERENCES specialities(id) ON DELETE RESTRICT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (provider_id, speciality_id)
);

-- FHR-030: medical cases (patient-scoped, auditable)
CREATE TABLE IF NOT EXISTS medical_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','monitoring','resolved','closed')),
  start_date DATE NULL,
  end_date DATE NULL,
  primary_diagnosis_text TEXT NULL,
  closed_at TIMESTAMPTZ NULL,
  reopened_at TIMESTAMPTZ NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT medical_cases_dates_check CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_medical_cases_patient_status ON medical_cases(patient_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_medical_cases_family_id ON medical_cases(family_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_medical_cases_start_date ON medical_cases(start_date DESC);
DROP TRIGGER IF EXISTS trg_medical_cases_updated_at ON medical_cases;
CREATE TRIGGER trg_medical_cases_updated_at BEFORE UPDATE ON medical_cases FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Case history for auditability of status/field transitions
CREATE TABLE IF NOT EXISTS medical_case_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES medical_cases(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  from_status TEXT NULL,
  to_status TEXT NULL,
  changed_fields JSONB NULL,
  note TEXT NULL,
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_medical_case_history_case_id ON medical_case_history(case_id, created_at DESC);

-- Case-speciality join (multiple per case)
CREATE TABLE IF NOT EXISTS case_specialities (
  case_id UUID NOT NULL REFERENCES medical_cases(id) ON DELETE CASCADE,
  speciality_id UUID NOT NULL REFERENCES specialities(id) ON DELETE RESTRICT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  linked_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (case_id, speciality_id)
);
CREATE INDEX IF NOT EXISTS idx_case_specialities_speciality ON case_specialities(speciality_id);

-- Case-provider join (multiple per case)
CREATE TABLE IF NOT EXISTS case_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES medical_cases(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
  role TEXT NULL,
  start_date DATE NULL,
  end_date DATE NULL,
  notes TEXT NULL,
  linked_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT case_providers_dates_check CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_case_providers_case ON case_providers(case_id);
CREATE INDEX IF NOT EXISTS idx_case_providers_provider ON case_providers(provider_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_case_providers_case_provider_role ON case_providers(case_id, provider_id, COALESCE(role,''));

COMMIT;
