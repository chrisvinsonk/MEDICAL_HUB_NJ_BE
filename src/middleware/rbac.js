const db = require('../config/database');
const { authDisabled } = require('./authContext');

const ROLES = ['owner', 'admin', 'member', 'caregiver', 'viewer'];
const ROLE_PERMS = {
  owner: new Set(['*']),
  admin: new Set(['*']),
  member: new Set(['family:read','membership:read','membership:invite','patient:read','patient:write','clinical:read','clinical:write','master:read','export:read']),
  caregiver: new Set(['family:read','membership:read','patient:read','patient:write','clinical:read','clinical:write','master:read','export:read']),
  viewer: new Set(['family:read','membership:read','patient:read','clinical:read','master:read','export:read']),
};

function isDevOpen() {
  return authDisabled();
}

function hasUserContext(req) {
  return !!(req.auth && req.auth.userId);
}

function enforcementActive(req) {
  if (isDevOpen()) return false;
  if (process.env.NODE_ENV === 'production') return true;
  // in non-production, enforce when an authenticated user context is present (e.g. Clerk/JWT/header)
  return hasUserContext(req);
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

function can(role, permission) {
  if (!role) return false;
  const set = ROLE_PERMS[role];
  if (!set) return false;
  return set.has('*') || set.has(permission);
}

async function resolveFamilyAccess(req, familyId) {
  const userId = req.auth?.userId || req.headers['x-user-id'] || null;
  const fid = familyId || req.familyId || req.params.familyId || req.query?.familyId || req.query?.family_id || req.headers['x-family-id'] || req.body?.family_id || req.body?.familyId || null;
  if (!fid) return { ok: false, status: 400, code: 'validation_error', message: 'family scope (family_id) is required' };
  req.familyId = String(fid);
  if (!enforcementActive(req)) {
    // dev/open or no authenticated context in dev: preserve scaffold behavior
    if (!userId) return { ok: true, devBypass: true, familyId: req.familyId, membership: null, role: null };
    const membership = await getMembership(req.familyId, userId);
    if (membership) req.membership = membership;
    return { ok: true, devBypass: !membership, familyId: req.familyId, membership, role: membership?.role || null, userId };
  }
  if (!userId) return { ok: false, status: 401, code: 'unauthorized', message: 'Authentication required' };
  const membership = await getMembership(req.familyId, userId);
  if (!membership) return { ok: false, status: 403, code: 'forbidden', message: 'Active family membership required' };
  req.membership = membership;
  return { ok: true, familyId: req.familyId, membership, role: membership.role, userId };
}

function requireFamilyPermission(permission, opts = {}) {
  const { getFamilyId } = opts;
  return async (req, res, next) => {
    try {
      const fid = getFamilyId ? getFamilyId(req) : null;
      const access = await resolveFamilyAccess(req, fid);
      if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
      if (!enforcementActive(req)) return next();
      if (!can(access.role, permission)) {
        return res.status(403).json({ error: { code: 'forbidden', message: 'Insufficient permissions' } });
      }
      return next();
    } catch (err) { next(err); }
  };
}

function requireAdminMembership() {
  return requireFamilyPermission('family:manage');
}

async function requirePatientAccess(req, patientId, permission = 'clinical:read') {
  const access = await resolveFamilyAccess(req, req.familyId);
  if (!access.ok) return access;
  if (!patientId) return { ok: false, status: 400, code: 'validation_error', message: 'patient_id is required' };
  // ensure patient belongs to family
  const { rows } = await db.query(
    `SELECT id FROM patients WHERE id = $1 AND family_id = $2 AND deleted_at IS NULL LIMIT 1`,
    [patientId, req.familyId]
  );
  if (!rows[0]) return { ok: false, status: 404, code: 'not_found', message: 'Patient not found' };
  if (!enforcementActive(req)) return { ok: true, devBypass: !access.membership, membership: access.membership, role: access.role };
  if (!can(access.role, permission)) return { ok: false, status: 403, code: 'forbidden', message: 'Insufficient permissions' };
  return { ok: true, membership: access.membership, role: access.role };
}

function permissionsForRole(role) {
  if (!role) return [];
  if (ROLE_PERMS[role]?.has('*')) return ['*'];
  return Array.from(ROLE_PERMS[role] || []);
}

module.exports = {
  ROLES,
  ROLE_PERMS,
  getMembership,
  can,
  resolveFamilyAccess,
  requireFamilyPermission,
  requireAdminMembership,
  requirePatientAccess,
  enforcementActive,
  permissionsForRole,
  authDisabled,
};
