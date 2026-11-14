-- FHR-036..FHR-042,FHR-044: M4 encounters and structured clinical records
BEGIN;

-- FHR-036: encounters (consultation/admission/investigation/procedure/emergency/follow-up)
CREATE TABLE IF NOT EXISTS encounters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  encounter_type TEXT NOT NULL CHECK (encounter_type IN ('consultation','admission','investigation','procedure','emergency','follow_up','other')),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','cancelled','entered_in_error')),
  encounter_date DATE NULL,
  start_at TIMESTAMPTZ NULL,
  end_at TIMESTAMPTZ NULL,
  timezone TEXT NULL,
  provider_id UUID NULL REFERENCES providers(id) ON DELETE SET NULL,
  facility_id UUID NULL REFERENCES facilities(id) ON DELETE SET NULL,
  reason TEXT NULL,
  notes TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT encounters_time_check CHECK (end_at IS NULL OR start_at IS NULL OR end_at >= start_at)
);
CREATE INDEX IF NOT EXISTS idx_encounters_patient_date ON encounters(patient_id, encounter_date DESC NULLS LAST, start_at DESC NULLS LAST) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_encounters_family_id ON encounters(family_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_encounters_case_id ON encounters(case_id) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_encounters_updated_at ON encounters;
CREATE TRIGGER trg_encounters_updated_at BEFORE UPDATE ON encounters FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Generic provenance/verification/correction history for clinical records (FHR-044)
CREATE TABLE IF NOT EXISTS clinical_record_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL,
  resource_id UUID NOT NULL,
  action TEXT NOT NULL,
  from_verification_status TEXT NULL,
  to_verification_status TEXT NULL,
  from_status TEXT NULL,
  to_status TEXT NULL,
  correction_reason TEXT NULL,
  changed_fields JSONB NULL,
  snapshot JSONB NULL,
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_clinical_record_history_resource ON clinical_record_history(resource_type, resource_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clinical_record_history_patient ON clinical_record_history(patient_id, created_at DESC);

-- FHR-038: diagnosis/condition records (structured clinical record, distinct from M2 background patient_conditions)
CREATE TABLE IF NOT EXISTS clinical_diagnoses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  encounter_id UUID NULL REFERENCES encounters(id) ON DELETE SET NULL,
  display_text TEXT NOT NULL,
  terminology_system TEXT NULL,
  terminology_code TEXT NULL,
  clinical_status TEXT NOT NULL DEFAULT 'active' CHECK (clinical_status IN ('active','inactive','resolved','historical','suspected','unknown')),
  certainty TEXT NULL CHECK (certainty IS NULL OR certainty IN ('suspected','probable','confirmed','ruled_out','unknown')),
  onset_date DATE NULL,
  resolution_date DATE NULL,
  source_document_id UUID NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','patient_reported','clinician_document','imported','ai_proposed_approved')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','corrected','entered_in_error')),
  is_patient_reported BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  verified_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_clinical_diagnoses_patient ON clinical_diagnoses(patient_id, recorded_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_clinical_diagnoses_case ON clinical_diagnoses(case_id) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_clinical_diagnoses_updated_at ON clinical_diagnoses;
CREATE TRIGGER trg_clinical_diagnoses_updated_at BEFORE UPDATE ON clinical_diagnoses FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- FHR-039: medication orders and medication statements
CREATE TABLE IF NOT EXISTS medication_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  encounter_id UUID NULL REFERENCES encounters(id) ON DELETE SET NULL,
  medication_name TEXT NOT NULL,
  medication_concept_code TEXT NULL,
  brand_name TEXT NULL,
  strength_value NUMERIC NULL,
  strength_unit TEXT NULL,
  form TEXT NULL,
  dose_value NUMERIC NULL,
  dose_unit TEXT NULL,
  route TEXT NULL,
  frequency TEXT NULL,
  duration TEXT NULL,
  start_date DATE NULL,
  end_date DATE NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','stopped','on_hold','cancelled','entered_in_error','unknown')),
  prescriber_provider_id UUID NULL REFERENCES providers(id) ON DELETE SET NULL,
  raw_instruction_text TEXT NULL,
  source_document_id UUID NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','patient_reported','clinician_document','imported','ai_proposed_approved')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','corrected','entered_in_error')),
  notes TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_medication_orders_patient ON medication_orders(patient_id, recorded_at DESC) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_medication_orders_updated_at ON medication_orders;
