const db = require('../config/database');

function eventDateExprs() {
  return {
    encounter: "to_char(COALESCE(start_at::date, encounter_date, created_at::date), 'YYYY-MM-DD')",
    diagnosis: "to_char(COALESCE(onset_date, recorded_at::date, created_at::date), 'YYYY-MM-DD')",
    medication_order: "to_char(COALESCE(start_date, recorded_at::date, created_at::date), 'YYYY-MM-DD')",
    medication_statement: "to_char(COALESCE(period_start, recorded_at::date, created_at::date), 'YYYY-MM-DD')",
    investigation: "to_char(COALESCE(observed_date, performed_date, ordered_date, recorded_at::date, created_at::date), 'YYYY-MM-DD')",
    observation: "to_char(COALESCE(observed_date, recorded_at::date, created_at::date), 'YYYY-MM-DD')",
    procedure: "to_char(COALESCE(procedure_date, recorded_at::date, created_at::date), 'YYYY-MM-DD')",
    immunisation: "to_char(COALESCE(dose_date, recorded_at::date, created_at::date), 'YYYY-MM-DD')",
    appointment: "to_char(COALESCE(start_at::date, created_at::date), 'YYYY-MM-DD')",
  };
}

async function listClinicalTimeline(familyId, patientId, { limit = 50, offset = 0, case_id = null } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const caseFilter = case_id ? 'AND case_id = $3' : '';
  const paramsBase = case_id ? [familyId, patientId, case_id] : [familyId, patientId];
  const d = eventDateExprs();

  const parts = [
    `SELECT 'encounter'::text AS event_type, e.id AS source_id, e.patient_id, e.case_id, e.encounter_type AS subtype, e.status, e.reason AS title, e.notes AS summary, ${d.encounter} AS event_date, (start_at IS NULL AND encounter_date IS NULL) AS date_missing, e.created_at, e.updated_at, jsonb_build_object('encounter_type', e.encounter_type, 'provider_id', e.provider_id, 'facility_id', e.facility_id, 'start_at', e.start_at, 'end_at', e.end_at, 'timezone', e.timezone) AS details
     FROM encounters e WHERE e.family_id=$1 AND e.patient_id=$2 AND e.deleted_at IS NULL ${case_id ? 'AND e.case_id=$3' : ''}` ,
    `SELECT 'diagnosis'::text, c.id, c.patient_id, c.case_id, c.clinical_status, c.verification_status, c.display_text, c.notes, ${d.diagnosis}, (onset_date IS NULL) , c.created_at, c.updated_at, jsonb_build_object('certainty', c.certainty, 'source_type', c.source_type, 'source_document_id', c.source_document_id, 'encounter_id', c.encounter_id, 'resolution_date', c.resolution_date)
     FROM clinical_diagnoses c WHERE c.family_id=$1 AND c.patient_id=$2 AND c.deleted_at IS NULL ${case_id ? 'AND c.case_id=$3' : ''}` ,
    `SELECT 'medication_order'::text, m.id, m.patient_id, m.case_id, m.status, m.verification_status, m.medication_name, COALESCE(m.raw_instruction_text, m.frequency), ${d.medication_order}, (start_date IS NULL), m.created_at, m.updated_at, jsonb_build_object('dose_value', m.dose_value, 'dose_unit', m.dose_unit, 'route', m.route, 'frequency', m.frequency, 'duration', m.duration, 'end_date', m.end_date, 'source_type', m.source_type, 'source_document_id', m.source_document_id, 'encounter_id', m.encounter_id)
     FROM medication_orders m WHERE m.family_id=$1 AND m.patient_id=$2 AND m.deleted_at IS NULL ${case_id ? 'AND m.case_id=$3' : ''}` ,
    `SELECT 'medication_statement'::text, m.id, m.patient_id, m.case_id, m.status, m.verification_status, m.medication_name, m.dose_text, ${d.medication_statement}, (period_start IS NULL), m.created_at, m.updated_at, jsonb_build_object('reported_by', m.reported_by, 'period_end', m.period_end, 'source_type', m.source_type, 'source_document_id', m.source_document_id, 'encounter_id', m.encounter_id)
     FROM medication_statements m WHERE m.family_id=$1 AND m.patient_id=$2 AND m.deleted_at IS NULL ${case_id ? 'AND m.case_id=$3' : ''}` ,
    `SELECT 'investigation'::text, i.id, i.patient_id, i.case_id, i.investigation_type, i.status, i.test_name, i.original_text_result, ${d.investigation}, (observed_date IS NULL AND performed_date IS NULL AND ordered_date IS NULL), i.created_at, i.updated_at, jsonb_build_object('panel_name', i.panel_name, 'specimen', i.specimen, 'source_type', i.source_type, 'source_document_id', i.source_document_id, 'encounter_id', i.encounter_id)
     FROM investigations i WHERE i.family_id=$1 AND i.patient_id=$2 AND i.deleted_at IS NULL ${case_id ? 'AND i.case_id=$3' : ''}` ,
    `SELECT 'observation'::text, o.id, o.patient_id, o.case_id, o.value_type, o.verification_status, o.test_name, COALESCE(o.original_text_result, o.value_text, o.value_numeric::text), ${d.observation}, (observed_date IS NULL), o.created_at, o.updated_at, jsonb_build_object('value_numeric', o.value_numeric, 'value_text', o.value_text, 'value_boolean', o.value_boolean, 'unit', o.unit, 'reference_range_text', o.reference_range_text, 'abnormal_flag', o.abnormal_flag, 'source_type', o.source_type, 'source_document_id', o.source_document_id, 'investigation_id', o.investigation_id, 'encounter_id', o.encounter_id)
     FROM observations o WHERE o.family_id=$1 AND o.patient_id=$2 AND o.deleted_at IS NULL ${case_id ? 'AND o.case_id=$3' : ''}` ,
    `SELECT 'procedure'::text, p.id, p.patient_id, p.case_id, p.status, p.verification_status, p.procedure_name, p.outcome, ${d.procedure}, (procedure_date IS NULL), p.created_at, p.updated_at, jsonb_build_object('source_type', p.source_type, 'source_document_id', p.source_document_id, 'encounter_id', p.encounter_id, 'provider_id', p.provider_id, 'facility_id', p.facility_id)
     FROM procedures p WHERE p.family_id=$1 AND p.patient_id=$2 AND p.deleted_at IS NULL ${case_id ? 'AND p.case_id=$3' : ''}` ,
    `SELECT 'immunisation'::text, im.id, im.patient_id, im.case_id, im.status, im.verification_status, im.vaccine_name, im.lot_number, ${d.immunisation}, (dose_date IS NULL), im.created_at, im.updated_at, jsonb_build_object('dose_number', im.dose_number, 'source_type', im.source_type, 'source_document_id', im.source_document_id, 'encounter_id', im.encounter_id)
     FROM immunisations im WHERE im.family_id=$1 AND im.patient_id=$2 AND im.deleted_at IS NULL ${case_id ? 'AND im.case_id=$3' : ''}`,
    `SELECT 'appointment'::text, a.id, a.patient_id, a.case_id, COALESCE(a.appointment_type,'appointment') AS subtype, a.status, a.title, COALESCE(a.reason,a.notes) AS summary, ${d.appointment}, (start_at IS NULL), a.created_at, a.updated_at, jsonb_build_object('start_at', a.start_at, 'end_at', a.end_at, 'timezone', a.timezone, 'provider_id', a.provider_id, 'facility_id', a.facility_id, 'reminders_opt_in', a.reminders_opt_in, 'cancellation_reason', a.cancellation_reason)
     FROM appointments a WHERE a.family_id=$1 AND a.patient_id=$2 AND a.deleted_at IS NULL ${case_id ? 'AND a.case_id=$3' : ''}`
  ];

  const union = parts.join('\nUNION ALL\n');
  const sql = `WITH events AS (\n${union}\n)
    SELECT *, COUNT(*) OVER() AS total_count
    FROM events
    ORDER BY (CASE WHEN date_missing THEN 1 ELSE 0 END) ASC, event_date DESC NULLS LAST, created_at DESC, source_id DESC
    LIMIT $${paramsBase.length + 1} OFFSET $${paramsBase.length + 2}`;
  const params = [...paramsBase, lim, off];
  const { rows } = await db.query(sql, params);
  const total = rows.length ? Number(rows[0].total_count) : 0;
  const data = rows.map(({ total_count, ...rest }) => ({
    ...rest,
    date_label: rest.date_missing || !rest.event_date ? 'Date not recorded' : null,
  }));
  return { data, meta: { total, limit: lim, offset: off, has_more: off + data.length < total } };
}

