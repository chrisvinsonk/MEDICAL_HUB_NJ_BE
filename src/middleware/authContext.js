const jwt = require('jsonwebtoken');

/**
 * Scaffold auth context middleware.
 * - If Authorization: Bearer <token> is present and JWT_SECRET is set, verifies token.
 * - Otherwise, in development can accept x-user-id / x-family-id headers as explicit test context.
 * - Attaches req.auth = { userId, familyId, roles, raw } or null.
 * NOTE: This is a scaffold until FHR-017/018 are fully implemented and verified.
 */
function authContext(options = {}) {
  const required = options.required !== false;
  return (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    let context = null;

    if (token && process.env.JWT_SECRET) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        context = {
          userId: decoded.sub || decoded.userId || decoded.user_id || null,
          familyId: decoded.familyId || decoded.family_id || null,
          roles: decoded.roles || [],
          grants: decoded.grants || [],
          raw: decoded,
        };
      } catch (err) {
        return res.status(401).json({ error: { code: 'unauthorized', message: 'Invalid or expired token' } });
      }
    } else if (process.env.NODE_ENV !== 'production') {
      const userId = req.headers['x-user-id'] || null;
      const familyId = req.headers['x-family-id'] || req.query.familyId || req.query.family_id || req.body?.family_id || req.body?.familyId || null;
      if (userId || familyId) {
        context = { userId, familyId, roles: [], grants: [], raw: { source: 'dev-headers' } };
      }
    }

    req.auth = context;
    if (required && !context) {
      return res.status(401).json({ error: { code: 'unauthorized', message: 'Authentication required' } });
    }
    next();
  };
}

function getRequestedFamilyId(req) {
  return req.query.familyId || req.query.family_id || req.body?.family_id || req.body?.familyId || req.headers['x-family-id'] || null;
}

function requireFamilyScope(req, res, next) {
  const requested = getRequestedFamilyId(req);
  const tokenFamilyId = req.auth?.familyId ? String(req.auth.familyId) : null;
  const requestedFamilyId = requested ? String(requested) : null;

  // Basic isolation guard: if token has familyId, any explicit requested scope must match
  if (tokenFamilyId && requestedFamilyId && tokenFamilyId !== requestedFamilyId) {
    return res.status(403).json({ error: { code: 'forbidden', message: 'Cross-family access denied' } });
  }

  const familyId = requestedFamilyId || tokenFamilyId;
  if (!familyId) {
    return res.status(400).json({ error: { code: 'validation_error', message: 'family scope (family_id) is required' } });
  }
  req.familyId = String(familyId);
  next();
}

module.exports = { authContext, requireFamilyScope };
