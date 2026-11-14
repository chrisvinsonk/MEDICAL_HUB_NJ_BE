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

function requireAdminMembership() {
  return async (req, res, next) => {
    try {
      const userId = req.auth?.userId || req.headers['x-user-id'];
      const familyId = req.familyId || req.params.familyId || req.query?.familyId || req.query?.family_id || req.headers['x-family-id'] || req.body?.family_id || req.body?.familyId;
      if (authDisabled()) return next();
      if (process.env.NODE_ENV !== 'production' && !userId) return next();
      const membership = await getMembership(familyId, userId);
      if (!membership || !['owner', 'admin'].includes(membership.role)) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'Admin/owner membership required' } });
      }
      req.membership = membership;
      next();
    } catch (err) { next(err); }
  };
}

function requirePatientAccess(_mode = 'read') {
  return async (req, res, next) => {
    try {
      const userId = req.auth?.userId || req.headers['x-user-id'];
      const familyId = req.familyId;
      const patientId = req.params.patientId || req.params.id || req.body?.patient_id || null;
      if (authDisabled()) return next();
      if (process.env.NODE_ENV !== 'production' && !userId) return next();
      if (!userId || !familyId || !patientId) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'Patient access denied' } });
      }
      const membership = await getMembership(familyId, userId);
      if (!membership) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'Active family membership required' } });
      }
      req.membership = membership;
      next();
    } catch (err) { next(err); }
  };
}

module.exports = { getMembership, requireAdminMembership, requirePatientAccess, authDisabled };
