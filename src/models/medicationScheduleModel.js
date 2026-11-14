const db = require('../config/database');

function pick(body, allowed) { const out = {}; for (const k of allowed) if (body[k] !== undefined) out[k] = body[k]; return out; }
const ALLOWED = ['patient_id','case_id','medication_order_id','medication_statement_id','medication_name','schedule_source','is_user_confirmed_active','dose_text','route','frequency_text','schedule_times','timezone','start_date','end_date','status','reminders_opt_in','reminder_preferences','notes'];
const ADH_ALLOWED = ['entry_at','status','dose_text','notes'];

async function listSchedules(familyId, patientId) {
  const { rows } = await db.query('SELECT * FROM medication_schedules WHERE family_id=$1 AND patient_id=$2 AND deleted_at IS NULL ORDER BY COALESCE(start_date, created_at::date) DESC, created_at DESC', [familyId, patientId]);
  return rows;
}
async function getSchedule(familyId, id) {
  const { rows } = await db.query('SELECT * FROM medication_schedules WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL LIMIT 1', [familyId, id]);
  return rows[0] || null;
}
async function createSchedule(familyId, payload, actorId = null) {
  const data = pick(payload, ALLOWED);
  // never infer active from old prescription: require explicit confirmation flag/source semantics; default user_confirmed+true
  if (data.is_user_confirmed_active === undefined) data.is_user_confirmed_active = data.schedule_source === 'prescribed_reference' ? false : true;
  if (!data.schedule_source) data.schedule_source = data.is_user_confirmed_active ? 'user_confirmed' : 'prescribed_reference';
  if (data.schedule_times && typeof data.schedule_times !== 'string') data.schedule_times = JSON.stringify(data.schedule_times);
  if (data.reminder_preferences && typeof data.reminder_preferences !== 'string') data.reminder_preferences = JSON.stringify(data.reminder_preferences);
  const cols = ['family_id','created_by','updated_by', ...Object.keys(data)];
  const vals = [familyId, actorId, actorId, ...Object.values(data)];
  const { rows } = await db.query(`INSERT INTO medication_schedules (${cols.join(',')}) VALUES (${cols.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`, vals);
  return rows[0];
}
async function updateSchedule(familyId, id, payload, actorId = null) {
  const data = pick(payload, ALLOWED.filter(k=>k!=='patient_id'));
  if (data.schedule_times && typeof data.schedule_times !== 'string') data.schedule_times = JSON.stringify(data.schedule_times);
  if (data.reminder_preferences && typeof data.reminder_preferences !== 'string') data.reminder_preferences = JSON.stringify(data.reminder_preferences);
  const keys = Object.keys(data); if (!keys.length) return getSchedule(familyId, id);
  const sets = keys.map((k,i)=>`${k}=$${i+3}`); const vals = [familyId,id,...keys.map(k=>data[k]),actorId];
  const { rows } = await db.query(`UPDATE medication_schedules SET ${sets.join(',')}, updated_by=$${vals.length}, updated_at=NOW() WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING *`, vals);
  return rows[0] || null;
}
async function listAdherence(familyId, scheduleId) {
  const { rows } = await db.query('SELECT * FROM medication_adherence_entries WHERE family_id=$1 AND schedule_id=$2 AND deleted_at IS NULL ORDER BY entry_at DESC', [familyId, scheduleId]);
  return rows;
}
async function addAdherence(familyId, patientId, scheduleId, payload, actorId = null) {
  const data = pick(payload, ADH_ALLOWED);
  const cols = ['family_id','patient_id','schedule_id','recorded_by', ...Object.keys(data)];
  const vals = [familyId, patientId, scheduleId, actorId, ...Object.values(data)];
  const { rows } = await db.query(`INSERT INTO medication_adherence_entries (${cols.join(',')}) VALUES (${cols.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`, vals);
  return rows[0];
}
module.exports = { listSchedules, getSchedule, createSchedule, updateSchedule, listAdherence, addAdherence };
