const router = require('express').Router();
const db = require('../config/database');
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');

router.use(authContext({ required: false }));

// List families visible in context (scaffold: by membership/user if provided, else all active for dev)
router.get('/', audit('family.list', 'family'), async (req, res, next) => {
  try {
    const userId = req.auth?.userId || req.headers['x-user-id'] || null;
    let result;
    if (userId) {
      result = await db.query(
        `SELECT f.id, f.name, f.status, f.created_at, f.updated_at
         FROM families f
         JOIN family_memberships m ON m.family_id = f.id
         WHERE m.user_id = $1 AND m.status = 'active' AND m.deleted_at IS NULL AND f.deleted_at IS NULL
         ORDER BY f.created_at DESC`,
        [userId]
      );
    } else {
      result = await db.query(
        `SELECT id, name, status, created_at, updated_at FROM families WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 100`
      );
    }
    res.json({ data: result.rows, meta: { count: result.rows.length } });
  } catch (err) { next(err); }
});

router.get('/:id', audit('family.read', 'family'), async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT id, name, status, created_at, updated_at FROM families WHERE id = $1 AND deleted_at IS NULL`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: { code: 'not_found', message: 'Family not found' } });
    res.json({ data: rows[0] });
  } catch (err) { next(err); }
});

router.post('/', audit('family.create', 'family'), async (req, res, next) => {
  try {
    const name = (req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: { code: 'validation_error', message: 'name is required' } });
    const { rows } = await db.query(
      `INSERT INTO families (name, status) VALUES ($1, 'active') RETURNING id, name, status, created_at, updated_at`,
      [name]
    );
    res.status(201).json({ data: rows[0] });
  } catch (err) { next(err); }
});

router.patch('/:id', audit('family.update', 'family'), async (req, res, next) => {
  try {
    const name = req.body?.name?.trim();
    const status = req.body?.status;
    const { rows } = await db.query(
      `UPDATE families SET name = COALESCE($2, name), status = COALESCE($3, status), updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL RETURNING id, name, status, created_at, updated_at`,
      [req.params.id, name || null, status || null]
    );
    if (!rows[0]) return res.status(404).json({ error: { code: 'not_found', message: 'Family not found' } });
    res.json({ data: rows[0] });
  } catch (err) { next(err); }
});

module.exports = router;
