-- FHR-074: structured provenance for human-approved AI proposals.
-- The Clinical API remains the authoritative writer; these columns make document
-- version/page/span provenance queryable instead of burying it in free-text notes.
ALTER TABLE clinical_diagnoses
  ADD COLUMN IF NOT EXISTS source_document_version_id uuid,
  ADD COLUMN IF NOT EXISTS source_page integer,
  ADD COLUMN IF NOT EXISTS source_span_start integer,
  ADD COLUMN IF NOT EXISTS source_span_end integer,
  ADD COLUMN IF NOT EXISTS source_pipeline_version text,
  ADD COLUMN IF NOT EXISTS source_confidence numeric(4,3),
  ADD COLUMN IF NOT EXISTS ai_proposal_id uuid;

ALTER TABLE medication_orders
  ADD COLUMN IF NOT EXISTS source_document_version_id uuid,
  ADD COLUMN IF NOT EXISTS source_page integer,
  ADD COLUMN IF NOT EXISTS source_span_start integer,
  ADD COLUMN IF NOT EXISTS source_span_end integer,
  ADD COLUMN IF NOT EXISTS source_pipeline_version text,
  ADD COLUMN IF NOT EXISTS source_confidence numeric(4,3),
  ADD COLUMN IF NOT EXISTS ai_proposal_id uuid,
  ADD COLUMN IF NOT EXISTS verified_by uuid,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;

ALTER TABLE medication_statements
  ADD COLUMN IF NOT EXISTS source_document_version_id uuid,
  ADD COLUMN IF NOT EXISTS source_page integer,
  ADD COLUMN IF NOT EXISTS source_span_start integer,
  ADD COLUMN IF NOT EXISTS source_span_end integer,
  ADD COLUMN IF NOT EXISTS source_pipeline_version text,
  ADD COLUMN IF NOT EXISTS source_confidence numeric(4,3),
  ADD COLUMN IF NOT EXISTS ai_proposal_id uuid,
  ADD COLUMN IF NOT EXISTS verified_by uuid,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;

ALTER TABLE investigations
  ADD COLUMN IF NOT EXISTS source_document_version_id uuid,
  ADD COLUMN IF NOT EXISTS source_page integer,
  ADD COLUMN IF NOT EXISTS source_span_start integer,
  ADD COLUMN IF NOT EXISTS source_span_end integer,
  ADD COLUMN IF NOT EXISTS source_pipeline_version text,
  ADD COLUMN IF NOT EXISTS source_confidence numeric(4,3),
  ADD COLUMN IF NOT EXISTS ai_proposal_id uuid,
  ADD COLUMN IF NOT EXISTS verified_by uuid,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;

ALTER TABLE observations
  ADD COLUMN IF NOT EXISTS source_document_version_id uuid,
  ADD COLUMN IF NOT EXISTS source_page integer,
  ADD COLUMN IF NOT EXISTS source_span_start integer,
  ADD COLUMN IF NOT EXISTS source_span_end integer,
  ADD COLUMN IF NOT EXISTS source_pipeline_version text,
  ADD COLUMN IF NOT EXISTS source_confidence numeric(4,3),
  ADD COLUMN IF NOT EXISTS ai_proposal_id uuid,
  ADD COLUMN IF NOT EXISTS verified_by uuid,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;

ALTER TABLE procedures
  ADD COLUMN IF NOT EXISTS source_document_version_id uuid,
  ADD COLUMN IF NOT EXISTS source_page integer,
  ADD COLUMN IF NOT EXISTS source_span_start integer,
  ADD COLUMN IF NOT EXISTS source_span_end integer,
  ADD COLUMN IF NOT EXISTS source_pipeline_version text,
  ADD COLUMN IF NOT EXISTS source_confidence numeric(4,3),
  ADD COLUMN IF NOT EXISTS ai_proposal_id uuid,
  ADD COLUMN IF NOT EXISTS verified_by uuid,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;

ALTER TABLE immunisations
  ADD COLUMN IF NOT EXISTS source_document_version_id uuid,
  ADD COLUMN IF NOT EXISTS source_page integer,
  ADD COLUMN IF NOT EXISTS source_span_start integer,
  ADD COLUMN IF NOT EXISTS source_span_end integer,
  ADD COLUMN IF NOT EXISTS source_pipeline_version text,
  ADD COLUMN IF NOT EXISTS source_confidence numeric(4,3),
  ADD COLUMN IF NOT EXISTS ai_proposal_id uuid,
  ADD COLUMN IF NOT EXISTS verified_by uuid,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS diagnoses_ai_proposal_uniq
  ON clinical_diagnoses (family_id, ai_proposal_id) WHERE ai_proposal_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS medication_orders_ai_proposal_uniq
  ON medication_orders (family_id, ai_proposal_id) WHERE ai_proposal_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS medication_statements_ai_proposal_uniq
  ON medication_statements (family_id, ai_proposal_id) WHERE ai_proposal_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS investigations_ai_proposal_uniq
  ON investigations (family_id, ai_proposal_id) WHERE ai_proposal_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS observations_ai_proposal_uniq
  ON observations (family_id, ai_proposal_id) WHERE ai_proposal_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS procedures_ai_proposal_uniq
  ON procedures (family_id, ai_proposal_id) WHERE ai_proposal_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS immunisations_ai_proposal_uniq
  ON immunisations (family_id, ai_proposal_id) WHERE ai_proposal_id IS NOT NULL;
