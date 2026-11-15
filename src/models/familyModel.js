const db = require('../config/database');

async function createFamily(name) {
  const { rows } = await db.query(
    `INSERT INTO families (name, status) VALUES ($1, 'active') RETURNING id, name, status, created_at, updated_at`,
    [name]
  );
  return rows[0];
}
async function listFamiliesForUser(userId) {
  if (!userId) {
    const { rows } = await db.query(`SELECT id, name, status, created_at, updated_at FROM families WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 100`);
    return rows;
  }
  const { rows } = await db.query(
    `SELECT f.id, f.name, f.status, f.created_at, f.updated_at, m.role AS membership_role
     FROM families f JOIN family_memberships m ON m.family_id = f.id
     WHERE m.user_id = $1 AND m.status = 'active' AND m.revoked_at IS NULL AND m.deleted_at IS NULL AND f.deleted_at IS NULL
     ORDER BY f.created_at DESC`, [userId]
  );
  return rows;
}
async function getFamily(id) {
  const { rows } = await db.query(`SELECT id, name, status, created_at, updated_at FROM families WHERE id = $1 AND deleted_at IS NULL`, [id]);
  return rows[0] || null;
}
async function updateFamily(id, { name, status }) {
  const { rows } = await db.query(
    `UPDATE families SET name = COALESCE($2,name), status = COALESCE($3,status), updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL RETURNING id, name, status, created_at, updated_at`,
    [id, name ?? null, status ?? null]
  );
  return rows[0] || null;
}
async function listMemberships(familyId) {
  const { rows } = await db.query(
    `SELECT m.id, m.family_id, m.user_id, m.role, m.status, m.invited_by, m.invited_at, m.accepted_at, m.revoked_at, m.revoked_by, m.created_at, m.updated_at,
            u.email, u.username, u.status AS user_status
     FROM family_memberships m LEFT JOIN users u ON u.id = m.user_id
     WHERE m.family_id = $1 AND m.deleted_at IS NULL
     ORDER BY m.created_at DESC`, [familyId]
  );
  return rows;
}
async function addOrInviteMembership(familyId, { user_id, role = 'member', status = 'active', invited_by = null }) {
  const { rows } = await db.query(
    `INSERT INTO family_memberships (family_id, user_id, role, status, invited_by, invited_at, accepted_at)
     VALUES ($1,$2,$3,$4,$5, NOW(), CASE WHEN $4='active' THEN NOW() ELSE NULL END)
     ON CONFLICT (family_id, user_id) WHERE status = 'active' AND revoked_at IS NULL AND deleted_at IS NULL
     DO UPDATE SET role = EXCLUDED.role, status = EXCLUDED.status, updated_at = NOW()
     RETURNING id, family_id, user_id, role, status, invited_by, invited_at, accepted_at, revoked_at, created_at, updated_at`,
    [familyId, user_id, role, status, invited_by]
  );
  return rows[0];
}
async function updateMembershipRole(familyId, membershipId, { role, status, actorUserId = null }) {
  const { rows } = await db.query(
    `UPDATE family_memberships SET
       role = COALESCE($3, role),
       status = COALESCE($4, status),
       revoked_at = CASE WHEN $4 = 'revoked' THEN NOW() ELSE revoked_at END,
       revoked_by = CASE WHEN $4 = 'revoked' THEN $5 ELSE revoked_by END,
       updated_at = NOW()
     WHERE id = $1 AND family_id = $2 AND deleted_at IS NULL
     RETURNING id, family_id, user_id, role, status, invited_by, invited_at, accepted_at, revoked_at, revoked_by, created_at, updated_at`,
    [membershipId, familyId, role ?? null, status ?? null, actorUserId]
  );
  return rows[0] || null;
}

async function softDeleteFamily(id) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(`UPDATE families SET deleted_at = NOW(), status = 'inactive', updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id, name, status, deleted_at`, [id]);
    if (rows[0]) {
      await client.query(`UPDATE family_memberships SET deleted_at = NOW(), status = 'revoked', revoked_at = COALESCE(revoked_at, NOW()), updated_at = NOW() WHERE family_id = $1 AND deleted_at IS NULL`, [id]);
    }
    await client.query('COMMIT');
    return rows[0] || null;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { createFamily, listFamiliesForUser, getFamily, updateFamily, listMemberships, addOrInviteMembership, updateMembershipRole, softDeleteFamily };
