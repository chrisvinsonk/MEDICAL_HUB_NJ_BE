const db = require('../config/database');

function pick(body, allowed) {
  const out = {};
  for (const k of allowed) if (body[k] !== undefined) out[k] = body[k];
  return out;
}

const ALLOWED = ['patient_id','case_id','provider_id','facility_id','title','appointment_type','status','start_at','end_at','timezone','reason','notes','cancellation_reason','cancelled_at','reminders_opt_in','reminder_preferences','metadata'];

async function list(familyId, patientId, { case_id } = {}) {
  const params = [familyId, patientId];
  let where = 'family_id=$1 AND patient_id=$2 AND deleted_at IS NULL';
  if (case_id) { params.push(case_id); where += ` AND case_id=$${params.length}`; }
  const { rows } = await db.query(`SELECT * FROM appointments WHERE ${where} ORDER BY start_at DESC, created_at DESC`, params);
  return rows;
}

async function getById(familyId, id) {
  const { rows } = await db.query('SELECT * FROM appointments WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL LIMIT 1', [familyId, id]);
  return rows[0] || null;
}

async function create(familyId, payload, actorId = null) {
  const data = pick(payload, ALLOWED);
  if (data.reminder_preferences && typeof data.reminder_preferences !== 'string') data.reminder_preferences = JSON.stringify(data.reminder_preferences);
  if (data.metadata && typeof data.metadata !== 'string') data.metadata = JSON.stringify(data.metadata);
  const cols = ['family_id','created_by','updated_by', ...Object.keys(data)];
  const vals = [familyId, actorId, actorId, ...Object.values(data)];
  const placeholders = cols.map((_,i)=>`$${i+1}`);
  const { rows } = await db.query(`INSERT INTO appointments (${cols.join(',')}) VALUES (${placeholders.join(',')}) RETURNING *`, vals);
  return rows[0];
}

async function update(familyId, id, payload, actorId = null) {
  const data = pick(payload, ALLOWED.filter(k => k !== 'patient_id'));
  if (data.reminder_preferences && typeof data.reminder_preferences !== 'string') data.reminder_preferences = JSON.stringify(data.reminder_preferences);
  if (data.metadata && typeof data.metadata !== 'string') data.metadata = JSON.stringify(data.metadata);
  // cancellation semantics
  if (data.status === 'cancelled' && data.cancelled_at === undefined) data.cancelled_at = new Date().toISOString();
  const keys = Object.keys(data);
  if (!keys.length) return getById(familyId, id);
  const sets = keys.map((k,i)=>`${k}=$${i+3}`);
  const vals = [familyId, id, ...keys.map(k=>data[k]), actorId];
  const { rows } = await db.query(`UPDATE appointments SET ${sets.join(',')}, updated_by=$${vals.length}, updated_at=NOW() WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING *`, vals);
  return rows[0] || null;
}

module.exports = { list, getById, create, update };
