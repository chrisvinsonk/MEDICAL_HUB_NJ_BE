const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');
const patientModel = require('../models/patientModel');
const model = require('../models/appointmentModel');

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
  return { ok: true, patient };
}

router.get('/patient/:patientId', requireFamilyScope, audit('appointment.list', 'appointment'), async (req, res, next) => {
  try {
    const access = await ensurePatientAccess(req, req.params.patientId, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const data = await model.list(req.familyId, req.params.patientId, { case_id: req.query.case_id || null });
    res.json({ data });
  } catch (e) { next(e); }
});

router.get('/:id', requireFamilyScope, audit('appointment.read', 'appointment'), async (req, res, next) => {
  try {
    const row = await model.getById(req.familyId, req.params.id);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Appointment not found' } });
    const access = await ensurePatientAccess(req, row.patient_id, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/', requireFamilyScope, audit('appointment.create', 'appointment'), async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!body.patient_id || !body.title || !body.start_at) return res.status(400).json({ error: { code: 'validation_error', message: 'patient_id, title, start_at are required' } });
    const access = await ensurePatientAccess(req, body.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await model.create(req.familyId, body, actorId);
    res.status(201).json({ data: row });
  } catch (e) { next(e); }
});

router.patch('/:id', requireFamilyScope, audit('appointment.update', 'appointment'), async (req, res, next) => {
  try {
    const existing = await model.getById(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Appointment not found' } });
    const access = await ensurePatientAccess(req, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await model.update(req.familyId, req.params.id, req.body || {}, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/:id/cancel', requireFamilyScope, audit('appointment.cancel', 'appointment'), async (req, res, next) => {
  try {
    const existing = await model.getById(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Appointment not found' } });
    const access = await ensurePatientAccess(req, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await model.update(req.familyId, req.params.id, { status: 'cancelled', cancellation_reason: req.body?.cancellation_reason || null }, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

module.exports = router;
