const router = require('express').Router();
const familyModel = require('../models/familyModel');
const { authContext } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership } = require('../middleware/authorization');

router.use(authContext({ required: false }));

async function requireFamilyAdminIfUserContext(req, res, next) {
  try {
    const userId = req.auth?.userId || req.headers['x-user-id'];
    const familyId = req.params.id || req.params.familyId;
    if (!userId) return next(); // dev scaffold
    const membership = await getMembership(familyId, userId);
    if (!membership || !['owner', 'admin'].includes(membership.role)) {
      return res.status(403).json({ error: { code: 'forbidden', message: 'Admin/owner membership required' } });
    }
    req.membership = membership;
    next();
  } catch (err) { next(err); }
}

router.get('/', audit('family.list', 'family'), async (req, res, next) => {
  try {
    const userId = req.auth?.userId || req.headers['x-user-id'] || null;
    const rows = await familyModel.listFamiliesForUser(userId);
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (err) { next(err); }
});

router.post('/', audit('family.create', 'family'), async (req, res, next) => {
  try {
    const name = (req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: { code: 'validation_error', message: 'name is required' } });
    const family = await familyModel.createFamily(name);
    // bootstrap creator as owner membership if user context present
    const userId = req.auth?.userId || req.headers['x-user-id'] || null;
    if (userId) {
      await familyModel.addOrInviteMembership(family.id, { user_id: userId, role: 'owner', status: 'active', invited_by: userId });
    }
    res.status(201).json({ data: family });
  } catch (err) { next(err); }
});

router.get('/:id', audit('family.read', 'family'), async (req, res, next) => {
  try {
    const family = await familyModel.getFamily(req.params.id);
    if (!family) return res.status(404).json({ error: { code: 'not_found', message: 'Family not found' } });
    res.json({ data: family });
  } catch (err) { next(err); }
});

router.patch('/:id', requireFamilyAdminIfUserContext, audit('family.update', 'family'), async (req, res, next) => {
  try {
    const family = await familyModel.updateFamily(req.params.id, { name: req.body?.name?.trim(), status: req.body?.status });
    if (!family) return res.status(404).json({ error: { code: 'not_found', message: 'Family not found' } });
    res.json({ data: family });
  } catch (err) { next(err); }
});

router.delete('/:id', requireFamilyAdminIfUserContext, audit('family.delete', 'family'), async (req, res, next) => {
  try {
    const deleted = await familyModel.softDeleteFamily(req.params.id);
    if (!deleted) return res.status(404).json({ error: { code: 'not_found', message: 'Family not found' } });
    res.json({ data: deleted, message: 'Family deleted' });
  } catch (err) { next(err); }
});

// Membership management (FHR-023)
router.get('/:id/memberships', audit('family.memberships.list', 'family_membership'), async (req, res, next) => {
  try {
    const rows = await familyModel.listMemberships(req.params.id);
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (err) { next(err); }
});

router.post('/:id/memberships', requireFamilyAdminIfUserContext, audit('family.memberships.create', 'family_membership'), async (req, res, next) => {
  try {
    const { user_id, role, status } = req.body || {};
    if (!user_id) return res.status(400).json({ error: { code: 'validation_error', message: 'user_id is required' } });
    const actorUserId = req.auth?.userId || req.headers['x-user-id'] || null;
    const membership = await familyModel.addOrInviteMembership(req.params.id, { user_id, role: role || 'member', status: status || 'active', invited_by: actorUserId });
    res.status(201).json({ data: membership });
  } catch (err) { next(err); }
});

router.patch('/:id/memberships/:membershipId', requireFamilyAdminIfUserContext, audit('family.memberships.update', 'family_membership'), async (req, res, next) => {
  try {
    const actorUserId = req.auth?.userId || req.headers['x-user-id'] || null;
    const membership = await familyModel.updateMembershipRole(req.params.id, req.params.membershipId, { role: req.body?.role, status: req.body?.status, actorUserId });
    if (!membership) return res.status(404).json({ error: { code: 'not_found', message: 'Membership not found' } });
    res.json({ data: membership });
  } catch (err) { next(err); }
});

module.exports = router;
