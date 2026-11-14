const db = require('../config/database');

async function listCases(familyId, { patient_id, status, speciality_id } = {}) {
  const params = [familyId]; const where = ['c.family_id = $1', 'c.deleted_at IS NULL'];
  if (patient_id) { params.push(patient_id); where.push(`c.patient_id = $${params.length}`); }
  if (status) { params.push(status); where.push(`c.status = $${params.length}`); }
  if (speciality_id) { params.push(speciality_id); where.push(`EXISTS (SELECT 1 FROM case_specialities cs WHERE cs.case_id=c.id AND cs.speciality_id=$${params.length})`); }
  const sql = `SELECT c.*,
      COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'is_primary', cs.is_primary)) FROM case_specialities cs JOIN specialities s ON s.id=cs.speciality_id WHERE cs.case_id=c.id), '[]'::json) AS specialities,
      COALESCE((SELECT json_agg(json_build_object('link_id', cp.id, 'provider_id', p.id, 'name', p.name, 'provider_type', p.provider_type, 'role', cp.role, 'start_date', cp.start_date, 'end_date', cp.end_date)) FROM case_providers cp JOIN providers p ON p.id=cp.provider_id WHERE cp.case_id=c.id), '[]'::json) AS providers
    FROM medical_cases c
    WHERE ${where.join(' AND ')}
    ORDER BY c.updated_at DESC, c.created_at DESC`;
  const { rows } = await db.query(sql, params);
  return rows;
}

async function getCase(familyId, caseId) {
  const { rows } = await db.query(
    `SELECT c.*,
      COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'is_primary', cs.is_primary)) FROM case_specialities cs JOIN specialities s ON s.id=cs.speciality_id WHERE cs.case_id=c.id), '[]'::json) AS specialities,
      COALESCE((SELECT json_agg(json_build_object('link_id', cp.id, 'provider_id', p.id, 'name', p.name, 'provider_type', p.provider_type, 'role', cp.role, 'start_date', cp.start_date, 'end_date', cp.end_date, 'notes', cp.notes)) FROM case_providers cp JOIN providers p ON p.id=cp.provider_id WHERE cp.case_id=c.id), '[]'::json) AS providers,
      COALESCE((SELECT json_agg(h ORDER BY h.created_at DESC) FROM medical_case_history h WHERE h.case_id=c.id), '[]'::json) AS history
    FROM medical_cases c WHERE c.family_id=$1 AND c.id=$2 AND c.deleted_at IS NULL`, [familyId, caseId]
  );
  return rows[0] || null;
}

