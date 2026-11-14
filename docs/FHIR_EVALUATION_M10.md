# FHIR Export/Import Evaluation (FHR-086, 2026-11-14)

**Status:** Evaluation complete for selected concepts (best-effort export). **No claim of full FHIR compliance.** Import not implemented.

## Scope (mapped concepts)
- **Patient** ← `patients`
- **Condition** ← `clinical_diagnoses`
- **MedicationRequest** ← `medication_orders` (intent `order`)
- **Observation** ← `observations`
- **Encounter** ← `encounters`
- **DocumentReference** ← referenced `source_document_id` metadata (no embedded document content/URLs)

> **Scope update (2026-11-14):** in-app allergies/conditions background records and patient access grants were removed. `AllergyIntolerance` is no longer exported/mapped; access is to be handled by external auth service later.

## Endpoints (Clinical API)
- `GET /v1/fhir/evaluation?familyId=...` — evaluation metadata, mapped concepts, limitations, compliance claim.
- `GET /v1/fhir/export/patient/{patientId}?familyId=...` — best-effort FHIR-like Bundle (`collection`) for selected patient.

## Unsupported fields and mapping limitations
- No claim of full FHIR compliance; export is best-effort for evaluation/interoperability exploration.
- Identifiers are local system UUIDs (`urn:uuid`) not nationally assigned identifiers.
- Terminology/coding systems included only when present in source records; many fields remain free-text.
- Reference ranges, units, methods, interpretations may be incomplete/non-normalized; consumers must not infer clinical meaning beyond source.
- DocumentReference content is not embedded; only source document ID references/URNs provided when known.
- Unsupported/unmapped fields omitted rather than fabricated; extensions/profiles not fully validated against external FHIR profiles in this environment.
- Import not implemented in this evaluation (export-focused mapping).
- Method compatibility for lab trends/observations not explicitly tracked in source model; grouping in trends uses test name + unit only.
- In-app allergies and patient access grants removed from scope (2026-11-14); AllergyIntolerance not exported. Access control to be handled externally.

## Validation
- Bundle/resource structures generated programmatically from mapped source records (feasible structural validation in-app). External FHIR profile validation was not executed in this environment.
