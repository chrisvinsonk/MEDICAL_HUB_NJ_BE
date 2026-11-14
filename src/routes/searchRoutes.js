const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getPatientAccessGrant } = require('../middleware/authorization');
const timelineModel = require('../models/timelineModel');

router.use(authContext({ required: false }));

async function filterByPatientAccess(req, rows) {
  const userId = req.auth?.userId || req.headers['x-user-id'];
  if (!userId) return rows;
  const out = [];
  for (const r of rows) {
    if (r.entity_type === 'provider') { out.push(r); continue; }
    const pid = r.patient_id || r.entity_id;
    if (!pid) continue;
    const grant = await getPatientAccessGrant(pid, userId);
    if (grant) out.push(r);
  }
  return out;
}

async function searchDocuments(familyId, q) {
  const base = process.env.DOCUMENT_SERVICE_URL || process.env.DOCUMENT_SERVICE_BASE_URL;
  if (!base) return [];
  try {
    const url = `${String(base).replace(/\/$/, '')}/v1/documents?familyId=${encodeURIComponent(familyId)}`;
    const headers = { 'x-family-id': String(familyId) };
    if (process.env.DOCUMENT_SERVICE_TOKEN) headers['authorization'] = `Bearer ${process.env.DOCUMENT_SERVICE_TOKEN}`;
    const resp = await fetch(url, { headers });
    if (!resp.ok) return [];
    const json = await resp.json();
    const docs = Array.isArray(json?.data) ? json.data : [];
    const needle = String(q || '').toLowerCase();
    return docs.filter(d => [d.title, d.category, d.notes, ...(d.tags||[])].some(v => String(v||'').toLowerCase().includes(needle)))
      .map(d => ({ entity_type: 'document', entity_id: d.id, patient_id: d.patient_id || null, title: d.title || 'Document', snippet: [d.category, d.notes].filter(Boolean).join(' · '), updated_at: d.updated_at, meta: { category: d.category, status: d.status } }));
  } catch { return []; }
}

router.get('/', requireFamilyScope, audit('search.query', 'search'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ data: [], meta: { q, count: 0, note: 'Provide q (min 2 chars)' } });
    const limit = req.query.limit || 20;
    const clinical = await timelineModel.searchClinical(req.familyId, q, { limit });
    const scoped = await filterByPatientAccess(req, clinical);
    const docs = await searchDocuments(req.familyId, q);
    // filter docs by patient access when user-scoped
    const docsScoped = await filterByPatientAccess(req, docs);
    const data = [...scoped, ...docsScoped].slice(0, Math.min(parseInt(limit,10)||20, 100));
    res.json({ data, meta: { q, count: data.length, sources: ['clinical-api','document-service-optional'] } });
  } catch (e) { next(e); }
});

module.exports = router;
