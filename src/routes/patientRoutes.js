const router = require('express').Router();
const patientModel = require('../models/patientModel');
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { resolveFamilyAccess, requirePatientAccess, enforcementActive, can } = require('../middleware/rbac');

router.use(authContext({ required: process.env.NODE_ENV === 'production' }));

function validationError(res, message) {
  return res.status(400).json({ error: { code: 'validation_error', message } });
}

router.get('/', requireFamilyScope, audit('patient.list', 'patient'), async (req, res, next) => {
  try {
    const access = await resolveFamilyAccess(req, req.familyId);
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    if (enforcementActive(req) && !can(access.role, 'patient:read')) {
      return res.status(403).json({ error: { code: 'forbidden', message: 'Insufficient permissions' } });
    }
    const rows = await patientModel.listByFamily(req.familyId);
    res.json({ data: rows, meta: { count: rows.length, familyId: req.familyId } });
  } catch (err) { next(err); }
});

router.post('/', requireFamilyScope, audit('patient.create', 'patient'), async (req, res, next) => {
  try {
    const access = await resolveFamilyAccess(req, req.familyId);
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    if (enforcementActive(req) && !can(access.role, 'patient:write')) {
      return res.status(403).json({ error: { code: 'forbidden', message: 'Insufficient permissions' } });
    }
    const body = req.body || {};
    if (!req.familyId) return validationError(res, 'family_id is required');
    if (!body.legal_name || !String(body.legal_name).trim()) return validationError(res, 'legal_name is required');
    const patient = await patientModel.create(req.familyId, body);
    res.status(201).json({ data: patient });
  } catch (err) { next(err); }
});

router.get('/:id', requireFamilyScope, audit('patient.read', 'patient'), async (req, res, next) => {
  try {
    const access = await requirePatientAccess(req, req.params.id, 'patient:read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const patient = await patientModel.getById(req.familyId, req.params.id);
    if (!patient) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: patient });
  } catch (err) { next(err); }
});

router.put('/:id', requireFamilyScope, audit('patient.update', 'patient'), async (req, res, next) => {
  try {
    const access = await requirePatientAccess(req, req.params.id, 'patient:write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const patient = await patientModel.update(req.familyId, req.params.id, req.body || {});
    if (!patient) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: patient });
  } catch (err) { next(err); }
});

router.delete('/:id', requireFamilyScope, audit('patient.delete', 'patient'), async (req, res, next) => {
  try {
    const access = await requirePatientAccess(req, req.params.id, 'patient:write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const patient = await patientModel.softDelete(req.familyId, req.params.id);
    if (!patient) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: { id: patient.id, deleted: true } });
  } catch (err) { next(err); }
});

module.exports = router;
