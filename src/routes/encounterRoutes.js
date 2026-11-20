const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { requirePatientAccess } = require('../middleware/rbac');
const patientModel = require('../models/patientModel');
const encounterModel = require('../models/encounterModel');

router.use(authContext({ required: false }));

router.get('/patient/:patientId', requireFamilyScope, audit('encounter.list', 'encounter'), async (req, res, next) => {
  try {
    const access = await requirePatientAccess(req, req.params.patientId, 'clinical:read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const rows = await encounterModel.listByPatient(req.familyId, req.params.patientId, { case_id: req.query.case_id || null });
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (e) { next(e); }
});

router.post('/', requireFamilyScope, audit('encounter.create', 'encounter'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const patientId = body.patient_id || body.patientId;
    if (!patientId) return res.status(400).json({ error: { code: 'validation_error', message: 'patient_id is required' } });
    if (!body.facility_id) return res.status(400).json({ error: { code: 'validation_error', message: 'facility_id (hospital/facility) is required' } });
    if (!body.provider_id) return res.status(400).json({ error: { code: 'validation_error', message: 'provider_id (doctor) is required' } });
    if (!body.encounter_date && !body.start_at) return res.status(400).json({ error: { code: 'validation_error', message: 'encounter_date or start_at is required' } });
    if (body.end_at && body.start_at && new Date(body.end_at) < new Date(body.start_at)) return res.status(400).json({ error: { code: 'validation_error', message: 'end_at cannot be before start_at' } });
    if (body.end_date && body.encounter_date && body.end_date < body.encounter_date) return res.status(400).json({ error: { code: 'validation_error', message: 'end_date cannot be before encounter_date' } });
    const access = await requirePatientAccess(req, patientId, 'clinical:write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await encounterModel.create(req.familyId, patientId, { ...body, patient_id: undefined, patientId: undefined }, actorId);
    res.status(201).json({ data: row });
  } catch (e) { next(e); }
});

router.get('/:id', requireFamilyScope, audit('encounter.read', 'encounter'), async (req, res, next) => {
  try {
    const row = await encounterModel.getById(req.familyId, req.params.id);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Encounter not found' } });
    const access = await requirePatientAccess(req, row.patient_id, 'clinical:read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.patch('/:id', requireFamilyScope, audit('encounter.update', 'encounter'), async (req, res, next) => {
  try {
    const existing = await encounterModel.getById(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Encounter not found' } });
    const access = await requirePatientAccess(req, existing.patient_id, 'clinical:write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const body = req.body || {};
    if (body.end_at && body.start_at && new Date(body.end_at) < new Date(body.start_at)) return res.status(400).json({ error: { code: 'validation_error', message: 'end_at cannot be before start_at' } });
    if (body.end_date && body.encounter_date && body.end_date < body.encounter_date) return res.status(400).json({ error: { code: 'validation_error', message: 'end_date cannot be before encounter_date' } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await encounterModel.update(req.familyId, req.params.id, body, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/:id/cancel', requireFamilyScope, audit('encounter.cancel', 'encounter'), async (req, res, next) => {
  try {
    const existing = await encounterModel.getById(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Encounter not found' } });
    const access = await requirePatientAccess(req, existing.patient_id, 'clinical:write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await encounterModel.cancel(req.familyId, req.params.id, actorId, req.body?.reason || null);
    res.json({ data: row });
  } catch (e) { next(e); }
});

module.exports = router;
