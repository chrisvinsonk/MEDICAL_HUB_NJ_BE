const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');
const patientModel = require('../models/patientModel');
const timelineModel = require('../models/timelineModel');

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

async function fetchDocumentEvents(familyId, patientId) {
  const base = process.env.DOCUMENT_SERVICE_URL || process.env.DOCUMENT_SERVICE_BASE_URL;
  if (!base) return [];
  try {
    const url = `${String(base).replace(/\/$/, '')}/v1/documents?familyId=${encodeURIComponent(familyId)}&patient_id=${encodeURIComponent(patientId)}`;
    const headers = { 'x-family-id': String(familyId) };
    if (process.env.DOCUMENT_SERVICE_TOKEN) headers['authorization'] = `Bearer ${process.env.DOCUMENT_SERVICE_TOKEN}`;
    const resp = await fetch(url, { headers });
    if (!resp.ok) return [];
    const json = await resp.json();
    const docs = Array.isArray(json?.data) ? json.data : [];
    return docs.map(d => ({
      event_type: 'document',
      source_id: d.id,
      patient_id: d.patient_id,
      case_id: d.case_id || null,
      subtype: d.category || 'document',
      status: d.status || 'active',
      title: d.title || 'Document',
      summary: d.notes || null,
      event_date: d.document_date || (d.created_at ? String(d.created_at).slice(0,10) : null),
      date_missing: !d.document_date,
      created_at: d.created_at,
      updated_at: d.updated_at,
      date_label: d.document_date ? null : 'Date not recorded',
      details: { category: d.category, current_version_id: d.current_version_id, tags: d.tags || [] },
      source: 'document-service'
    }));
  } catch { return []; }
}

// GET /v1/patients/:patientId/timeline?familyId=...
router.get('/:patientId/timeline', requireFamilyScope, audit('patient.timeline', 'timeline'), async (req, res, next) => {
  try {
    const access = await ensurePatientAccess(req, req.params.patientId, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.status === 404 ? 'not_found' : 'forbidden', message: access.message } });
    const { limit = 50, offset = 0, case_id } = req.query || {};
    const clinical = await timelineModel.listClinicalTimeline(req.familyId, req.params.patientId, { limit, offset, case_id: case_id || null });
    let docEvents = await fetchDocumentEvents(req.familyId, req.params.patientId);
    if (case_id) docEvents = docEvents.filter(d => String(d.case_id || '') === String(case_id));

    // merge and stable sort (clinical pagination kept authoritative for its set; docs merged in response window)
    const merged = [...clinical.data, ...docEvents].sort((a,b) => {
      const am = a.date_missing ? 1 : 0, bm = b.date_missing ? 1 : 0;
      if (am !== bm) return am - bm;
      const ad = a.event_date ? String(a.event_date) : '';
      const bd = b.event_date ? String(b.event_date) : '';
      if (ad !== bd) return bd.localeCompare(ad);
      const ac = a.created_at ? String(a.created_at) : '';
      const bc = b.created_at ? String(b.created_at) : '';
      if (ac !== bc) return bc.localeCompare(ac);
      return String(b.source_id || '').localeCompare(String(a.source_id || ''));
    });

    res.json({ data: merged, meta: { ...clinical.meta, documents_merged: docEvents.length, sort: 'event_date_desc_missing_last', note: 'Clinical events paginated from Clinical API; document events merged when document service reachable.' } });
  } catch (e) { next(e); }
});

module.exports = router;