async function searchClinical(familyId, q, { limit = 20 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const needle = `%${String(q || '').toLowerCase()}%`;
  const params = [familyId, needle, lim];
  const sql = `(
      SELECT 'patient' AS entity_type, p.id AS entity_id, p.id AS patient_id, COALESCE(p.preferred_name, p.legal_name) AS title,
        COALESCE(p.medical_background_summary,'') AS snippet, p.updated_at
      FROM patients p WHERE p.family_id=$1 AND p.deleted_at IS NULL AND (lower(p.legal_name) LIKE $2 OR lower(COALESCE(p.preferred_name,'')) LIKE $2 OR lower(COALESCE(p.medical_background_summary,'')) LIKE $2)
    ) UNION ALL (
      SELECT 'case', c.id, c.patient_id, c.title, COALESCE(c.description, c.primary_diagnosis_text, ''), c.updated_at
      FROM medical_cases c WHERE c.family_id=$1 AND c.deleted_at IS NULL AND (lower(c.title) LIKE $2 OR lower(COALESCE(c.description,'')) LIKE $2 OR lower(COALESCE(c.primary_diagnosis_text,'')) LIKE $2)
    ) UNION ALL (
      SELECT 'provider', pr.id, NULL::uuid, pr.name, COALESCE(pr.provider_type,'') || ' ' || COALESCE(pr.registration_identifier,''), pr.updated_at
      FROM providers pr WHERE pr.is_active IS DISTINCT FROM FALSE AND (lower(pr.name) LIKE $2 OR lower(COALESCE(pr.registration_identifier,'')) LIKE $2 OR lower(COALESCE(pr.notes,'')) LIKE $2)
    ) UNION ALL (
      SELECT 'encounter', e.id, e.patient_id, COALESCE(e.reason, e.encounter_type), COALESCE(e.notes,''), e.updated_at
      FROM encounters e WHERE e.family_id=$1 AND e.deleted_at IS NULL AND (lower(COALESCE(e.reason,'')) LIKE $2 OR lower(COALESCE(e.notes,'')) LIKE $2 OR lower(e.encounter_type) LIKE $2)
    ) UNION ALL (
      SELECT 'diagnosis', d.id, d.patient_id, d.display_text, COALESCE(d.notes,''), d.updated_at
      FROM clinical_diagnoses d WHERE d.family_id=$1 AND d.deleted_at IS NULL AND (lower(d.display_text) LIKE $2 OR lower(COALESCE(d.notes,'')) LIKE $2)
    ) UNION ALL (
      SELECT 'medication', m.id, m.patient_id, m.medication_name, COALESCE(m.raw_instruction_text, m.notes, ''), m.updated_at
      FROM medication_orders m WHERE m.family_id=$1 AND m.deleted_at IS NULL AND (lower(m.medication_name) LIKE $2 OR lower(COALESCE(m.raw_instruction_text,'')) LIKE $2 OR lower(COALESCE(m.notes,'')) LIKE $2)
    ) UNION ALL (
      SELECT 'investigation', i.id, i.patient_id, i.test_name, COALESCE(i.original_text_result, i.notes, ''), i.updated_at
      FROM investigations i WHERE i.family_id=$1 AND i.deleted_at IS NULL AND (lower(i.test_name) LIKE $2 OR lower(COALESCE(i.original_text_result,'')) LIKE $2 OR lower(COALESCE(i.notes,'')) LIKE $2)
    ) UNION ALL (
      SELECT 'observation', o.id, o.patient_id, o.test_name, COALESCE(o.original_text_result, o.value_text, o.notes, ''), o.updated_at
      FROM observations o WHERE o.family_id=$1 AND o.deleted_at IS NULL AND (lower(o.test_name) LIKE $2 OR lower(COALESCE(o.original_text_result,'')) LIKE $2 OR lower(COALESCE(o.value_text,'')) LIKE $2 OR lower(COALESCE(o.notes,'')) LIKE $2)
    ) UNION ALL (
      SELECT 'appointment', a.id, a.patient_id, a.title, COALESCE(a.reason, a.notes, ''), a.updated_at
      FROM appointments a WHERE a.family_id=$1 AND a.deleted_at IS NULL AND (lower(a.title) LIKE $2 OR lower(COALESCE(a.reason,'')) LIKE $2 OR lower(COALESCE(a.notes,'')) LIKE $2 OR lower(COALESCE(a.appointment_type,'')) LIKE $2)
    ) UNION ALL (
      SELECT 'insurance_claim', ic.id, ic.patient_id, COALESCE(ic.claim_number, ic.claim_type), COALESCE(ic.status, ic.notes, ''), ic.updated_at
      FROM insurance_claims ic WHERE ic.family_id=$1 AND ic.deleted_at IS NULL AND (lower(COALESCE(ic.claim_number,'')) LIKE $2 OR lower(COALESCE(ic.claim_type,'')) LIKE $2 OR lower(COALESCE(ic.status,'')) LIKE $2 OR lower(COALESCE(ic.notes,'')) LIKE $2)
    )
    ORDER BY updated_at DESC NULLS LAST
    LIMIT $3`;
  const { rows } = await db.query(sql, params);
  return rows;
}

module.exports = { listClinicalTimeline, searchClinical };
