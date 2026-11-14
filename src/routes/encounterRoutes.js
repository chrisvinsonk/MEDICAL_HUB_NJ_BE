const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');
const encounterModel = require('../models/encounterModel');
const patientModel = require('../models/patientModel');

router.use(authContext({ required: false }));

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

router.get('/patient/:patientId', requireFamilyScope, audit('encounter.list', 'encounter'), async (req, res, next) => {
  try {
    const access = await ensurePatientAccess(req, req.params.patientId, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const rows = await encounterModel.listByPatient(req.familyId, req.params.patientId, { case_id: req.query.case_id || null });
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (e) { next(e); }
});

router.post('/', requireFamilyScope, audit('encounter.create', 'encounter'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const patientId = body.patient_id || body.patientId;
    if (!patientId) return res.status(400).json({ error: { code: 'validation_error', message: 'patient_id is required' } });
    if (!body.encounter_type) return res.status(400).json({ error: { code: 'validation_error', message: 'encounter_type is required' } });
    const access = await ensurePatientAccess(req, patientId, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await encounterModel.create(req.familyId, { ...body, patient_id: patientId }, actorId);
    res.status(201).json({ data: row });
  } catch (e) { next(e); }
});

router.get('/:id', requireFamilyScope, audit('encounter.read', 'encounter'), async (req, res, next) => {
  try {
    const row = await encounterModel.getById(req.familyId, req.params.id);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Encounter not found' } });
    const access = await ensurePatientAccess(req, row.patient_id, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.patch('/:id', requireFamilyScope, audit('encounter.update', 'encounter'), async (req, res, next) => {
  try {
    const existing = await encounterModel.getById(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Encounter not found' } });
    const access = await ensurePatientAccess(req, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await encounterModel.update(req.familyId, req.params.id, req.body || {}, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/:id/cancel', requireFamilyScope, audit('encounter.cancel', 'encounter'), async (req, res, next) => {
  try {
    const existing = await encounterModel.getById(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Encounter not found' } });
    const access = await ensurePatientAccess(req, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await encounterModel.cancel(req.familyId, req.params.id, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

module.exports = router;