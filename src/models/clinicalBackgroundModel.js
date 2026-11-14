const db = require('../config/database');

const ALLERGY_FIELDS = `id,family_id,patient_id,state,substance,reaction,severity,clinical_status,onset_date,verification_status,source_type,source_note,recorded_by,recorded_at,created_at,updated_at,deleted_at`;
const CONDITION_FIELDS = `id,family_id,patient_id,state,condition_name,clinical_status,onset_date,resolved_date,verification_status,source_type,source_note,notes,recorded_by,recorded_at,created_at,updated_at,deleted_at`;

async function listAllergies(familyId, patientId) {
  const { rows } = await db.query(`SELECT ${ALLERGY_FIELDS} FROM patient_allergies WHERE family_id=$1 AND patient_id=$2 AND deleted_at IS NULL ORDER BY recorded_at DESC`, [familyId, patientId]);
  return rows;
}
async function createAllergy(familyId, patientId, p) {
  const { rows } = await db.query(
    `INSERT INTO patient_allergies (family_id,patient_id,state,substance,reaction,severity,clinical_status,onset_date,verification_status,source_type,source_note,recorded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${ALLERGY_FIELDS}`,
    [familyId, patientId, p.state, p.substance || null, p.reaction || null, p.severity || null, p.clinical_status || null, p.onset_date || null, p.verification_status || 'unverified', p.source_type || 'manual', p.source_note || null, p.recorded_by || null]
  );
  return rows[0];
}
async function listConditions(familyId, patientId) {
  const { rows } = await db.query(`SELECT ${CONDITION_FIELDS} FROM patient_conditions WHERE family_id=$1 AND patient_id=$2 AND deleted_at IS NULL ORDER BY recorded_at DESC`, [familyId, patientId]);
  return rows;
}
async function createCondition(familyId, patientId, p) {
  const { rows } = await db.query(
    `INSERT INTO patient_conditions (family_id,patient_id,state,condition_name,clinical_status,onset_date,resolved_date,verification_status,source_type,source_note,notes,recorded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${CONDITION_FIELDS}`,
    [familyId, patientId, p.state, p.condition_name || null, p.clinical_status || null, p.onset_date || null, p.resolved_date || null, p.verification_status || 'unverified', p.source_type || 'manual', p.source_note || null, p.notes || null, p.recorded_by || null]
  );
  return rows[0];
}

module.exports = { listAllergies, createAllergy, listConditions, createCondition };
