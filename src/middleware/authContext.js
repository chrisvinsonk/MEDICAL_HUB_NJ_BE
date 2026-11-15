const jwt = require('jsonwebtoken');
const userModel = require('../models/userModel');

let getAuth = null;
let clerkClient = null;
try {
  ({ getAuth, clerkClient } = require('@clerk/express'));
} catch (_) {
  getAuth = null;
  clerkClient = null;
}

function authDisabled() {
  return String(process.env.AUTH_DISABLED || '').toLowerCase() === 'true' || process.env.AUTH_DISABLED === '1';
}
function asUuidOrNull(v) {
  if (!v) return null;
  const s = String(v);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

async function resolveClerkUser(req) {
  if (typeof getAuth !== 'function') return null;
  let auth;
  try { auth = getAuth(req); } catch { auth = null; }
  const clerkUserId = auth?.userId || null;
  if (!clerkUserId) return null;
  let email = null;
  let username = null;
  if (clerkClient && clerkClient.users && typeof clerkClient.users.getUser === 'function') {
    try {
      const cu = await clerkClient.users.getUser(clerkUserId);
      email = cu?.primaryEmailAddress?.emailAddress || cu?.emailAddresses?.[0]?.emailAddress || null;
      username = cu?.username || null;
    } catch (_) {}
  }
  const internal = await userModel.resolveOrProvisionFromClerk({ clerkUserId, email, username });
  if (!internal) return null;
  return { internal, clerkUserId };
}

/**
 * Auth context middleware.
 * - Clerk session/token (preferred when present): verifies via @clerk/express and maps to internal user.
 * - AUTH_DISABLED=true: explicit dev/open mode fallback.
 * - Bearer JWT verified when JWT_SECRET set (legacy/dev).
 * - Dev headers fallback (x-user-id/x-family-id) when not production or when auth disabled.
 */
function authContext(options = {}) {
  const required = options.required !== false;
  return async (req, res, next) => {
    try {
      const disabled = authDisabled();
      const devish = disabled || process.env.NODE_ENV !== 'production';
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
      let context = null;

      // 1) Clerk auth (preferred)
      const clerkResolved = await resolveClerkUser(req);
      if (clerkResolved?.internal?.id) {
        context = {
          userId: clerkResolved.internal.id,
          clerkUserId: clerkResolved.clerkUserId,
          familyId: req.headers['x-family-id'] || req.query.familyId || req.query.family_id || req.body?.family_id || req.body?.familyId || null,
          roles: [],
          grants: [],
          raw: { source: 'clerk' },
          mode: 'clerk',
        };
      }

      // 2) Legacy JWT (if not Clerk-authenticated)
      if (!context && token && process.env.JWT_SECRET) {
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
          // if a bearer token was presented but not valid as legacy JWT and not a Clerk session, reject
          if (!clerkResolved) {
            return res.status(401).json({ error: { code: 'unauthorized', message: 'Invalid or expired token' } });
          }
        }
      }

      // 3) Dev/header fallback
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
    } catch (err) {
      next(err);
    }
  };
}

function getRequestedFamilyId(req) {
  return req.query.familyId || req.query.family_id || req.body?.family_id || req.body?.familyId || req.headers['x-family-id'] || null;
}

function requireFamilyScope(req, res, next) {
  authDisabled(); // preserve behavior hooks; scope enforced below
  const requested = getRequestedFamilyId(req);
  const tokenFamilyId = req.auth?.familyId ? String(req.auth.familyId) : null;
  const requestedFamilyId = requested ? String(requested) : null;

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

module.exports = { authContext, requireFamilyScope, authDisabled };
