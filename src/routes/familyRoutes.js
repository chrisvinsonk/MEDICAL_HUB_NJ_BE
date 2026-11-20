const router = require('express').Router();
const familyModel = require('../models/familyModel');
const { authContext } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { resolveFamilyAccess, requireFamilyPermission, enforcementActive, can } = require('../middleware/rbac');

router.use(authContext({ required: false }));

function requireAuthIfEnforced(req, res) {
  if (!enforcementActive(req)) return true;
  if (!req.auth?.userId) { res.status(401).json({ error: { code: 'unauthorized', message: 'Authentication required' } }); return false; }
  return true;
}

router.get('/', audit('family.list', 'family'), async (req, res, next) => {
  try {
    if (enforcementActive(req) && !req.auth?.userId) {
      return res.json({ data: [], meta: { count: 0 } });
    }
    const userId = req.auth?.userId || req.headers['x-user-id'] || null;
    const rows = await familyModel.listFamiliesForUser(userId);
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (err) { next(err); }
});

router.post('/', audit('family.create', 'family'), async (req, res, next) => {
  try {
    if (!requireAuthIfEnforced(req, res)) return;
    const name = (req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: { code: 'validation_error', message: 'name is required' } });
    const family = await familyModel.createFamily(name);
    const userId = req.auth?.userId || req.headers['x-user-id'] || null;
    if (userId) {
      await familyModel.addOrInviteMembership(family.id, { user_id: userId, role: 'owner', status: 'active', invited_by: userId });
    }
    res.status(201).json({ data: family });
  } catch (err) { next(err); }
});

router.get('/:id', audit('family.read', 'family'), async (req, res, next) => {
  try {
    const access = await resolveFamilyAccess(req, req.params.id);
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    if (enforcementActive(req) && !can(access.role, 'family:read')) {
      return res.status(403).json({ error: { code: 'forbidden', message: 'Insufficient permissions' } });
    }
    const family = await familyModel.getFamily(req.params.id);
    if (!family) return res.status(404).json({ error: { code: 'not_found', message: 'Family not found' } });
    res.json({ data: { ...family, membership_role: access.role || null } });
  } catch (err) { next(err); }
});

router.patch('/:id', requireFamilyPermission('family:manage'), audit('family.update', 'family'), async (req, res, next) => {
  try {
    const family = await familyModel.updateFamily(req.params.id, { name: req.body?.name?.trim(), status: req.body?.status });
    if (!family) return res.status(404).json({ error: { code: 'not_found', message: 'Family not found' } });
    res.json({ data: family });
  } catch (err) { next(err); }
});

router.delete('/:id', requireFamilyPermission('family:manage'), audit('family.delete', 'family'), async (req, res, next) => {
  try {
    const deleted = await familyModel.softDeleteFamily(req.params.id);
    if (!deleted) return res.status(404).json({ error: { code: 'not_found', message: 'Family not found' } });
    res.json({ data: deleted, message: 'Family deleted' });
  } catch (err) { next(err); }
});

router.get('/:id/memberships', audit('family.memberships.list', 'family_membership'), async (req, res, next) => {
  try {
    const access = await resolveFamilyAccess(req, req.params.id);
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    if (enforcementActive(req) && !can(access.role, 'membership:read')) {
      return res.status(403).json({ error: { code: 'forbidden', message: 'Insufficient permissions' } });
    }
    const rows = await familyModel.listMemberships(req.params.id);
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (err) { next(err); }
});

router.post('/:id/memberships', requireFamilyPermission('membership:manage'), audit('family.memberships.create', 'family_membership'), async (req, res, next) => {
  try {
    const { user_id, role, status } = req.body || {};
    if (!user_id) return res.status(400).json({ error: { code: 'validation_error', message: 'user_id is required' } });
    const actorUserId = req.auth?.userId || req.headers['x-user-id'] || null;
    const membership = await familyModel.addOrInviteMembership(req.params.id, { user_id, role: role || 'member', status: status || 'active', invited_by: actorUserId });
    res.status(201).json({ data: membership });
  } catch (err) { next(err); }
});

router.patch('/:id/memberships/:membershipId', requireFamilyPermission('membership:manage'), audit('family.memberships.update', 'family_membership'), async (req, res, next) => {
  try {
    const actorUserId = req.auth?.userId || req.headers['x-user-id'] || null;
    const membership = await familyModel.updateMembershipRole(req.params.id, req.params.membershipId, { role: req.body?.role, status: req.body?.status, actorUserId });
    if (!membership) return res.status(404).json({ error: { code: 'not_found', message: 'Membership not found' } });
    res.json({ data: membership });
  } catch (err) { next(err); }
});

module.exports = router;
