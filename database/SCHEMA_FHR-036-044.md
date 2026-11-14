# M4 Schema Notes (FHR-036–FHR-044)

Migration: `database/migrations/20261114_005_m4_encounters_clinical_records.sql` (applied locally 2026-11-14).

## FHR-036 — Encounter schema
- `encounters`: patient/family-scoped, optional `case_id`, `encounter_type` (`consultation|admission|investigation|procedure|emergency|follow_up|other`), `status` (`planned|in_progress|completed|cancelled|entered_in_error`), provider/facility links, reason/notes/metadata.
- **Date/time semantics:** `encounter_date` supports date-only records; `start_at`/`end_at` support timezone-aware instants with optional `timezone` field. Do not fabricate time/timezone when only date is known (store date-only).
- Supports multiple linked clinical entries via nullable `encounter_id` on clinical record tables. Document linkage at artifact/version level remains M5 scope; `source_document_id` fields are present for provenance.

## FHR-038 — Diagnosis/condition records
- `clinical_diagnoses`: structured diagnosis/condition records with `display_text`, optional terminology fields, `clinical_status`, `certainty`, onset/resolution dates, provenance (`source_type`, `source_document_id`), `verification_status` (`unverified|verified|corrected|entered_in_error`), patient-reported flag, case/encounter links, audit actors/timestamps.

## FHR-039 — Medication and prescription records
- `medication_orders`: medication concept/name/brand, strength/form, structured dose/route/frequency/duration, start/end, prescriber, status, raw instruction text, provenance/verification (prescription/order).
- `medication_statements`: patient-reported/actual-use statements with status, dose/period/reported_by, provenance/verification (kept separate from orders).

## FHR-040 — Investigation and observation records
- `investigations`: test name/type/panel, ordered/performed/observed dates, provider/facility/specimen, status, provenance/verification, original textual result retained.
- `observations`: analyte/test, typed values (numeric/text/boolean), unit, reference range fields, observed date, abnormal flag, investigation/case/encounter links, source/provenance/verification, original textual result retained. No automatic clinical interpretation.

## FHR-041 — Procedure and immunisation records
- `procedures`: name/date/provider/facility/outcome/status, provenance/verification, case/encounter links.
- `immunisations`: vaccine name/dose/date/lot/provider/facility/status, provenance/verification, case/encounter links.

## FHR-044 — Source/provenance and verification workflow
- All M4 clinical record tables include `verification_status` (`unverified|verified|corrected|entered_in_error`), source fields, and actor/timestamps.
- `clinical_record_history`: append-only history for create/update/verification/correction/entered-in-error actions with from/to status fields, correction reason, changed fields, and snapshots to preserve provenance (no silent overwrite/erasure of original record context).

## Notes
- **Scope update (2026-11-14):** M2 background tables `patient_allergies`/`patient_conditions` and explicit patient access grants were removed from scope (dropped by `20261114_011_remove_allergies_access_grants.sql`). Access is to be handled by external auth service later.
- M4 adds richer encounter/case-linked clinical record entities and APIs.
- All records are family/patient-scoped with soft-delete and indexed for patient/case/encounter retrieval. API-level family scope and membership/dev-bypass checks are enforced in routes.