CREATE TRIGGER trg_medication_orders_updated_at BEFORE UPDATE ON medication_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS medication_statements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  encounter_id UUID NULL REFERENCES encounters(id) ON DELETE SET NULL,
  medication_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','stopped','not_taken','unknown','entered_in_error')),
  dose_text TEXT NULL,
  dose_value NUMERIC NULL,
  dose_unit TEXT NULL,
  route TEXT NULL,
  frequency TEXT NULL,
  period_start DATE NULL,
  period_end DATE NULL,
  reported_by TEXT NULL,
  source_document_id UUID NULL,
  source_type TEXT NOT NULL DEFAULT 'patient_reported' CHECK (source_type IN ('manual','patient_reported','clinician_document','imported','ai_proposed_approved')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','corrected','entered_in_error')),
  notes TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_medication_statements_patient ON medication_statements(patient_id, recorded_at DESC) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_medication_statements_updated_at ON medication_statements;
CREATE TRIGGER trg_medication_statements_updated_at BEFORE UPDATE ON medication_statements FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- FHR-040: investigations and observations/lab results
CREATE TABLE IF NOT EXISTS investigations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  encounter_id UUID NULL REFERENCES encounters(id) ON DELETE SET NULL,
  test_name TEXT NOT NULL,
  investigation_type TEXT NOT NULL DEFAULT 'lab' CHECK (investigation_type IN ('lab','imaging','other')),
  panel_name TEXT NULL,
  ordered_date DATE NULL,
  performed_date DATE NULL,
  observed_date DATE NULL,
  ordering_provider_id UUID NULL REFERENCES providers(id) ON DELETE SET NULL,
  performing_facility_id UUID NULL REFERENCES facilities(id) ON DELETE SET NULL,
  specimen TEXT NULL,
  status TEXT NOT NULL DEFAULT 'recorded' CHECK (status IN ('ordered','in_progress','completed','cancelled','recorded','entered_in_error')),
  source_document_id UUID NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','patient_reported','clinician_document','imported','ai_proposed_approved')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','corrected','entered_in_error')),
  original_text_result TEXT NULL,
  notes TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_investigations_patient ON investigations(patient_id, recorded_at DESC) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_investigations_updated_at ON investigations;
CREATE TRIGGER trg_investigations_updated_at BEFORE UPDATE ON investigations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  encounter_id UUID NULL REFERENCES encounters(id) ON DELETE SET NULL,
  investigation_id UUID NULL REFERENCES investigations(id) ON DELETE SET NULL,
  test_name TEXT NOT NULL,
  analyte_code TEXT NULL,
  value_type TEXT NOT NULL DEFAULT 'text' CHECK (value_type IN ('numeric','text','boolean')),
  value_numeric NUMERIC NULL,
  value_text TEXT NULL,
  value_boolean BOOLEAN NULL,
  unit TEXT NULL,
  reference_range_text TEXT NULL,
  reference_low NUMERIC NULL,
  reference_high NUMERIC NULL,
  specimen TEXT NULL,
  observed_date DATE NULL,
  abnormal_flag TEXT NULL,
  source_document_id UUID NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','patient_reported','clinician_document','imported','ai_proposed_approved')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','corrected','entered_in_error')),
  original_text_result TEXT NULL,
  notes TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT observations_value_check CHECK (
    (value_type = 'numeric' AND value_numeric IS NOT NULL) OR
    (value_type = 'text' AND value_text IS NOT NULL) OR
    (value_type = 'boolean' AND value_boolean IS NOT NULL) OR
    (original_text_result IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_observations_patient ON observations(patient_id, observed_date DESC NULLS LAST, recorded_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_observations_investigation ON observations(investigation_id) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_observations_updated_at ON observations;
CREATE TRIGGER trg_observations_updated_at BEFORE UPDATE ON observations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- FHR-041: procedures and immunisations
CREATE TABLE IF NOT EXISTS procedures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  encounter_id UUID NULL REFERENCES encounters(id) ON DELETE SET NULL,
  procedure_name TEXT NOT NULL,
  procedure_date DATE NULL,
  provider_id UUID NULL REFERENCES providers(id) ON DELETE SET NULL,
  facility_id UUID NULL REFERENCES facilities(id) ON DELETE SET NULL,
  outcome TEXT NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('planned','in_progress','completed','cancelled','entered_in_error')),
  source_document_id UUID NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','patient_reported','clinician_document','imported','ai_proposed_approved')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','corrected','entered_in_error')),
  notes TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_procedures_patient ON procedures(patient_id, procedure_date DESC NULLS LAST) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_procedures_updated_at ON procedures;
CREATE TRIGGER trg_procedures_updated_at BEFORE UPDATE ON procedures FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS immunisations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  encounter_id UUID NULL REFERENCES encounters(id) ON DELETE SET NULL,
  vaccine_name TEXT NOT NULL,
  dose_number TEXT NULL,
  dose_date DATE NULL,
  lot_number TEXT NULL,
  provider_id UUID NULL REFERENCES providers(id) ON DELETE SET NULL,
  facility_id UUID NULL REFERENCES facilities(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','not_done','entered_in_error','unknown')),
  source_document_id UUID NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','patient_reported','clinician_document','imported','ai_proposed_approved')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','corrected','entered_in_error')),
  notes TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_immunisations_patient ON immunisations(patient_id, dose_date DESC NULLS LAST) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_immunisations_updated_at ON immunisations;
CREATE TRIGGER trg_immunisations_updated_at BEFORE UPDATE ON immunisations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
