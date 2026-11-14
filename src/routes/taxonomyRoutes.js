const router = require('express').Router();
const { authContext } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { requireAdminMembership } = require('../middleware/authorization');
const taxonomy = require('../models/taxonomyModel');

router.use(authContext({ required: false }));

// Specialities (FHR-028/029)
router.get('/specialities', audit('taxonomy.specialities.list', 'speciality'), async (req, res, next) => {
  try { const rows = await taxonomy.listSpecialities({ active: req.query.active, q: req.query.q }); res.json({ data: rows, meta: { count: rows.length } }); } catch (e) { next(e); }
});
router.post('/specialities', requireAdminMembership(), audit('taxonomy.specialities.create', 'speciality'), async (req, res, next) => {
  try {
    const name = (req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: { code: 'validation_error', message: 'name is required' } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await taxonomy.createSpeciality(req.body, actorId);
    res.status(201).json({ data: row });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: { code: 'conflict', message: 'Duplicate speciality name/alias' } });
    next(e);
  }
});
router.get('/specialities/:id', audit('taxonomy.specialities.read', 'speciality'), async (req, res, next) => {
  try { const row = await taxonomy.getSpeciality(req.params.id); if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Speciality not found' } }); res.json({ data: row }); } catch (e) { next(e); }
});
router.patch('/specialities/:id', requireAdminMembership(), audit('taxonomy.specialities.update', 'speciality'), async (req, res, next) => {
  try {
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await taxonomy.updateSpeciality(req.params.id, req.body || {}, actorId);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Speciality not found' } });
    res.json({ data: row });
  } catch (e) { if (e.code === '23505') return res.status(409).json({ error: { code: 'conflict', message: 'Duplicate speciality name/alias' } }); next(e); }
});
router.post('/specialities/:id/deactivate', requireAdminMembership(), audit('taxonomy.specialities.deactivate', 'speciality'), async (req, res, next) => {
  try { const actorId = req.auth?.userId || req.headers['x-user-id'] || null; const row = await taxonomy.deactivateSpeciality(req.params.id, actorId); if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Speciality not found' } }); res.json({ data: row }); } catch (e) { next(e); }
});

// Document categories (FHR-028)
router.get('/document-categories', audit('taxonomy.document_categories.list', 'document_category'), async (req, res, next) => {
  try { const rows = await taxonomy.listDocumentCategories({ active: req.query.active }); res.json({ data: rows, meta: { count: rows.length } }); } catch (e) { next(e); }
});
router.post('/document-categories', requireAdminMembership(), audit('taxonomy.document_categories.create', 'document_category'), async (req, res, next) => {
  try { const name = (req.body?.name || '').trim(); if (!name) return res.status(400).json({ error: { code: 'validation_error', message: 'name is required' } }); const actorId = req.auth?.userId || req.headers['x-user-id'] || null; const row = await taxonomy.createDocumentCategory(req.body, actorId); res.status(201).json({ data: row }); } catch (e) { if (e.code === '23505') return res.status(409).json({ error: { code: 'conflict', message: 'Duplicate document category' } }); next(e); }
});
router.patch('/document-categories/:id', requireAdminMembership(), audit('taxonomy.document_categories.update', 'document_category'), async (req, res, next) => {
  try { const actorId = req.auth?.userId || req.headers['x-user-id'] || null; const row = await taxonomy.updateDocumentCategory(req.params.id, req.body || {}, actorId); if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Document category not found' } }); res.json({ data: row }); } catch (e) { if (e.code === '23505') return res.status(409).json({ error: { code: 'conflict', message: 'Duplicate document category' } }); next(e); }
});

// Tags (FHR-028)
router.get('/tags', audit('taxonomy.tags.list', 'taxonomy_tag'), async (req, res, next) => {
  try { const rows = await taxonomy.listTags({ active: req.query.active, tag_type: req.query.tag_type }); res.json({ data: rows, meta: { count: rows.length } }); } catch (e) { next(e); }
});
router.post('/tags', requireAdminMembership(), audit('taxonomy.tags.create', 'taxonomy_tag'), async (req, res, next) => {
  try { const name = (req.body?.name || '').trim(); if (!name) return res.status(400).json({ error: { code: 'validation_error', message: 'name is required' } }); const actorId = req.auth?.userId || req.headers['x-user-id'] || null; const row = await taxonomy.createTag(req.body, actorId); res.status(201).json({ data: row }); } catch (e) { if (e.code === '23505') return res.status(409).json({ error: { code: 'conflict', message: 'Duplicate tag' } }); next(e); }
});
router.patch('/tags/:id', requireAdminMembership(), audit('taxonomy.tags.update', 'taxonomy_tag'), async (req, res, next) => {
  try { const actorId = req.auth?.userId || req.headers['x-user-id'] || null; const row = await taxonomy.updateTag(req.params.id, req.body || {}, actorId); if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Tag not found' } }); res.json({ data: row }); } catch (e) { if (e.code === '23505') return res.status(409).json({ error: { code: 'conflict', message: 'Duplicate tag' } }); next(e); }
});

module.exports = router;