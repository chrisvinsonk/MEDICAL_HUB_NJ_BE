const router = require('express').Router();
const patientModel = require('../models/patientModel');
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');

// Auth context scaffold: required in production, optional-but-preferred in dev (headers/token)
router.use(authContext({ required: process.env.NODE_ENV === 'production' }));

function validationError(res, message) {
  return res.status(400).json({ error: { code: 'validation_error', message } });
}

router.get('/', requireFamilyScope, audit('patient.list', 'patient'), async (req, res, next) => {
  try {
    const patients = await patientModel.listByFamily(req.familyId);
    res.json({ data: patients, meta: { count: patients.length } });
  } catch (err) { next(err); }
});

router.get('/:id', requireFamilyScope, audit('patient.read', 'patient'), async (req, res, next) => {
  try {
    const patient = await patientModel.getById(req.familyId, req.params.id);
    if (!patient) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: patient });
  } catch (err) { next(err); }
});

router.post('/', requireFamilyScope, audit('patient.create', 'patient'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const legalName = body.legal_name || body.legalName;
    if (!legalName || !String(legalName).trim()) return validationError(res, 'legal_name is required');
    const patient = await patientModel.create(req.familyId, {
      ...body,
      legal_name: String(legalName).trim(),
      preferred_name: body.preferred_name ?? body.preferredName ?? null,
      date_of_birth: body.date_of_birth ?? body.dateOfBirth ?? null,
      blood_group: body.blood_group ?? body.bloodGroup ?? null,
      actor_user_id: req.auth?.userId || body.actor_user_id || null,
    });
    res.status(201).json({ data: patient });
  } catch (err) { next(err); }
});

router.put('/:id', requireFamilyScope, audit('patient.update', 'patient'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const patient = await patientModel.update(req.familyId, req.params.id, {
      ...body,
      legal_name: body.legal_name ?? body.legalName,
      preferred_name: body.preferred_name ?? body.preferredName,
      date_of_birth: body.date_of_birth ?? body.dateOfBirth,
      blood_group: body.blood_group ?? body.bloodGroup,
      actor_user_id: req.auth?.userId || body.actor_user_id || null,
    });
    if (!patient) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: patient });
  } catch (err) { next(err); }
});

router.delete('/:id', requireFamilyScope, audit('patient.delete', 'patient'), async (req, res, next) => {
  try {
    const deleted = await patientModel.softDelete(req.familyId, req.params.id, req.auth?.userId || req.body?.actor_user_id || null);
    if (!deleted) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: deleted, message: 'Patient deleted' });
  } catch (err) { next(err); }
});

module.exports = router;
