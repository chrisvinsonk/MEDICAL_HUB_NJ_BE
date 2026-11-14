const db = require('../config/database');

const FIELDS = `id,family_id,patient_id,case_id,encounter_type,status,encounter_date,start_at,end_at,timezone,provider_id,facility_id,reason,notes,metadata,created_by,updated_by,created_at,updated_at,deleted_at`;

async function listByPatient(familyId, patientId, { case_id } = {}) {
  const params = [familyId, patientId];
  let where = 'family_id=$1 AND patient_id=$2 AND deleted_at IS NULL';
  if (case_id) { params.push(case_id); where += ` AND case_id=$${params.length}`; }
  const { rows } = await db.query(
    `SELECT ${FIELDS} FROM encounters WHERE ${where} ORDER BY COALESCE(start_at::date, encounter_date) DESC NULLS LAST, created_at DESC`,
    params
  );
  return rows;
}

async function getById(familyId, id) {
  const { rows } = await db.query(`SELECT ${FIELDS} FROM encounters WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL LIMIT 1`, [familyId, id]);
  return rows[0] || null;
}

async function create(familyId, payload, actorId = null) {
  const { rows } = await db.query(
    `INSERT INTO encounters (family_id,patient_id,case_id,encounter_type,status,encounter_date,start_at,end_at,timezone,provider_id,facility_id,reason,notes,metadata,created_by,updated_by)
     VALUES ($1,$2,$3,$4,COALESCE($5,'planned'),$6,$7,$8,$9,$10,$11,$12,$13,COALESCE($14,'{}'::jsonb),$15,$15)
     RETURNING ${FIELDS}`,
    [familyId, payload.patient_id, payload.case_id || null, payload.encounter_type, payload.status || 'planned', payload.encounter_date || null, payload.start_at || null, payload.end_at || null, payload.timezone || null, payload.provider_id || null, payload.facility_id || null, payload.reason || null, payload.notes || null, payload.metadata || {}, actorId]
  );
  return rows[0];
}

async function update(familyId, id, payload, actorId = null) {
  const existing = await getById(familyId, id); if (!existing) return null;
  const { rows } = await db.query(
    `UPDATE encounters SET case_id=COALESCE($3,case_id), encounter_type=COALESCE($4,encounter_type), status=COALESCE($5,status), encounter_date=COALESCE($6,encounter_date), start_at=COALESCE($7,start_at), end_at=COALESCE($8,end_at), timezone=COALESCE($9,timezone), provider_id=COALESCE($10,provider_id), facility_id=COALESCE($11,facility_id), reason=COALESCE($12,reason), notes=COALESCE($13,notes), metadata=COALESCE($14,metadata), updated_by=$15, updated_at=NOW()
     WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING ${FIELDS}`,
    [familyId, id, payload.case_id ?? null, payload.encounter_type ?? null, payload.status ?? null, payload.encounter_date ?? null, payload.start_at ?? null, payload.end_at ?? null, payload.timezone ?? null, payload.provider_id ?? null, payload.facility_id ?? null, payload.reason ?? null, payload.notes ?? null, payload.metadata ?? null, actorId]
  );
  return rows[0] || null;
}

async function cancel(familyId, id, actorId = null) {
  const { rows } = await db.query(
    `UPDATE encounters SET status='cancelled', updated_by=$3, updated_at=NOW() WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING ${FIELDS}`,
    [familyId, id, actorId]
  );
  return rows[0] || null;
}

module.exports = { listByPatient, getById, create, update, cancel };