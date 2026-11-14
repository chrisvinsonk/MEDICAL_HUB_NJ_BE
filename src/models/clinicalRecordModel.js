const db = require('../config/database');

const TABLES = {
  diagnosis: { table: 'clinical_diagnoses', pk: 'id' },
  medication_order: { table: 'medication_orders', pk: 'id' },
  medication_statement: { table: 'medication_statements', pk: 'id' },
  investigation: { table: 'investigations', pk: 'id' },
  observation: { table: 'observations', pk: 'id' },
  procedure: { table: 'procedures', pk: 'id' },
  immunisation: { table: 'immunisations', pk: 'id' },
};

function resolve(kind) {
  const t = TABLES[kind];
  if (!t) { const e = new Error(`Unsupported clinical record type: ${kind}`); e.status = 400; e.code = 'validation_error'; throw e; }
  return t;
}

async function list(kind, familyId, patientId, { case_id, encounter_id } = {}) {
  const { table } = resolve(kind);
  const params = [familyId, patientId];
  let where = 'family_id=$1 AND patient_id=$2 AND deleted_at IS NULL';
  if (case_id) { params.push(case_id); where += ` AND case_id=$${params.length}`; }
  if (encounter_id) { params.push(encounter_id); where += ` AND encounter_id=$${params.length}`; }
  const { rows } = await db.query(`SELECT * FROM ${table} WHERE ${where} ORDER BY recorded_at DESC, created_at DESC`, params);
  return rows;
}

async function getById(kind, familyId, id) {
  const { table } = resolve(kind);
  const { rows } = await db.query(`SELECT * FROM ${table} WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL LIMIT 1`, [familyId, id]);
  return rows[0] || null;
}

async function insert(kind, familyId, patientId, payload, actorId = null) {
  const { table } = resolve(kind);
  const cols = ['family_id', 'patient_id', 'recorded_by'];
  const vals = [familyId, patientId, actorId];
  const allowed = Object.keys(payload || {}).filter(k => !['id','family_id','patient_id','created_at','updated_at','deleted_at','recorded_at','verified_at','verified_by'].includes(k));
  for (const k of allowed) { cols.push(k); vals.push(payload[k]); }
  // ensure recorded_at default by DB; recorded_by set
  const placeholders = cols.map((_, i) => `$${i + 1}`);
  const sql = `INSERT INTO ${table} (${cols.join(',')}) VALUES (${placeholders.join(',')}) RETURNING *`;
  const { rows } = await db.query(sql, vals);
  const row = rows[0];
  await addHistory(familyId, patientId, kind, row.id, 'created', null, row.verification_status || null, null, row.status || null, null, null, { snapshot: row }, actorId);
  return row;
}

async function update(kind, familyId, id, payload, actorId = null) {
  const { table } = resolve(kind);
  const existing = await getById(kind, familyId, id);
  if (!existing) return null;
  const allowed = Object.keys(payload || {}).filter(k => !['id','family_id','patient_id','created_at','updated_at','deleted_at','recorded_at'].includes(k));
  if (allowed.length === 0) return existing;
  const sets = allowed.map((k, i) => `${k}=$${i + 3}`);
  const vals = [familyId, id, ...allowed.map(k => payload[k])];
  const { rows } = await db.query(`UPDATE ${table} SET ${sets.join(',')}, updated_at=NOW() WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING *`, vals);
  const row = rows[0];
  await addHistory(familyId, row.patient_id, kind, id, 'updated', existing.verification_status || null, row.verification_status || null, existing.status || null, row.status || null, null, payload, { before: existing, after: row }, actorId);
  return row;
}

async function softDelete(kind, familyId, id, actorId = null) {
  const { table } = resolve(kind);
  const existing = await getById(kind, familyId, id);
  if (!existing) return null;
  const { rows } = await db.query(`UPDATE ${table} SET deleted_at=NOW(), updated_at=NOW() WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING *`, [familyId, id]);
  const row = rows[0];
  await addHistory(familyId, row.patient_id, kind, id, 'deleted', existing.verification_status || null, row.verification_status || null, existing.status || null, row.status || null, null, null, { before: existing }, actorId);
  return row;
}

async function addHistory(familyId, patientId, resourceType, resourceId, action, fromV, toV, fromS, toS, correctionReason, changedFields, snapshot, actorId) {
  await db.query(
    `INSERT INTO clinical_record_history (family_id,patient_id,resource_type,resource_id,action,from_verification_status,to_verification_status,from_status,to_status,correction_reason,changed_fields,snapshot,actor_user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [familyId, patientId, resourceType, resourceId, action, fromV, toV, fromS, toS, correctionReason || null, changedFields ? JSON.stringify(changedFields) : null, snapshot ? JSON.stringify(snapshot) : null, actorId]
  );
}

async function setVerification(kind, familyId, id, { verification_status, correction_reason, notes }, actorId = null) {
  const { table } = resolve(kind);
  const existing = await getById(kind, familyId, id);
  if (!existing) return null;
  const allowed = new Set(['unverified','verified','corrected','entered_in_error']);
  if (!allowed.has(verification_status)) { const e = new Error('Invalid verification_status'); e.status = 400; e.code = 'validation_error'; throw e; }
  const patch = { verification_status };
  if (verification_status === 'verified') { patch.verified_by = actorId; patch.verified_at = new Date().toISOString(); }
  if (notes !== undefined) patch.notes = notes;
  if (verification_status === 'entered_in_error' && existing.status !== undefined) {
    // try to mark status entered_in_error if column exists; safe to attempt in update payload
    patch.status = 'entered_in_error';
  }
  const allowedKeys = Object.keys(patch);
  const sets = allowedKeys.map((k,i)=>`${k}=$${i+3}`);
  const vals = [familyId, id, ...allowedKeys.map(k=>patch[k])];
  const { rows } = await db.query(`UPDATE ${table} SET ${sets.join(',')}, updated_at=NOW() WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING *`, vals);
  const row = rows[0];
  await addHistory(familyId, row.patient_id, kind, id, verification_status === 'corrected' ? 'corrected' : verification_status === 'verified' ? 'verified' : verification_status === 'entered_in_error' ? 'entered_in_error' : 'verification_updated', existing.verification_status || null, row.verification_status || null, existing.status || null, row.status || null, correction_reason || null, { verification_status, correction_reason, notes }, { before: existing, after: row }, actorId);
  return row;
}

async function listHistory(familyId, patientId, { resource_type, resource_id } = {}) {
  const params = [familyId, patientId];
  let where = 'family_id=$1 AND patient_id=$2';
  if (resource_type) { params.push(resource_type); where += ` AND resource_type=$${params.length}`; }
  if (resource_id) { params.push(resource_id); where += ` AND resource_id=$${params.length}`; }
  const { rows } = await db.query(`SELECT * FROM clinical_record_history WHERE ${where} ORDER BY created_at DESC`, params);
  return rows;
}

module.exports = { TABLES, list, getById, insert, update, softDelete, setVerification, listHistory, addHistory };