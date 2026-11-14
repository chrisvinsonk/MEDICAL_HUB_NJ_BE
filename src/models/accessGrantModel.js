const db = require('../config/database');

async function listGrantsForPatient(familyId, patientId) {
  const { rows } = await db.query(
    `SELECT g.*, u.email, u.username FROM patient_access_grants g
     LEFT JOIN users u ON u.id = g.user_id
     WHERE g.family_id = $1 AND g.patient_id = $2 AND g.deleted_at IS NULL
     ORDER BY g.created_at DESC`, [familyId, patientId]
  );
  return rows;
}
async function upsertGrant(familyId, patientId, payload) {
  const { rows } = await db.query(
    `INSERT INTO patient_access_grants (patient_id, family_id, user_id, granted_by, access_level, can_view_documents, can_edit_clinical, can_manage_access, reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (patient_id, user_id) WHERE revoked_at IS NULL AND deleted_at IS NULL
     DO UPDATE SET access_level = EXCLUDED.access_level, can_view_documents = EXCLUDED.can_view_documents, can_edit_clinical = EXCLUDED.can_edit_clinical,
                   can_manage_access = EXCLUDED.can_manage_access, reason = EXCLUDED.reason, granted_by = EXCLUDED.granted_by, updated_at = NOW()
     RETURNING *`,
    [patientId, familyId, payload.user_id, payload.granted_by || null, payload.access_level || 'read', payload.can_view_documents !== false, !!payload.can_edit_clinical, !!payload.can_manage_access, payload.reason || null]
  );
  return rows[0];
}
async function revokeGrant(familyId, patientId, grantId, actorUserId = null) {
  const { rows } = await db.query(
    `UPDATE patient_access_grants SET revoked_at = NOW(), revoked_by = $4, updated_at = NOW()
     WHERE id = $1 AND family_id = $2 AND patient_id = $3 AND revoked_at IS NULL AND deleted_at IS NULL
     RETURNING *`, [grantId, familyId, patientId, actorUserId]
  );
  return rows[0] || null;
}
module.exports = { listGrantsForPatient, upsertGrant, revokeGrant };
