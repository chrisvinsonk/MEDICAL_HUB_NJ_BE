const db = require('../config/database');

const PATIENT_SELECT = `
  id,
  family_id,
  linked_user_id,
  legal_name,
  preferred_name,
  date_of_birth,
  sex_at_birth,
  gender_identity,
  blood_group,
  phone,
  email,
  emergency_contact_name,
  emergency_contact_relationship,
  emergency_contact_phone,
  medical_background_summary,
  status,
  created_by,
  updated_by,
  created_at,
  updated_at,
  deleted_at
`;

async function listByFamily(familyId) {
  const sql = `
    SELECT ${PATIENT_SELECT}
    FROM patients
    WHERE family_id = $1 AND deleted_at IS NULL
    ORDER BY created_at DESC
  `;
  const { rows } = await db.query(sql, [familyId]);
  return rows;
}

async function getById(familyId, id) {
  const sql = `
    SELECT ${PATIENT_SELECT}
    FROM patients
    WHERE family_id = $1 AND id = $2 AND deleted_at IS NULL
    LIMIT 1
  `;
  const { rows } = await db.query(sql, [familyId, id]);
  return rows[0] || null;
}

async function create(familyId, payload) {
  const sql = `
    INSERT INTO patients (
      family_id, linked_user_id, legal_name, preferred_name, date_of_birth,
      sex_at_birth, gender_identity, blood_group, phone, email,
      emergency_contact_name, emergency_contact_relationship, emergency_contact_phone,
      medical_background_summary, status, created_by, updated_by
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15,'active'),$16,$16
    )
    RETURNING ${PATIENT_SELECT}
  `;
  const values = [
    familyId,
    payload.linked_user_id || null,
    payload.legal_name,
    payload.preferred_name || null,
    payload.date_of_birth || null,
    payload.sex_at_birth || null,
    payload.gender_identity || null,
    payload.blood_group || null,
    payload.phone || null,
    payload.email || null,
    payload.emergency_contact_name || null,
    payload.emergency_contact_relationship || null,
    payload.emergency_contact_phone || null,
    payload.medical_background_summary || null,
    payload.status || 'active',
    payload.actor_user_id || null,
  ];
  const { rows } = await db.query(sql, values);
  return rows[0];
}

async function update(familyId, id, payload) {
  const sql = `
    UPDATE patients SET
      linked_user_id = COALESCE($3, linked_user_id),
      legal_name = COALESCE($4, legal_name),
      preferred_name = COALESCE($5, preferred_name),
      date_of_birth = COALESCE($6, date_of_birth),
      sex_at_birth = COALESCE($7, sex_at_birth),
      gender_identity = COALESCE($8, gender_identity),
      blood_group = COALESCE($9, blood_group),
      phone = COALESCE($10, phone),
      email = COALESCE($11, email),
      emergency_contact_name = COALESCE($12, emergency_contact_name),
      emergency_contact_relationship = COALESCE($13, emergency_contact_relationship),
      emergency_contact_phone = COALESCE($14, emergency_contact_phone),
      medical_background_summary = COALESCE($15, medical_background_summary),
      status = COALESCE($16, status),
      updated_by = COALESCE($17, updated_by),
      updated_at = NOW()
    WHERE family_id = $1 AND id = $2 AND deleted_at IS NULL
    RETURNING ${PATIENT_SELECT}
  `;
  const values = [
    familyId,
    id,
    payload.linked_user_id ?? null,
    payload.legal_name ?? null,
    payload.preferred_name ?? null,
    payload.date_of_birth ?? null,
    payload.sex_at_birth ?? null,
    payload.gender_identity ?? null,
    payload.blood_group ?? null,
    payload.phone ?? null,
    payload.email ?? null,
    payload.emergency_contact_name ?? null,
    payload.emergency_contact_relationship ?? null,
    payload.emergency_contact_phone ?? null,
    payload.medical_background_summary ?? null,
    payload.status ?? null,
    payload.actor_user_id ?? null,
  ];
  const { rows } = await db.query(sql, values);
  return rows[0] || null;
}

async function softDelete(familyId, id, actorUserId = null) {
  const sql = `
    UPDATE patients
    SET deleted_at = NOW(), updated_at = NOW(), updated_by = COALESCE($3, updated_by)
    WHERE family_id = $1 AND id = $2 AND deleted_at IS NULL
    RETURNING id, deleted_at
  `;
  const { rows } = await db.query(sql, [familyId, id, actorUserId]);
  return rows[0] || null;
}

module.exports = {
  listByFamily,
  getById,
  create,
  update,
  softDelete,
};