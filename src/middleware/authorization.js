const db = require('../config/database');

function authDisabled() {
  return String(process.env.AUTH_DISABLED || '').toLowerCase() === 'true' || process.env.AUTH_DISABLED === '1';
}

async function getMembership(familyId, userId) {
  if (!familyId || !userId) return null;
  const { rows } = await db.query(
    `SELECT id, family_id, user_id, role, status FROM family_memberships
     WHERE family_id = $1 AND user_id = $2 AND status = 'active' AND revoked_at IS NULL AND deleted_at IS NULL LIMIT 1`,
    [familyId, userId]
  );
  return rows[0] || null;
}

async function getPatientAccessGrant(patientId, userId) {
  if (!patientId || !userId) return null;
  const { rows } = await db.query(
    `SELECT id, patient_id, family_id, user_id, access_level, can_view_documents, can_edit_clinical, can_manage_access
     FROM patient_access_grants
     WHERE patient_id = $1 AND user_id = $2 AND revoked_at IS NULL AND deleted_at IS NULL LIMIT 1`,
    [patientId, userId]
  );
  return rows[0] || null;
}

function requireAdminMembership() {
  return async (req, res, next) => {
    try {
      const userId = req.auth?.userId || req.headers['x-user-id'];
      const familyId = req.familyId || req.params.familyId || req.query?.familyId || req.query?.family_id || req.headers['x-family-id'] || req.body?.family_id || req.body?.familyId;
      if (authDisabled()) return next(); // explicit no-auth build mode
      if (process.env.NODE_ENV !== 'production' && !userId) return next(); // dev scaffold fallback
      const membership = await getMembership(familyId, userId);
      if (!membership || !['owner', 'admin'].includes(membership.role)) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'Admin/owner membership required' } });
      }
      req.membership = membership;
      next();
    } catch (err) { next(err); }
  };
}

function requirePatientAccess(mode = 'read') {
  return async (req, res, next) => {
    try {
      const userId = req.auth?.userId || req.headers['x-user-id'];
      const familyId = req.familyId;
      const patientId = req.params.patientId || req.params.id || req.body?.patient_id || null;
      if (authDisabled()) return next(); // explicit no-auth build mode
      if (process.env.NODE_ENV !== 'production' && !userId) return next(); // dev scaffold fallback
      if (!userId || !familyId || !patientId) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'Patient access denied' } });
      }
      const membership = await getMembership(familyId, userId);
      const grant = await getPatientAccessGrant(patientId, userId);
      if (!grant || String(grant.family_id) !== String(familyId)) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'No explicit patient access grant' } });
      }
      if (mode === 'write' && !(grant.access_level === 'write' || grant.access_level === 'manage' || grant.can_edit_clinical)) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'Write access denied' } });
      }
      if (mode === 'manage' && !(grant.access_level === 'manage' || grant.can_manage_access)) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'Manage access denied' } });
      }
      if (!membership) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'Active family membership required' } });
      }
      req.membership = membership;
      req.patientGrant = grant;
      next();
    } catch (err) { next(err); }
  };
}

module.exports = { getMembership, getPatientAccessGrant, requireAdminMembership, requirePatientAccess, authDisabled };
