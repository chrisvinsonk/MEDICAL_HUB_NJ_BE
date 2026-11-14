-- FHR-023/024/026/027 supporting schema: audit events, allergies, conditions/background
BEGIN;

CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  family_id UUID NULL REFERENCES families(id) ON DELETE SET NULL,
  patient_id UUID NULL REFERENCES patients(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource_type TEXT NULL,
  resource_id UUID NULL,
  outcome TEXT NOT NULL DEFAULT 'success' CHECK (outcome IN ('success','failure','denied')),
  request_id TEXT NULL,
  ip TEXT NULL,
  details JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_events_family_id ON audit_events(family_id);
CREATE INDEX IF NOT EXISTS idx_audit_events_patient_id ON audit_events(patient_id);
CREATE INDEX IF NOT EXISTS idx_audit_events_actor_user_id ON audit_events(actor_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events(created_at DESC);

-- FHR-026: allergies with explicit state, source and verification
CREATE TABLE IF NOT EXISTS patient_allergies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('known','no_known_allergies','unknown','not_recorded')),
  substance TEXT NULL,
  reaction TEXT NULL,
  severity TEXT NULL CHECK (severity IS NULL OR severity IN ('mild','moderate','severe','life_threatening','unknown')),
  clinical_status TEXT NULL CHECK (clinical_status IS NULL OR clinical_status IN ('active','inactive','resolved','unknown')),
  onset_date DATE NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','patient_reported','clinician_documented','verified')),
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','patient_reported','clinician_document','imported','ai_proposed_approved')),
  source_note TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT patient_allergies_known_requires_substance CHECK (
    (state <> 'known') OR (substance IS NOT NULL AND length(trim(substance)) > 0)
  )
);
CREATE INDEX IF NOT EXISTS idx_patient_allergies_patient_id ON patient_allergies(patient_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_patient_allergies_family_id ON patient_allergies(family_id) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_patient_allergies_updated_at ON patient_allergies;
CREATE TRIGGER trg_patient_allergies_updated_at BEFORE UPDATE ON patient_allergies FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- FHR-026: pre-existing conditions / medical background entries
CREATE TABLE IF NOT EXISTS patient_conditions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('known','none','unknown','not_recorded')),
  condition_name TEXT NULL,
  clinical_status TEXT NULL CHECK (clinical_status IS NULL OR clinical_status IN ('active','inactive','resolved','historical','suspected','unknown')),
  onset_date DATE NULL,
  resolved_date DATE NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','patient_reported','clinician_documented','verified')),
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','patient_reported','clinician_document','imported','ai_proposed_approved')),
  source_note TEXT NULL,
  notes TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT patient_conditions_known_requires_name CHECK (
    (state <> 'known') OR (condition_name IS NOT NULL AND length(trim(condition_name)) > 0)
  )
);
CREATE INDEX IF NOT EXISTS idx_patient_conditions_patient_id ON patient_conditions(patient_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_patient_conditions_family_id ON patient_conditions(family_id) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_patient_conditions_updated_at ON patient_conditions;
CREATE TRIGGER trg_patient_conditions_updated_at BEFORE UPDATE ON patient_conditions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
