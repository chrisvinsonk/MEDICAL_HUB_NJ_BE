const router = require('express').Router();
const db = require('../config/database');
const familyModel = require('../models/familyModel');
const accessGrantModel = require('../models/accessGrantModel');
const { authContext, requireFamilyScope } = require('../middleware/authContext');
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

// Patient access grants (FHR-024/FHR-027 support)
router.get('/:id/patients/:patientId/access-grants', audit('patient.access_grants.list', 'patient_access_grant'), async (req, res, next) => {
  try {
    const rows = await accessGrantModel.listGrantsForPatient(req.params.id, req.params.patientId);
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (err) { next(err); }
});

router.post('/:id/patients/:patientId/access-grants', requireFamilyAdminIfUserContext, audit('patient.access_grants.upsert', 'patient_access_grant'), async (req, res, next) => {
  try {
    const { user_id, access_level, can_view_documents, can_edit_clinical, can_manage_access, reason } = req.body || {};
    if (!user_id) return res.status(400).json({ error: { code: 'validation_error', message: 'user_id is required' } });
    const actorUserId = req.auth?.userId || req.headers['x-user-id'] || null;
    const grant = await accessGrantModel.upsertGrant(req.params.id, req.params.patientId, { user_id, access_level, can_view_documents, can_edit_clinical, can_manage_access, reason, granted_by: actorUserId });
    res.status(201).json({ data: grant });
  } catch (err) { next(err); }
});

router.post('/:id/patients/:patientId/access-grants/:grantId/revoke', requireFamilyAdminIfUserContext, audit('patient.access_grants.revoke', 'patient_access_grant'), async (req, res, next) => {
  try {
    const actorUserId = req.auth?.userId || req.headers['x-user-id'] || null;
    const grant = await accessGrantModel.revokeGrant(req.params.id, req.params.patientId, req.params.grantId, actorUserId);
    if (!grant) return res.status(404).json({ error: { code: 'not_found', message: 'Grant not found or already revoked' } });
    res.json({ data: grant });
  } catch (err) { next(err); }
});

module.exports = router;
