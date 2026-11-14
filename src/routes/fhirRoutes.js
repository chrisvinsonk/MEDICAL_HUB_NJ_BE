const router = require('express').Router();
const db = require('../config/database');
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');
const patientModel = require('../models/patientModel');

router.use(authContext({ required: false }));
async function ensurePatientAccess(req, patientId) {
  const userId = req.auth?.userId || req.headers['x-user-id'];
  if (!userId) return { ok: true };
  const membership = await getMembership(req.familyId, userId);
  if (!membership) return { ok: false, status: 403, message: 'Active family membership required' };
  const patient = await patientModel.getById(req.familyId, patientId);
  if (!patient) return { ok: false, status: 404, message: 'Patient not found' };
  const grant = await getPatientAccessGrant(patientId, userId);
  if (!grant || String(grant.family_id) !== String(req.familyId)) return { ok: false, status: 403, message: 'No explicit patient access grant' };
  return { ok: true, patient };
}

const MAPPING_LIMITATIONS = [
  'No claim of full FHIR compliance; export is a best-effort mapping of selected concepts for evaluation/interoperability exploration.',
  'Only selected resources mapped: Patient, Condition (clinical_diagnoses), AllergyIntolerance (patient_allergies), MedicationRequest (medication_orders), Observation (observations), Encounter, DocumentReference (document metadata references when provided/available).',
  'Identifiers are local system UUIDs (urn:uuid) and not nationally assigned identifiers.',
  'Terminology/coding systems are included only when source records contain them; many fields remain free-text.',
  'Reference ranges, units, methods, and interpretations may be incomplete or non-normalized; consumers must not infer clinical meaning beyond source.',
  'DocumentReference content URLs are not embedded; source_document_id references are provided when known.',
  'Unsupported/unmapped fields are omitted rather than fabricated; extensions/profiles are not fully validated against external FHIR profiles in this environment.',
  'Import is not implemented in this evaluation (export-focused mapping).',
];

