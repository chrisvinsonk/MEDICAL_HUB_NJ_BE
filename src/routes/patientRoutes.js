const router = require('express').Router();
const patientModel = require('../models/patientModel');
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership } = require('../middleware/authorization');

router.use(authContext({ required: process.env.NODE_ENV === 'production' }));

function validationError(res, message) {
  return res.status(400).json({ error: { code: 'validation_error', message } });
}

async function enforcePatientAccessIfUser(req, res, _mode = 'read') {
  const userId = req.auth?.userId || req.headers['x-user-id'];
  const patientId = req.params.id || req.params.patientId;
  if (!userId) return { ok: true, devBypass: true };
  if (!patientId || !req.familyId) return { ok: false, status: 403, message: 'Patient access denied' };
  const membership = await getMembership(req.familyId, userId);
  if (!membership) return { ok: false, status: 403, message: 'Active family membership required' };
  req.membership = membership;
  return { ok: true };
}

router.get('/', requireFamilyScope, audit('patient.list', 'patient'), async (req, res, next) => {
  try {
    const userId = req.auth?.userId || req.headers['x-user-id'];
    const patients = await patientModel.listByFamily(req.familyId);
    if (!userId) return res.json({ data: patients, meta: { count: patients.length } });
    // external auth will control access later; for now membership-scoped visibility
    const membership = await getMembership(req.familyId, userId);
    if (!membership) return res.status(403).json({ error: { code: 'forbidden', message: 'Active family membership required' } });
    res.json({ data: patients, meta: { count: patients.length, scoped: true } });
  } catch (err) { next(err); }
});

router.post('/', requireFamilyScope, audit('patient.create', 'patient'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const legalName = body.legal_name || body.legalName;
    if (!legalName || !String(legalName).trim()) return validationError(res, 'legal_name is required');
    const actorUserId = req.auth?.userId || req.headers['x-user-id'] || body.actor_user_id || null;
    const patient = await patientModel.create(req.familyId, {
      ...body,
      legal_name: String(legalName).trim(),
      preferred_name: body.preferred_name ?? body.preferredName ?? null,
      date_of_birth: body.date_of_birth ?? body.dateOfBirth ?? null,
      blood_group: body.blood_group ?? body.bloodGroup ?? null,
      actor_user_id: actorUserId,
    });
    res.status(201).json({ data: patient });
  } catch (err) { next(err); }
});

router.get('/:id', requireFamilyScope, audit('patient.read', 'patient'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const patient = await patientModel.getById(req.familyId, req.params.id);
    if (!patient) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: patient });
  } catch (err) { next(err); }
});

router.put('/:id', requireFamilyScope, audit('patient.update', 'patient'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const body = req.body || {};
    const patient = await patientModel.update(req.familyId, req.params.id, {
      ...body,
      legal_name: body.legal_name ?? body.legalName,
      preferred_name: body.preferred_name ?? body.preferredName,
      date_of_birth: body.date_of_birth ?? body.dateOfBirth,
      blood_group: body.blood_group ?? body.bloodGroup,
      actor_user_id: req.auth?.userId || req.headers['x-user-id'] || body.actor_user_id || null,
    });
    if (!patient) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: patient });
  } catch (err) { next(err); }
});

router.delete('/:id', requireFamilyScope, audit('patient.delete', 'patient'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const deleted = await patientModel.softDelete(req.familyId, req.params.id, req.auth?.userId || req.headers['x-user-id'] || req.body?.actor_user_id || null);
    if (!deleted) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: deleted, message: 'Patient deleted' });
  } catch (err) { next(err); }
});

module.exports = router;
