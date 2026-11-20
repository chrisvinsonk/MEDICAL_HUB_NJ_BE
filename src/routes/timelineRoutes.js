const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { requirePatientAccess } = require('../middleware/rbac');
const timelineModel = require('../models/timelineModel');

router.use(authContext({ required: false }));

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

router.get('/:patientId/timeline', requireFamilyScope, audit('patient.timeline', 'timeline'), async (req, res, next) => {
  try {
    const access = await requirePatientAccess(req, req.params.patientId, 'clinical:read');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const { limit = 50, offset = 0, case_id } = req.query || {};
    const clinical = await timelineModel.listClinicalTimeline(req.familyId, req.params.patientId, { limit, offset, case_id: case_id || null });
    let docEvents = await fetchDocumentEvents(req.familyId, req.params.patientId);
    if (case_id) docEvents = docEvents.filter(d => String(d.case_id || '') === String(case_id));

    const toD = (v) => { if(!v) return ''; if(v instanceof Date) return v.toISOString().slice(0,10); const s=String(v); return s.length>=10?s.slice(0,10):s; };
    const toS = (v) => { if(!v) return ''; if(v instanceof Date) return v.toISOString(); return String(v); };
    const merged = [...clinical.data, ...docEvents].sort((a,b) => {
      const am = a.date_missing ? 1 : 0, bm = b.date_missing ? 1 : 0;
      if (am !== bm) return am - bm;
      const ad = toD(a.event_date);
      const bd = toD(b.event_date);
      if (ad !== bd) return toS(bd).localeCompare(toS(ad));
      const ac = toS(a.created_at);
      const bc = toS(b.created_at);
      if (ac !== bc) return bc.localeCompare(ac);
      return toS(b.source_id).localeCompare(toS(a.source_id));
    });

    res.json({ data: merged, meta: { ...clinical.meta, documents_merged: docEvents.length, sort: 'event_date_desc_missing_last', note: 'Clinical events paginated from Clinical API; document events merged when document service reachable.' } });
  } catch (e) { next(e); }
});

module.exports = router;
