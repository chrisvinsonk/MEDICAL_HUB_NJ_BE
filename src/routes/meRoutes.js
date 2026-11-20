const router = require('express').Router();
const db = require('../config/database');
const { authContext } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { permissionsForRole, enforcementActive } = require('../middleware/rbac');

router.use(authContext({ required: false }));

router.get('/', audit('me.read', 'me'), async (req, res, next) => {
  try {
    const userId = req.auth?.userId || null;
    const mode = req.auth?.mode || 'anonymous';

    let user = null;
    if (userId) {
      const { rows } = await db.query(
        `SELECT id, email, username, status, clerk_user_id, created_at, updated_at FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [userId]
      );
      user = rows[0] || null;
    }

    let memberships = [];
    if (userId) {
      const { rows } = await db.query(
        `SELECT m.id AS membership_id, m.family_id, m.role, m.status, m.accepted_at, m.created_at, m.updated_at,
                f.name AS family_name, f.status AS family_status
         FROM family_memberships m
         JOIN families f ON f.id = m.family_id
         WHERE m.user_id = $1 AND m.status = 'active' AND m.revoked_at IS NULL AND m.deleted_at IS NULL AND f.deleted_at IS NULL
         ORDER BY f.created_at DESC`,
        [userId]
      );
      memberships = rows.map(r => ({
        ...r,
        permissions: permissionsForRole(r.role),
      }));
    }

    const authenticated = !!userId || mode === 'clerk' || mode === 'jwt';
    res.json({
      data: {
        authenticated,
        auth_mode: mode,
        user: user ? { id: user.id, email: user.email, username: user.username, status: user.status, clerk_user_id: user.clerk_user_id } : null,
        memberships,
        has_family_access: memberships.length > 0,
        enforcement: {
          active: enforcementActive(req),
          node_env: process.env.NODE_ENV || 'development',
          auth_disabled: String(process.env.AUTH_DISABLED || '').toLowerCase() === 'true' || process.env.AUTH_DISABLED === '1',
        },
      },
    });
  } catch (err) { next(err); }
});

module.exports = router;
