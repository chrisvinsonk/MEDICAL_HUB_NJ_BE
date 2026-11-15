const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership } = require('../middleware/authorization');
const caseModel = require('../models/caseModel');
const patientModel = require('../models/patientModel');
const encounterModel = require('../models/encounterModel');

async function fetchDocumentsByTarget(familyId, targetType, targetIds = []) {
  const ids = (targetIds || []).filter(Boolean);
  if (!ids.length) return [];
  const base = process.env.DOCUMENT_SERVICE_URL || process.env.DOCUMENT_SERVICE_BASE_URL;
  if (!base) return [];
  try {
    const qs = new URLSearchParams({ familyId, target_type: targetType, target_ids: ids.join(',') });
    const url = `${String(base).replace(/\/$/, '')}/v1/documents?${qs.toString()}`;
    const headers = { 'x-family-id': String(familyId) };
    if (process.env.DOCUMENT_SERVICE_TOKEN) headers['authorization'] = `Bearer ${process.env.DOCUMENT_SERVICE_TOKEN}`;
    const resp = await fetch(url, { headers });
    if (!resp.ok) return [];
    const json = await resp.json();
    return Array.isArray(json?.data) ? json.data : [];
  } catch { return []; }
}

router.use(authContext({ required: false }));

async function ensurePatientAccess(req, res, patientId, _mode = 'read') {
  const userId = req.auth?.userId || req.headers['x-user-id'];
  if (!userId) return { ok: true, devBypass: true }; // dev scaffold fallback
  const membership = await getMembership(req.familyId, userId);
  if (!membership) return { ok: false, status: 403, message: 'Active family membership required' };
  const patient = await patientModel.getById(req.familyId, patientId);
  if (!patient) return { ok: false, status: 404, message: 'Patient not found' };
  req.membership = membership; return { ok: true, patient };
}

router.get('/', requireFamilyScope, audit('case.list', 'medical_case'), async (req, res, next) => {
  try {
    const patientId = req.query.patient_id || req.query.patientId || null;
    if (patientId) {
      const access = await ensurePatientAccess(req, res, patientId, 'read');
      if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    }
    let rows = await caseModel.listCases(req.familyId, { patient_id: patientId, status: req.query.status || null, speciality_id: req.query.speciality_id || null });
    // external auth will handle fine-grained access later; family membership scopes visibility
    const userId = req.auth?.userId || req.headers['x-user-id'];
    if (!patientId && userId) {
      const membership = await getMembership(req.familyId, userId);
      if (!membership) return res.status(403).json({ error: { code: 'forbidden', message: 'Active family membership required' } });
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

router.get('/:id/timeline', requireFamilyScope, audit('case.timeline', 'medical_case'), async (req, res, next) => {
  try {
    const existing = await caseModel.getCase(req.familyId, req.params.id);
    if (!existing) return res.status(404).json({ error: { code: 'not_found', message: 'Case not found' } });
    const access = await ensurePatientAccess(req, res, existing.patient_id, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const encounters = await encounterModel.listByPatient(req.familyId, existing.patient_id, { case_id: existing.id });
    const encounterIds = encounters.map(e => e.id);
    const [encounterDocs, caseDocs] = await Promise.all([
      fetchDocumentsByTarget(req.familyId, 'encounter', encounterIds),
      fetchDocumentsByTarget(req.familyId, 'case', [existing.id]),
    ]);
    const byEncounter = new Map();
    for (const d of encounterDocs) {
      const tid = String(d.link_target_id || '');
      if (!tid) continue;
      if (!byEncounter.has(tid)) byEncounter.set(tid, []);
      const arr = byEncounter.get(tid);
      if (!arr.some(x => x.id === d.id)) arr.push(d);
    }
    const linkedDocIds = new Set(encounterDocs.map(d => d.id));
    const caseOnlyDocs = caseDocs.filter(d => !linkedDocIds.has(d.id));
    const items = encounters.map(e => ({
      kind: 'encounter',
      id: e.id,
      event_date: e.encounter_date || (e.start_at ? String(e.start_at).slice(0, 10) : null),
      sort_at: e.encounter_date || e.start_at || e.created_at || null,
      encounter: e,
      documents: (byEncounter.get(String(e.id)) || []).sort((a,b)=> String(a.document_date||a.created_at||'').localeCompare(String(b.document_date||b.created_at||'')) || String(a.title||'').localeCompare(String(b.title||''))),
    }));
    const unlinkedCaseItems = caseOnlyDocs.map(d => ({
      kind: 'document',
      id: d.id,
      event_date: d.document_date || (d.created_at ? String(d.created_at).slice(0,10) : null),
      sort_at: d.document_date || d.created_at || null,
      encounter: null,
      documents: [d],
    }));
    const data = [...items, ...unlinkedCaseItems].sort((a,b)=>{
      const ad = a.event_date || '', bd = b.event_date || '';
      if (!ad && bd) return 1; if (ad && !bd) return -1;
      if (ad !== bd) return bd.localeCompare(ad);
      return String(b.sort_at||'').localeCompare(String(a.sort_at||''));
    });
    res.json({ data, meta: { count: data.length, case_id: existing.id, patient_id: existing.patient_id, documents_total: encounterDocs.length + caseOnlyDocs.length } });
  } catch (e) { next(e); }
});

module.exports = router;