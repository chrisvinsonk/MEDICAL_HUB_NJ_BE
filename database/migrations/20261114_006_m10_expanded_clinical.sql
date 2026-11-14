-- FHR-082..FHR-086 support: appointments, medication schedules/reminders/adherence, insurance/claims
BEGIN;

-- FHR-082: appointments with timezone, status/cancellation semantics, optional reminders metadata (opt-in)
CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  provider_id UUID NULL REFERENCES providers(id) ON DELETE SET NULL,
  facility_id UUID NULL REFERENCES facilities(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  appointment_type TEXT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','confirmed','completed','cancelled','no_show','rescheduled','entered_in_error')),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  reason TEXT NULL,
  notes TEXT NULL,
  cancellation_reason TEXT NULL,
  cancelled_at TIMESTAMPTZ NULL,
  reminders_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT appointments_time_check CHECK (end_at IS NULL OR end_at >= start_at)
);
CREATE INDEX IF NOT EXISTS idx_appointments_patient_start ON appointments(patient_id, start_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_family ON appointments(family_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_case ON appointments(case_id) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_appointments_updated_at ON appointments;
CREATE TRIGGER trg_appointments_updated_at BEFORE UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- FHR-083: medication schedules and reminders/adherence notes (user-entered schedule; does not infer active medication from old prescriptions)
CREATE TABLE IF NOT EXISTS medication_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  medication_order_id UUID NULL REFERENCES medication_orders(id) ON DELETE SET NULL,
  medication_statement_id UUID NULL REFERENCES medication_statements(id) ON DELETE SET NULL,
  medication_name TEXT NOT NULL,
  schedule_source TEXT NOT NULL DEFAULT 'user_confirmed' CHECK (schedule_source IN ('user_confirmed','prescribed_reference','other')),
  is_user_confirmed_active BOOLEAN NOT NULL DEFAULT TRUE,
  dose_text TEXT NULL,
  route TEXT NULL,
  frequency_text TEXT NULL,
  schedule_times JSONB NOT NULL DEFAULT '[]'::jsonb,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  start_date DATE NULL,
  end_date DATE NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','completed','stopped','entered_in_error')),
  reminders_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT NULL,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_medication_schedules_patient ON medication_schedules(patient_id, start_date DESC NULLS LAST) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_medication_schedules_updated_at ON medication_schedules;
CREATE TRIGGER trg_medication_schedules_updated_at BEFORE UPDATE ON medication_schedules FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS medication_adherence_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  schedule_id UUID NOT NULL REFERENCES medication_schedules(id) ON DELETE CASCADE,
  entry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'taken' CHECK (status IN ('taken','missed','skipped','delayed','unknown')),
  dose_text TEXT NULL,
  notes TEXT NULL,
  recorded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_med_adherence_schedule ON medication_adherence_entries(schedule_id, entry_at DESC) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_med_adherence_updated_at ON medication_adherence_entries;
CREATE TRIGGER trg_med_adherence_updated_at BEFORE UPDATE ON medication_adherence_entries FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- FHR-085: insurance policies/coverage and claims/preauthorisation/bills/correspondence records
CREATE TABLE IF NOT EXISTS insurance_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  insurer_name TEXT NOT NULL,
  plan_name TEXT NULL,
  policy_number TEXT NULL,
  member_id TEXT NULL,
  group_number TEXT NULL,
  policy_holder_name TEXT NULL,
  coverage_start_date DATE NULL,
  coverage_end_date DATE NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','expired','cancelled','unknown')),
  notes TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_patient ON insurance_policies(patient_id, coverage_end_date DESC NULLS LAST) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_insurance_policies_updated_at ON insurance_policies;
CREATE TRIGGER trg_insurance_policies_updated_at BEFORE UPDATE ON insurance_policies FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS insurance_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  case_id UUID NULL REFERENCES medical_cases(id) ON DELETE SET NULL,
  encounter_id UUID NULL REFERENCES encounters(id) ON DELETE SET NULL,
  policy_id UUID NULL REFERENCES insurance_policies(id) ON DELETE SET NULL,
  claim_type TEXT NOT NULL DEFAULT 'claim' CHECK (claim_type IN ('claim','preauthorisation','bill','correspondence','other')),
  claim_number TEXT NULL,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft','submitted','in_review','approved','partially_approved','denied','paid','cancelled','unknown')),
  filed_date DATE NULL,
  service_date DATE NULL,
  amount_claimed NUMERIC NULL,
  amount_approved NUMERIC NULL,
  currency TEXT NULL DEFAULT 'USD',
  insurer_reference TEXT NULL,
  notes TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_insurance_claims_patient ON insurance_claims(patient_id, filed_date DESC NULLS LAST) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_insurance_claims_case ON insurance_claims(case_id) WHERE deleted_at IS NULL;
DROP TRIGGER IF EXISTS trg_insurance_claims_updated_at ON insurance_claims;
CREATE TRIGGER trg_insurance_claims_updated_at BEFORE UPDATE ON insurance_claims FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Optional links to documents (document IDs live in document service; stored as references)
CREATE TABLE IF NOT EXISTS insurance_claim_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  claim_id UUID NOT NULL REFERENCES insurance_claims(id) ON DELETE CASCADE,
  document_id UUID NOT NULL,
  link_role TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_insurance_claim_documents_claim ON insurance_claim_documents(claim_id);

COMMIT;