async function createCase(familyId, payload, actorId=null) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO medical_cases (family_id, patient_id, title, description, status, start_date, end_date, primary_diagnosis_text, metadata, created_by, updated_by)
       VALUES ($1,$2,$3,$4,COALESCE($5,'active'),$6,$7,$8,COALESCE($9,'{}'::jsonb),$10,$10) RETURNING *`,
      [familyId, payload.patient_id, String(payload.title||'').trim(), payload.description||null, payload.status||'active', payload.start_date||null, payload.end_date||null, payload.primary_diagnosis_text||null, payload.metadata||{}, actorId]
    );
    const c = rows[0];
    const specIds = Array.isArray(payload.speciality_ids) ? payload.speciality_ids : [];
    for (const sid of specIds) await client.query(`INSERT INTO case_specialities (case_id,speciality_id,is_primary,linked_by) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [c.id, sid, sid === (payload.primary_speciality_id || specIds[0]), actorId]);
    const providerLinks = Array.isArray(payload.providers) ? payload.providers : [];
    for (const p of providerLinks) {
      if (!p || !p.provider_id) continue;
      await client.query(`INSERT INTO case_providers (case_id,provider_id,role,start_date,end_date,notes,linked_by) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, [c.id, p.provider_id, p.role||null, p.start_date||null, p.end_date||null, p.notes||null, actorId]);
    }
    await client.query(`INSERT INTO medical_case_history (case_id, action, to_status, changed_fields, actor_user_id) VALUES ($1,'created',$2,$3,$4)`, [c.id, c.status, JSON.stringify({ title: c.title, patient_id: c.patient_id }), actorId]);
    await client.query('COMMIT');
    return getCase(familyId, c.id);
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

const ALLOWED_TRANSITIONS = {
  active: new Set(['monitoring','resolved','closed']),
  monitoring: new Set(['active','resolved','closed']),
  resolved: new Set(['active','monitoring','closed']),
  closed: new Set(['active','monitoring']),
};

async function updateCase(familyId, caseId, payload, actorId=null) {
  const existing = await getCase(familyId, caseId); if (!existing) return null;
  const nextStatus = payload.status || existing.status;
  if (payload.status && payload.status !== existing.status) {
    const allowed = ALLOWED_TRANSITIONS[existing.status] || new Set();
    if (!allowed.has(payload.status)) {
      const err = new Error(`Invalid status transition: ${existing.status} -> ${payload.status}`); err.status = 400; err.code = 'validation_error'; throw err;
    }
  }
  const { rows } = await db.query(
    `UPDATE medical_cases SET title=COALESCE($3,title), description=COALESCE($4,description), status=$5, start_date=COALESCE($6,start_date), end_date=COALESCE($7,end_date), primary_diagnosis_text=COALESCE($8,primary_diagnosis_text), metadata=COALESCE($9,metadata), updated_by=$10,
      closed_at = CASE WHEN $5='closed' AND status <> 'closed' THEN NOW() WHEN $5 <> 'closed' THEN closed_at ELSE closed_at END,
      reopened_at = CASE WHEN status='closed' AND $5 <> 'closed' THEN NOW() ELSE reopened_at END,
      updated_at=NOW()
     WHERE family_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING *`,
    [familyId, caseId, payload.title?.trim()||null, payload.description??null, nextStatus, payload.start_date??null, payload.end_date??null, payload.primary_diagnosis_text??null, payload.metadata??null, actorId]
  );
  if (!rows[0]) return null;
  await db.query(`INSERT INTO medical_case_history (case_id, action, from_status, to_status, changed_fields, actor_user_id) VALUES ($1,$2,$3,$4,$5,$6)`, [caseId, payload.status && payload.status !== existing.status ? (payload.status==='closed' ? 'closed' : existing.status==='closed' ? 'reopened' : 'status_changed') : 'updated', existing.status, nextStatus, JSON.stringify(payload), actorId]);
  return getCase(familyId, caseId);
}

async function linkSpeciality(familyId, caseId, specialityId, isPrimary=false, actorId=null) {
  const c = await getCase(familyId, caseId); if (!c) return null;
  await db.query(`INSERT INTO case_specialities (case_id,speciality_id,is_primary,linked_by) VALUES ($1,$2,$3,$4) ON CONFLICT (case_id,speciality_id) DO UPDATE SET is_primary=EXCLUDED.is_primary`, [caseId, specialityId, !!isPrimary, actorId]);
  await db.query(`INSERT INTO medical_case_history (case_id, action, changed_fields, actor_user_id) VALUES ($1,'speciality_linked',$2,$3)`, [caseId, JSON.stringify({ speciality_id: specialityId, is_primary: !!isPrimary }), actorId]);
  return getCase(familyId, caseId);
}
async function unlinkSpeciality(familyId, caseId, specialityId, actorId=null) {
  const c = await getCase(familyId, caseId); if (!c) return null;
  await db.query(`DELETE FROM case_specialities WHERE case_id=$1 AND speciality_id=$2`, [caseId, specialityId]);
  await db.query(`INSERT INTO medical_case_history (case_id, action, changed_fields, actor_user_id) VALUES ($1,'speciality_unlinked',$2,$3)`, [caseId, JSON.stringify({ speciality_id: specialityId }), actorId]);
  return getCase(familyId, caseId);
}
async function linkProvider(familyId, caseId, payload, actorId=null) {
  const c = await getCase(familyId, caseId); if (!c) return null;
  await db.query(`INSERT INTO case_providers (case_id,provider_id,role,start_date,end_date,notes,linked_by) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, [caseId, payload.provider_id, payload.role||null, payload.start_date||null, payload.end_date||null, payload.notes||null, actorId]);
  await db.query(`INSERT INTO medical_case_history (case_id, action, changed_fields, actor_user_id) VALUES ($1,'provider_linked',$2,$3)`, [caseId, JSON.stringify(payload), actorId]);
  return getCase(familyId, caseId);
}
async function unlinkProvider(familyId, caseId, linkId, actorId=null) {
  const c = await getCase(familyId, caseId); if (!c) return null;
  await db.query(`DELETE FROM case_providers WHERE id=$1 AND case_id=$2`, [linkId, caseId]);
  await db.query(`INSERT INTO medical_case_history (case_id, action, changed_fields, actor_user_id) VALUES ($1,'provider_unlinked',$2,$3)`, [caseId, JSON.stringify({ link_id: linkId }), actorId]);
  return getCase(familyId, caseId);
}

module.exports = { listCases, getCase, createCase, updateCase, linkSpeciality, unlinkSpeciality, linkProvider, unlinkProvider };