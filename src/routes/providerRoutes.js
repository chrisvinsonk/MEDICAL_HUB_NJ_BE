const router = require('express').Router();
const { authContext } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { requireAdminMembership } = require('../middleware/authorization');
const providerModel = require('../models/providerModel');

router.use(authContext({ required: false }));

// Facilities
router.get('/facilities', audit('provider.facilities.list', 'facility'), async (req, res, next) => {
  try { const rows = await providerModel.listFacilities({ active: req.query.active, facility_type: req.query.facility_type }); res.json({ data: rows, meta: { count: rows.length } }); } catch (e) { next(e); }
});
router.post('/facilities', requireAdminMembership(), audit('provider.facilities.create', 'facility'), async (req, res, next) => {
  try { if (!req.body?.name || !String(req.body.name).trim()) return res.status(400).json({ error: { code: 'validation_error', message: 'name is required' } }); const actorId = req.auth?.userId || req.headers['x-user-id'] || null; const row = await providerModel.createFacility(req.body, actorId); res.status(201).json({ data: row }); } catch (e) { next(e); }
});
router.patch('/facilities/:id', requireAdminMembership(), audit('provider.facilities.update', 'facility'), async (req, res, next) => {
  try { const actorId = req.auth?.userId || req.headers['x-user-id'] || null; const row = await providerModel.updateFacility(req.params.id, req.body || {}, actorId); if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Facility not found' } }); res.json({ data: row }); } catch (e) { next(e); }
});
router.delete('/facilities/:id', requireAdminMembership(), audit('provider.facilities.delete', 'facility'), async (req, res, next) => {
  try {
    const row = await providerModel.deleteFacility(req.params.id);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Facility not found' } });
    res.json({ data: row, message: 'Facility deleted' });
  } catch (e) {
    if (e && (e.code === '23503' || e.code === '23001')) return res.status(409).json({ error: { code: 'conflict', message: 'Cannot delete facility because it is in use. Remove references or deactivate it instead.' } });
    next(e);
  }
});

// Providers (FHR-032/033)
router.get('/', audit('provider.list', 'provider'), async (req, res, next) => {
  try { const rows = await providerModel.listProviders({ active: req.query.active, provider_type: req.query.provider_type, speciality_id: req.query.speciality_id, q: req.query.q }); res.json({ data: rows, meta: { count: rows.length } }); } catch (e) { next(e); }
});
router.post('/', requireAdminMembership(), audit('provider.create', 'provider'), async (req, res, next) => {
  try {
    if (!req.body?.name || !String(req.body.name).trim()) return res.status(400).json({ error: { code: 'validation_error', message: 'name is required' } });
    if (!req.body?.provider_type) return res.status(400).json({ error: { code: 'validation_error', message: 'provider_type is required' } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const row = await providerModel.createProvider(req.body, actorId);
    res.status(201).json({ data: row });
  } catch (e) { next(e); }
});
router.get('/:id', audit('provider.read', 'provider'), async (req, res, next) => {
  try { const row = await providerModel.getProvider(req.params.id); if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Provider not found' } }); res.json({ data: row }); } catch (e) { next(e); }
});
router.patch('/:id', requireAdminMembership(), audit('provider.update', 'provider'), async (req, res, next) => {
  try { const actorId = req.auth?.userId || req.headers['x-user-id'] || null; const row = await providerModel.updateProvider(req.params.id, req.body || {}, actorId); if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Provider not found' } }); res.json({ data: row }); } catch (e) { next(e); }
});
router.post('/:id/specialities', requireAdminMembership(), audit('provider.speciality.link', 'provider'), async (req, res, next) => {
  try { if (!req.body?.speciality_id) return res.status(400).json({ error: { code: 'validation_error', message: 'speciality_id is required' } }); const row = await providerModel.linkProviderSpeciality(req.params.id, req.body.speciality_id, !!req.body.is_primary); if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Provider not found' } }); res.json({ data: row }); } catch (e) { next(e); }
});
router.delete('/:id', requireAdminMembership(), audit('provider.delete', 'provider'), async (req, res, next) => {
  try {
    const row = await providerModel.deleteProvider(req.params.id);
    if (!row) return res.status(404).json({ error: { code: 'not_found', message: 'Doctor/provider not found' } });
    res.json({ data: row, message: 'Doctor deleted' });
  } catch (e) {
    if (e && (e.code === '23503' || e.code === '23001')) return res.status(409).json({ error: { code: 'conflict', message: 'Cannot delete doctor because they are in use (e.g. linked to encounters/cases). Remove references or deactivate instead.' } });
    next(e);
  }
});

module.exports = router;