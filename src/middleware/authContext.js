const jwt = require('jsonwebtoken');

function authDisabled() {
  return String(process.env.AUTH_DISABLED || '').toLowerCase() === 'true' || process.env.AUTH_DISABLED === '1';
}
function asUuidOrNull(v) {
  if (!v) return null;
  const s = String(v);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

/**
 * Auth context middleware.
 * - AUTH_DISABLED=true: no-auth mode (explicitly allowed by project owner for current build phase); attaches open/dev context.
 * - Bearer JWT verified when JWT_SECRET set.
 * - Dev headers fallback (x-user-id/x-family-id) when not production or when auth disabled.
 * - Scaffold for FHR-017/018/019 hardening; integrate real auth later.
 */
function authContext(options = {}) {
  const required = options.required !== false;
  return (req, res, next) => {
    const disabled = authDisabled();
    const devish = disabled || process.env.NODE_ENV !== 'production';
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    let context = null;

    if (token && process.env.JWT_SECRET) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        context = {
          userId: asUuidOrNull(decoded.sub || decoded.userId || decoded.user_id) || (decoded.sub || decoded.userId || decoded.user_id || null),
          familyId: decoded.familyId || decoded.family_id || null,
          roles: decoded.roles || [],
          grants: decoded.grants || [],
          raw: decoded,
          mode: 'jwt',
        };
      } catch (err) {
        // reject explicitly invalid presented tokens even in no-auth build mode
        return res.status(401).json({ error: { code: 'unauthorized', message: 'Invalid or expired token' } });
      }
    }

    if (!context) {
      const userIdHeader = req.headers['x-user-id'] || null;
      const familyId = req.headers['x-family-id'] || req.query.familyId || req.query.family_id || req.body?.family_id || req.body?.familyId || null;
      if (userIdHeader || familyId || disabled) {
        context = {
          userId: asUuidOrNull(userIdHeader) || (disabled ? null : userIdHeader),
          familyId: familyId || null,
          roles: disabled ? ['dev-open'] : [],
          grants: [],
          raw: { source: disabled ? 'auth-disabled' : (userIdHeader || familyId ? 'dev-headers' : 'open') },
          mode: disabled ? 'disabled' : (userIdHeader || familyId ? 'dev' : 'anonymous'),
        };
      } else if (devish) {
        context = { userId: null, familyId: null, roles: [], grants: [], raw: { source: 'dev-anonymous' }, mode: 'dev-anonymous' };
      }
    }

    req.auth = context;
    if (required && !context && !devish) {
      return res.status(401).json({ error: { code: 'unauthorized', message: 'Authentication required' } });
    }
    next();
  };
}

function getRequestedFamilyId(req) {
  return req.query.familyId || req.query.family_id || req.body?.family_id || req.body?.familyId || req.headers['x-family-id'] || null;
}

function requireFamilyScope(req, res, next) {
  const disabled = authDisabled();
  const requested = getRequestedFamilyId(req);
  const tokenFamilyId = req.auth?.familyId ? String(req.auth.familyId) : null;
  const requestedFamilyId = requested ? String(requested) : null;

  if (tokenFamilyId && requestedFamilyId && tokenFamilyId !== requestedFamilyId) {
    return res.status(403).json({ error: { code: 'forbidden', message: 'Cross-family access denied' } });
  }

  const familyId = requestedFamilyId || tokenFamilyId;
  if (!familyId) {
    // require explicit scope for API correctness; in no-auth build mode allow only if truly unavailable
    return res.status(400).json({ error: { code: 'validation_error', message: 'family scope (family_id) is required' } });
  }
  req.familyId = String(familyId);
  next();
}

module.exports = { authContext, requireFamilyScope, authDisabled };
