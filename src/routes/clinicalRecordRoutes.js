const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');
const patientModel = require('../models/patientModel');
const clinical = require('../models/clinicalRecordModel');

router.use(authContext({ required: false }));

const KIND_MAP = {
  diagnoses: 'diagnosis',
  'medication-orders': 'medication_order',
  'medication-statements': 'medication_statement',
  investigations: 'investigation',
  observations: 'observation',
  procedures: 'procedure',
  immunisations: 'immunisation',
};

async function ensurePatientAccess(req, patientId, mode = 'read') {
  const userId = req.auth?.userId || req.headers['x-user-id'];
  if (!userId) return { ok: true, devBypass: true };
  const membership = await getMembership(req.familyId, userId);
  if (!membership) return { ok: false, status: 403, message: 'Active family membership required' };
  const patient = await patientModel.getById(req.familyId, patientId);
  if (!patient) return { ok: false, status: 404, message: 'Patient not found' };
  const grant = await getPatientAccessGrant(patientId, userId);
  if (!grant || String(grant.family_id) !== String(req.familyId)) return { ok: false, status: 403, message: 'No explicit patient access grant' };
  if (mode === 'write' && !(grant.access_level === 'write' || grant.access_level === 'manage' || grant.can_edit_clinical)) return { ok: false, status: 403, message: 'Write access denied' };
  req.membership = membership; req.patientGrant = grant; return { ok: true, patient };
}

function getKind(req, res) {
  const kind = KIND_MAP[req.params.type];
  if (!kind) { res.status(404).json({ error: { code: 'not_found', message: 'Unknown clinical record type' } }); return null; }
  return kind;
}

router.get('/patient/:patientId/history', requireFamilyScope, audit('clinical.history.list', 'clinical_record_history'), async (req, res, next) => {
  try {
    const access = await ensurePatientAccess(req, req.params.patientId, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const rows = await clinical.listHistory(req.familyId, req.params.patientId, { resource_type: req.query.resource_type || null, resource_id: req.query.resource_id || null });
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (e) { next(e); }
});

router.get('/:type/patient/:patientId', requireFamilyScope, audit('clinical.list', 'clinical_record'), async (req, res, next) => {
  try {
    const kind = getKind(req, res); if (!kind) return;
    const access = await ensurePatientAccess(req, req.params.patientId, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const rows = await clinical.list(kind, req.familyId, req.params.patientId, { case_id: req.query.case_id || null, encounter_id: req.query.encounter_id || null });
    res.json({ data: rows, meta: { count: rows.length, type: req.params.type } });
  } catch (e) { next(e); }
});

router.post('/:type', requireFamilyScope, audit('clinical.create', 'clinical_record'), async (req, res, next) => {
  try {
    const kind = getKind(req, res); if (!kind) return;
    const body = req.body || {};
    const patientId = body.patient_id || body.patientId;
    if (!patientId) return res.status(400).json({ error: { code: 'validation_error', message: 'patient_id is required' } });
    const access = await ensurePatientAccess(req, patientId, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    // basic required-field validation per type
    if (kind === 'diagnosis' && !body.display_text) return res.status(400).json({ error: { code: 'validation_error', message: 'display_text is required' } });
    if (kind === 'medication_order' && !body.medication_name) return res.status(400).json({ error: { code: 'validation_error', message: 'medication_name is required' } });
    if (kind === 'medication_statement' && !body.medication_name) return res.status(400).json({ error: { code: 'validation_error', message: 'medication_name is required' } });
    if (kind === 'investigation' && !body.test_name) return res.status(400).json({ error: { code: 'validation_error', message: 'test_name is required' } });
    if (kind === 'observation' && !body.test_name) return res.status(400).json({ error: { code: 'validation_error', message: 'test_name is required' } });
    if (kind === 'procedure' && !body.procedure_name) return res.status(400).json({ error: { code: 'validation_error', message: 'procedure_name is required' } });
    if (kind === 'immunisation' && !body.vaccine_name) return res.status(400).json({ error: { code: 'validation_error', message: 'vaccine_name is required' } });
    const row = await clinical.insert(kind, req.familyId, patientId, { ...body, patient_id: undefined }, actorId);
    res.status(201).json({ data: row });
  } catch (e) { next(e); }
});

router.get('/:type/:id', requireFamilyScope, audit('clinical.read', 'clinical_record'), async (req, res, next) => {
  try {
    const kind = getKind(req, res); if (!kind) return;
    const row = await clinical.getById(kind, req.familyId, req.params.id);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Clinical record not found' } });
    const access = await ensurePatientAccess(req, row.patient_id, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.patch('/:type/:id', requireFamilyScope, audit('clinical.update', 'clinical_record'), async (req, res, next) => {
  try {
    const kind = getKind(req, res); if (!kind) return;
    const existing = await clinical.getById(kind, req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Clinical record not found' } });
    const access = await ensurePatientAccess(req, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await clinical.update(kind, req.familyId, req.params.id, req.body || {}, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/:type/:id/verify', requireFamilyScope, audit('clinical.verify', 'clinical_record'), async (req, res, next) => {
  try {
    const kind = getKind(req, res); if (!kind) return;
    const existing = await clinical.getById(kind, req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Clinical record not found' } });
    const access = await ensurePatientAccess(req, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await clinical.setVerification(kind, req.familyId, req.params.id, req.body || {}, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.delete('/:type/:id', requireFamilyScope, audit('clinical.delete', 'clinical_record'), async (req, res, next) => {
  try {
    const kind = getKind(req, res); if (!kind) return;
    const existing = await clinical.getById(kind, req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Clinical record not found' } });
    const access = await ensurePatientAccess(req, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await clinical.softDelete(kind, req.familyId, req.params.id, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

module.exports = router;