router.get('/export/patient/:patientId', requireFamilyScope, audit('fhir.export','fhir'), async (req,res,next)=>{ try {
  const a=await ensurePatientAccess(req, req.params.patientId); if(!a.ok) return res.status(a.status).json({error:{code:a.status===404?'not_found':'forbidden',message:a.message}});
  const patient = a.patient || await patientModel.getById(req.familyId, req.params.patientId);
  const pid = req.params.patientId;
  const q = (sql, params) => db.query(sql, params).then(r=>r.rows);
  const [conditions, allergies, meds, observations, encounters] = await Promise.all([
    q('SELECT * FROM clinical_diagnoses WHERE family_id=$1 AND patient_id=$2 AND deleted_at IS NULL', [req.familyId,pid]),
    q('SELECT * FROM patient_allergies WHERE patient_id=$1 AND deleted_at IS NULL', [pid]).catch(()=>[]),
    q('SELECT * FROM medication_orders WHERE family_id=$1 AND patient_id=$2 AND deleted_at IS NULL', [req.familyId,pid]),
    q('SELECT * FROM observations WHERE family_id=$1 AND patient_id=$2 AND deleted_at IS NULL', [req.familyId,pid]),
    q('SELECT * FROM encounters WHERE family_id=$1 AND patient_id=$2 AND deleted_at IS NULL', [req.familyId,pid]),
  ]);

  const entries = [];
  const ref = (type,id)=>({ reference: `urn:uuid:${id}`, type });
  entries.push({ fullUrl:`urn:uuid:${patient.id}`, resource: {
    resourceType:'Patient', id: patient.id,
    name: [{ text: patient.preferred_name || patient.legal_name, family: patient.legal_name }],
    birthDate: patient.date_of_birth || undefined,
    gender: patient.gender || undefined,
  }});

  for (const c of conditions) entries.push({ fullUrl:`urn:uuid:${c.id}`, resource: {
    resourceType:'Condition', id:c.id, subject: ref('Patient', pid),
    code:{ text: c.display_text, coding: c.terminology_code ? [{ system:c.terminology_system||undefined, code:c.terminology_code }] : undefined },
    clinicalStatus:{ text: c.clinical_status }, verificationStatus:{ text: c.verification_status },
    onsetDateTime: c.onset_date || undefined, abatementDateTime: c.resolution_date || undefined,
    recordedDate: c.recorded_at || undefined, note: c.notes ? [{ text:c.notes }] : undefined,
  }});
  for (const a1 of allergies) entries.push({ fullUrl:`urn:uuid:${a1.id}`, resource: {
    resourceType:'AllergyIntolerance', id:a1.id, patient: ref('Patient', pid),
    code:{ text: a1.substance || a1.display_text || a1.allergen || 'Unknown substance' },
    clinicalStatus:{ text: a1.clinical_status || a1.status || undefined },
    verificationStatus:{ text: a1.verification_status || undefined },
    reaction: a1.reaction || a1.reaction_manifestation ? [{ manifestation:[{ text:a1.reaction || a1.reaction_manifestation }] }] : undefined,
    note: a1.notes ? [{ text:a1.notes }] : undefined,
  }});
  for (const m of meds) entries.push({ fullUrl:`urn:uuid:${m.id}`, resource: {
    resourceType:'MedicationRequest', id:m.id, subject: ref('Patient', pid), status: m.status || 'unknown', intent:'order',
    medicationCodeableConcept:{ text: m.medication_name },
    authoredOn: m.recorded_at || undefined,
    dosageInstruction: (m.dose_value||m.dose_unit||m.frequency||m.route||m.raw_instruction_text) ? [{ text: m.raw_instruction_text || [m.dose_value,m.dose_unit,m.route,m.frequency].filter(Boolean).join(' '), route: m.route?{text:m.route}:undefined }] : undefined,
    note: m.notes ? [{ text:m.notes }] : undefined,
  }});
  for (const o of observations) entries.push({ fullUrl:`urn:uuid:${o.id}`, resource: {
    resourceType:'Observation', id:o.id, subject: ref('Patient', pid), status: 'final',
    code:{ text: o.test_name, coding: o.analyte_code ? [{ code:o.analyte_code }] : undefined },
    effectiveDateTime: o.observed_date || o.recorded_at || undefined,
    valueQuantity: (o.value_numeric!==null && o.value_numeric!==undefined) ? { value: Number(o.value_numeric), unit: o.unit||undefined } : undefined,
    valueString: o.value_text || (o.value_type==='boolean' ? String(o.value_boolean) : undefined) || o.original_text_result || undefined,
    referenceRange: (o.reference_range_text||o.reference_low!==null||o.reference_high!==null) ? [{ text:o.reference_range_text||undefined, low: o.reference_low!=null?{value:Number(o.reference_low)}:undefined, high: o.reference_high!=null?{value:Number(o.reference_high)}:undefined }] : undefined,
    interpretation: o.abnormal_flag ? [{ text:o.abnormal_flag }] : undefined,
    note: o.notes ? [{ text:o.notes }] : undefined,
  }});
  for (const e of encounters) entries.push({ fullUrl:`urn:uuid:${e.id}`, resource: {
    resourceType:'Encounter', id:e.id, subject: ref('Patient', pid), status: e.status || 'unknown',
    class:{ text: e.encounter_type },
    period:{ start: e.start_at || (e.encounter_date?`${e.encounter_date}T00:00:00Z`:undefined), end: e.end_at || undefined },
    reasonCode: e.reason ? [{ text:e.reason }] : undefined,
    note: e.notes ? [{ text:e.notes }] : undefined,
  }});

  // DocumentReference best-effort from provided IDs in clinical/source refs (no document service query required)
  const docIds = new Set();
  for (const c of conditions) if (c.source_document_id) docIds.add(String(c.source_document_id));
  for (const o of observations) if (o.source_document_id) docIds.add(String(o.source_document_id));
  for (const m of meds) if (m.source_document_id) docIds.add(String(m.source_document_id));
  for (const did of docIds) entries.push({ fullUrl:`urn:uuid:docref-${did}`, resource: { resourceType:'DocumentReference', id:`docref-${did}`, subject: ref('Patient', pid), status:'current', description:'Referenced source document (metadata reference only)', content:[{ attachment:{ title:`Document ${did}`, url:`urn:medical-hub:document:${did}` } }] } });

  const bundle = { resourceType:'Bundle', type:'collection', timestamp: new Date().toISOString(), total: entries.length, entry: entries };
  res.json({ bundle, meta: { mapped_resources:['Patient','Condition','AllergyIntolerance','MedicationRequest','Observation','Encounter','DocumentReference'], unsupported_fields_and_mapping_limitations: MAPPING_LIMITATIONS, compliance_claim: 'none - evaluation export only', counts:{ conditions:conditions.length, allergies:allergies.length, medication_requests:meds.length, observations:observations.length, encounters:encounters.length, document_references:docIds.size } } });
} catch(e){next(e);} });

router.get('/evaluation', requireFamilyScope, audit('fhir.evaluation','fhir'), async (_req,res)=>{
  res.json({ data: {
    status: 'evaluated',
    mapped_concepts: ['Patient','Condition','AllergyIntolerance','MedicationRequest','Observation','Encounter','DocumentReference'],
    export_endpoint: '/v1/fhir/export/patient/:patientId?familyId=...',
    import_supported: false,
    profile_validation: 'not executed against external FHIR profiles in this environment; bundle structure is FHIR-like and intended for evaluation',
    unsupported_fields_and_mapping_limitations: MAPPING_LIMITATIONS,
    compliance_claim: 'No claim of full FHIR compliance',
  }});
});

module.exports = router;
