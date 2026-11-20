const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { requirePatientAccess, resolveFamilyAccess, enforcementActive, can } = require('../middleware/rbac');
const patientModel = require('../models/patientModel');
const caseModel = require('../models/caseModel');

router.use(authContext({ required: false }));

async function ensureCaseAccess(req, res, caseId, permission = 'clinical:read') {
  const c = await caseModel.getCaseById(req.familyId, caseId);
  if (!c) { res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } }); return null; }
  const access = await requirePatientAccess(req, c.patient_id, permission);
  if (!access.ok) { res.status(access.status).json({ error: { code: access.code, message: access.message } }); return null; }
  return c;
}

router.get('/', requireFamilyScope, audit('case.list', 'case'), async (req, res, next) => {
  try {
    const { patient_id, status, speciality_id } = req.query || {};
    if (!patient_id) return res.status(400).json({ error: { code: 'validation_error', message: 'patient_id query parameter is required' } });
    const access = await requirePatientAccess(req, patient_id, 'clinical:read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const rows = await caseModel.listCases(req.familyId, { patient_id, status, speciality_id });
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (e) { next(e); }
});

router.post('/', requireFamilyScope, audit('case.create', 'case'), async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!body.patient_id) return res.status(400).json({ error: { code: 'validation_error', message: 'patient_id is required' } });
    if (!body.title || !String(body.title).trim()) return res.status(400).json({ error: { code: 'validation_error', message: 'title is required' } });
    const access = await requirePatientAccess(req, body.patient_id, 'clinical:write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const c = await caseModel.createCase(req.familyId, body.patient_id, body, actorId);
    res.status(201).json({ data: c });
  } catch (e) { next(e); }
});

router.get('/:id', requireFamilyScope, audit('case.read', 'case'), async (req, res, next) => {
  try {
    const c = await ensureCaseAccess(req, res, req.params.id, 'clinical:read');
    if (!c) return;
    res.json({ data: c });
  } catch (e) { next(e); }
});

router.patch('/:id', requireFamilyScope, audit('case.update', 'case'), async (req, res, next) => {
  try {
    const existing = await ensureCaseAccess(req, res, req.params.id, 'clinical:write');
    if (!existing) return;
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const c = await caseModel.updateCase(req.familyId, req.params.id, req.body || {}, actorId);
    res.json({ data: c });
  } catch (e) { next(e); }
});

router.post('/:id/close', requireFamilyScope, audit('case.close', 'case'), async (req, res, next) => {
  try {
    const existing = await ensureCaseAccess(req, res, req.params.id, 'clinical:write');
    if (!existing) return;
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const c = await caseModel.closeCase(req.familyId, req.params.id, req.body || {}, actorId);
    res.json({ data: c });
  } catch (e) { next(e); }
});

router.post('/:id/reopen', requireFamilyScope, audit('case.reopen', 'case'), async (req, res, next) => {
  try {
    const existing = await ensureCaseAccess(req, res, req.params.id, 'clinical:write');
    if (!existing) return;
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const c = await caseModel.reopenCase(req.familyId, req.params.id, req.body || {}, actorId);
    res.json({ data: c });
  } catch (e) { next(e); }
});

router.get('/:id/timeline', requireFamilyScope, audit('case.timeline', 'case'), async (req, res, next) => {
  try {
    const existing = await ensureCaseAccess(req, res, req.params.id, 'clinical:read');
    if (!existing) return;
    res.json({ data: await caseModel.getCaseTimeline(req.familyId, req.params.id) });
  } catch (e) { next(e); }
});

router.post('/:id/specialities', requireFamilyScope, audit('case.speciality.link', 'case'), async (req, res, next) => {
  try {
    const existing = await ensureCaseAccess(req, res, req.params.id, 'clinical:write');
    if (!existing) return;
    const speciality_id = req.body?.speciality_id;
    if (!speciality_id) return res.status(400).json({ error: { code: 'validation_error', message: 'speciality_id is required' } });
    const row = await caseModel.linkCaseSpeciality(req.params.id, speciality_id, !!req.body?.is_primary);
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    await caseModel.addHistory(req.familyId, existing.patient_id, req.params.id, 'case', req.params.id, actorId, 'speciality_linked', null, { speciality_id, is_primary: !!req.body?.is_primary });
    res.status(201).json({ data: row });
  } catch (e) { next(e); }
});

router.delete('/:id/specialities/:specialityId', requireFamilyScope, audit('case.speciality.unlink', 'case'), async (req, res, next) => {
  try {
    const existing = await ensureCaseAccess(req, res, req.params.id, 'clinical:write');
    if (!existing) return;
    const row = await caseModel.unlinkCaseSpeciality(req.params.id, req.params.specialityId);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Link not found' } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    await caseModel.addHistory(req.familyId, existing.patient_id, req.params.id, 'case', req.params.id, actorId, 'speciality_unlinked', null, { speciality_id: req.params.specialityId });
    res.json({ data: row });
  } catch (e) { next(e); }
});

router.post('/:id/providers', requireFamilyScope, audit('case.provider.link', 'case'), async (req, res, next) => {
  try {
    const existing = await ensureCaseAccess(req, res, req.params.id, 'clinical:write');
    if (!existing) return;
    const provider_id = req.body?.provider_id;
    const link_role = req.body?.link_role || 'consulting';
    if (!provider_id) return res.status(400).json({ error: { code: 'validation_error', message: 'provider_id is required' } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await caseModel.linkCaseProvider(req.familyId, existing.patient_id, req.params.id, provider_id, link_role, req.body || {}, actorId);
    res.status(201).json({ data: row });
  } catch (e) { next(e); }
});

router.delete('/:id/providers/:linkId', requireFamilyScope, audit('case.provider.unlink', 'case'), async (req, res, next) => {
  try {
    const existing = await ensureCaseAccess(req, res, req.params.id, 'clinical:write');
    if (!existing) return;
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await caseModel.unlinkCaseProvider(req.familyId, req.params.id, req.params.linkId, actorId);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Provider link not found' } });
    res.json({ data: row });
  } catch (e) { next(e); }
});

module.exports = router;
