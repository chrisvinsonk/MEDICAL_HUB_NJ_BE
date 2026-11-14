const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');
const caseModel = require('../models/caseModel');
const patientModel = require('../models/patientModel');

router.use(authContext({ required: false }));

async function ensurePatientAccess(req, res, patientId, mode = 'read') {
  const userId = req.auth?.userId || req.headers['x-user-id'];
  if (!userId) return { ok: true, devBypass: true }; // dev scaffold fallback
  const membership = await getMembership(req.familyId, userId);
  if (!membership) return { ok: false, status: 403, message: 'Active family membership required' };
  const patient = await patientModel.getById(req.familyId, patientId);
  if (!patient) return { ok: false, status: 404, message: 'Patient not found' };
  const grant = await getPatientAccessGrant(patientId, userId);
  if (!grant || String(grant.family_id) !== String(req.familyId)) return { ok: false, status: 403, message: 'No explicit patient access grant' };
  if (mode === 'write' && !(grant.access_level === 'write' || grant.access_level === 'manage' || grant.can_edit_clinical)) return { ok: false, status: 403, message: 'Write access denied' };
  req.membership = membership; req.patientGrant = grant; return { ok: true, patient };
}

router.get('/', requireFamilyScope, audit('case.list', 'medical_case'), async (req, res, next) => {
  try {
    const patientId = req.query.patient_id || req.query.patientId || null;
    if (patientId) {
      const access = await ensurePatientAccess(req, res, patientId, 'read');
      if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    }
    let rows = await caseModel.listCases(req.familyId, { patient_id: patientId, status: req.query.status || null, speciality_id: req.query.speciality_id || null });
    // if no patient filter and user context present, filter to accessible patients only
    const userId = req.auth?.userId || req.headers['x-user-id'];
    if (!patientId && userId) {
      const filtered = [];
      for (const c of rows) {
        const grant = await getPatientAccessGrant(c.patient_id, userId);
        if (grant) filtered.push(c);
      }
      rows = filtered;
    }
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (e) { next(e); }
});

router.post('/', requireFamilyScope, audit('case.create', 'medical_case'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const patientId = body.patient_id || body.patientId;
    if (!patientId) return res.status(400).json({ error: { code: 'validation_error', message: 'patient_id is required' } });
    if (!body.title || !String(body.title).trim()) return res.status(400).json({ error: { code: 'validation_error', message: 'title is required' } });
    const access = await ensurePatientAccess(req, res, patientId, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await caseModel.createCase(req.familyId, { ...body, patient_id: patientId }, actorId);
    res.status(201).json({ data: row });
  } catch (e) { next(e); }
});

router.get('/:id', requireFamilyScope, audit('case.read', 'medical_case'), async (req, res, next) => {
  try {
    const row = await caseModel.getCase(req.familyId, req.params.id);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } });
    const access = await ensurePatientAccess(req, res, row.patient_id, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.patch('/:id', requireFamilyScope, audit('case.update', 'medical_case'), async (req, res, next) => {
  try {
    const existing = await caseModel.getCase(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } });
    const access = await ensurePatientAccess(req, res, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await caseModel.updateCase(req.familyId, req.params.id, req.body || {}, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/:id/close', requireFamilyScope, audit('case.close', 'medical_case'), async (req, res, next) => {
  try {
    const existing = await caseModel.getCase(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } });
    const access = await ensurePatientAccess(req, res, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await caseModel.updateCase(req.familyId, req.params.id, { status: 'closed' }, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/:id/reopen', requireFamilyScope, audit('case.reopen', 'medical_case'), async (req, res, next) => {
  try {
    const existing = await caseModel.getCase(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } });
    const access = await ensurePatientAccess(req, res, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const target = req.body?.status && ['active','monitoring'].includes(req.body.status) ? req.body.status : 'active';
    const row = await caseModel.updateCase(req.familyId, req.params.id, { status: target }, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/:id/specialities', requireFamilyScope, audit('case.speciality.link', 'medical_case'), async (req, res, next) => {
  try {
    const existing = await caseModel.getCase(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } });
    const access = await ensurePatientAccess(req, res, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    if (!req.body?.speciality_id) return res.status(400).json({ error: { code: 'validation_error', message: 'speciality_id is required' } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await caseModel.linkSpeciality(req.familyId, req.params.id, req.body.speciality_id, !!req.body.is_primary, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});
router.delete('/:id/specialities/:specialityId', requireFamilyScope, audit('case.speciality.unlink', 'medical_case'), async (req, res, next) => {
  try {
    const existing = await caseModel.getCase(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } });
    const access = await ensurePatientAccess(req, res, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await caseModel.unlinkSpeciality(req.familyId, req.params.id, req.params.specialityId, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/:id/providers', requireFamilyScope, audit('case.provider.link', 'medical_case'), async (req, res, next) => {
  try {
    const existing = await caseModel.getCase(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } });
    const access = await ensurePatientAccess(req, res, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    if (!req.body?.provider_id) return res.status(400).json({ error: { code: 'validation_error', message: 'provider_id is required' } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await caseModel.linkProvider(req.familyId, req.params.id, req.body, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});
router.delete('/:id/providers/:linkId', requireFamilyScope, audit('case.provider.unlink', 'medical_case'), async (req, res, next) => {
  try {
    const existing = await caseModel.getCase(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } });
    const access = await ensurePatientAccess(req, res, existing.patient_id, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await caseModel.unlinkProvider(req.familyId, req.params.id, req.params.linkId, actorId);
    res.json({ data: row });
  } catch (e) { next(e); }
});

module.exports = router;