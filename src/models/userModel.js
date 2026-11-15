const db = require('../config/database');

async function findByClerkId(clerkUserId) {
  if (!clerkUserId) return null;
  const { rows } = await db.query(`SELECT id, email, username, status, clerk_user_id FROM users WHERE clerk_user_id = $1 AND deleted_at IS NULL LIMIT 1`, [clerkUserId]);
  return rows[0] || null;
}

async function findByEmail(email) {
  if (!email) return null;
  const { rows } = await db.query(`SELECT id, email, username, status, clerk_user_id FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL LIMIT 1`, [email]);
  return rows[0] || null;
}

async function linkClerkId(userId, clerkUserId) {
  const { rows } = await db.query(`UPDATE users SET clerk_user_id = $2, updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id, email, username, status, clerk_user_id`, [userId, clerkUserId]);
  return rows[0] || null;
}

async function createFromClerk({ clerkUserId, email = null, username = null }) {
  const fallbackUsername = username || (email ? email.split('@')[0] : null) || `clerk_${String(clerkUserId).replace(/^user_/, '').slice(0, 12)}`;
  const { rows } = await db.query(
    `INSERT INTO users (email, username, status, clerk_user_id)
     VALUES ($1, $2, 'active', $3)
     RETURNING id, email, username, status, clerk_user_id`,
    [email, fallbackUsername, clerkUserId]
  );
  return rows[0];
}

async function resolveOrProvisionFromClerk({ clerkUserId, email = null, username = null }) {
  if (!clerkUserId) return null;
  let user = await findByClerkId(clerkUserId);
  if (user) return user;
  if (email) {
    const byEmail = await findByEmail(email);
    if (byEmail && !byEmail.clerk_user_id) {
      user = await linkClerkId(byEmail.id, clerkUserId);
      if (user) return user;
    } else if (byEmail && byEmail.clerk_user_id === clerkUserId) {
      return byEmail;
    }
  }
  // create new internal user for Clerk identity
  try {
    return await createFromClerk({ clerkUserId, email, username });
  } catch (e) {
    // race or unique conflict: try lookup again
    if (e && e.code === '23505') {
      user = await findByClerkId(clerkUserId);
      if (user) return user;
    }
    throw e;
  }
}

module.exports = { findByClerkId, findByEmail, linkClerkId, createFromClerk, resolveOrProvisionFromClerk };
