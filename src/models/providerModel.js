const db = require('../config/database');

async function listFacilities({ active, facility_type } = {}) {
  const params = []; const where = [];
  if (active === 'true' || active === true) where.push('is_active = TRUE');
  if (active === 'false' || active === false) where.push('is_active = FALSE');
  if (facility_type) { params.push(facility_type); where.push(`facility_type = $${params.length}`); }
  const { rows } = await db.query(`SELECT * FROM facilities ${where.length ? 'WHERE '+where.join(' AND ') : ''} ORDER BY name ASC`, params);
  return rows;
}
async function createFacility(payload, actorId=null) {
  const { rows } = await db.query(`INSERT INTO facilities (name, facility_type, address, phone, email, external_identifiers, notes, is_active, created_by, updated_by) VALUES ($1,COALESCE($2,'other'),$3,$4,$5,COALESCE($6,'{}'::jsonb),$7,COALESCE($8,TRUE),$9,$9) RETURNING *`, [String(payload.name||'').trim(), payload.facility_type||'other', payload.address||null, payload.phone||null, payload.email||null, payload.external_identifiers||{}, payload.notes||null, payload.is_active??true, actorId]);
  return rows[0];
}
async function updateFacility(id, payload, actorId=null) {
  const { rows } = await db.query(`UPDATE facilities SET name=COALESCE($2,name), facility_type=COALESCE($3,facility_type), address=COALESCE($4,address), phone=COALESCE($5,phone), email=COALESCE($6,email), external_identifiers=COALESCE($7,external_identifiers), notes=COALESCE($8,notes), is_active=COALESCE($9,is_active), updated_by=$10, deactivated_at=CASE WHEN COALESCE($9,is_active)=FALSE THEN COALESCE(deactivated_at,NOW()) WHEN COALESCE($9,is_active)=TRUE THEN NULL ELSE deactivated_at END, updated_at=NOW() WHERE id=$1 RETURNING *`, [id, payload.name?.trim()||null, payload.facility_type??null, payload.address??null, payload.phone??null, payload.email??null, payload.external_identifiers??null, payload.notes??null, payload.is_active??null, actorId]);
  return rows[0] || null;
}

async function listProviders({ active, provider_type, speciality_id, q } = {}) {
  const params = []; const where = [];
  if (active === 'true' || active === true) where.push('p.is_active = TRUE');
  if (active === 'false' || active === false) where.push('p.is_active = FALSE');
  if (provider_type) { params.push(provider_type); where.push(`p.provider_type = $${params.length}`); }
  if (speciality_id) { params.push(speciality_id); where.push(`(p.primary_speciality_id = $${params.length} OR EXISTS (SELECT 1 FROM provider_specialities ps WHERE ps.provider_id=p.id AND ps.speciality_id=$${params.length}))`); }
  if (q) { params.push(`%${q.toLowerCase()}%`); where.push(`(lower(p.name) LIKE $${params.length} OR lower(COALESCE(p.registration_identifier,'')) LIKE $${params.length})`); }
  const sql = `SELECT p.*, s.name AS primary_speciality_name, f.name AS facility_name,
    (SELECT COUNT(*)::int FROM providers d WHERE d.duplicate_of_provider_id = p.id OR (lower(d.name)=lower(p.name) AND d.id <> p.id)) AS possible_duplicate_count
    FROM providers p
    LEFT JOIN specialities s ON s.id = p.primary_speciality_id
    LEFT JOIN facilities f ON f.id = p.facility_id
    ${where.length ? 'WHERE '+where.join(' AND ') : ''}
    ORDER BY p.name ASC`;
  const { rows } = await db.query(sql, params);
  return rows;
}
async function getProvider(id) {
  const { rows } = await db.query(
    `SELECT p.*, s.name AS primary_speciality_name, f.name AS facility_name,
      COALESCE((SELECT json_agg(json_build_object('id', sp.id, 'name', sp.name, 'is_primary', ps.is_primary)) FROM provider_specialities ps JOIN specialities sp ON sp.id=ps.speciality_id WHERE ps.provider_id=p.id), '[]'::json) AS specialities
     FROM providers p LEFT JOIN specialities s ON s.id=p.primary_speciality_id LEFT JOIN facilities f ON f.id=p.facility_id WHERE p.id=$1`, [id]
  ); return rows[0] || null;
}
async function createProvider(payload, actorId=null) {
  const { rows } = await db.query(
    `INSERT INTO providers (provider_type, name, registration_identifier, primary_speciality_id, facility_id, phone, email, address, notes, is_active, duplicate_of_provider_id, metadata, created_by, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10,TRUE),$11,COALESCE($12,'{}'::jsonb),$13,$13) RETURNING *`,
    [payload.provider_type, String(payload.name||'').trim(), payload.registration_identifier||null, payload.primary_speciality_id||null, payload.facility_id||null, payload.phone||null, payload.email||null, payload.address||null, payload.notes||null, payload.is_active??true, payload.duplicate_of_provider_id||null, payload.metadata||{}, actorId]
  );
  const provider = rows[0];
  const specIds = Array.isArray(payload.speciality_ids) ? payload.speciality_ids : (payload.primary_speciality_id ? [payload.primary_speciality_id] : []);
  for (const sid of specIds) {
    await db.query(`INSERT INTO provider_specialities (provider_id, speciality_id, is_primary) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [provider.id, sid, sid === (payload.primary_speciality_id || specIds[0])]);
  }
  return getProvider(provider.id);
}
async function updateProvider(id, payload, actorId=null) {
  const { rows } = await db.query(
    `UPDATE providers SET provider_type=COALESCE($2,provider_type), name=COALESCE($3,name), registration_identifier=COALESCE($4,registration_identifier), primary_speciality_id=COALESCE($5,primary_speciality_id), facility_id=COALESCE($6,facility_id), phone=COALESCE($7,phone), email=COALESCE($8,email), address=COALESCE($9,address), notes=COALESCE($10,notes), is_active=COALESCE($11,is_active), duplicate_of_provider_id=COALESCE($12,duplicate_of_provider_id), metadata=COALESCE($13,metadata), updated_by=$14, deactivated_at=CASE WHEN COALESCE($11,is_active)=FALSE THEN COALESCE(deactivated_at,NOW()) WHEN COALESCE($11,is_active)=TRUE THEN NULL ELSE deactivated_at END, updated_at=NOW() WHERE id=$1 RETURNING *`,
    [id, payload.provider_type??null, payload.name?.trim()||null, payload.registration_identifier??null, payload.primary_speciality_id??null, payload.facility_id??null, payload.phone??null, payload.email??null, payload.address??null, payload.notes??null, payload.is_active??null, payload.duplicate_of_provider_id??null, payload.metadata??null, actorId]
  );
  if (!rows[0]) return null;
  if (Array.isArray(payload.speciality_ids)) {
    await db.query('DELETE FROM provider_specialities WHERE provider_id=$1', [id]);
    for (const sid of payload.speciality_ids) {
      await db.query(`INSERT INTO provider_specialities (provider_id, speciality_id, is_primary) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [id, sid, sid === (payload.primary_speciality_id || payload.speciality_ids[0])]);
    }
  }
  return getProvider(id);
}
async function linkProviderSpeciality(providerId, specialityId, isPrimary=false) {
  await db.query(`INSERT INTO provider_specialities (provider_id,speciality_id,is_primary) VALUES ($1,$2,$3) ON CONFLICT (provider_id,speciality_id) DO UPDATE SET is_primary=EXCLUDED.is_primary`, [providerId, specialityId, !!isPrimary]);
  return getProvider(providerId);
}

async function deleteFacility(id) {
  const { rows } = await db.query('DELETE FROM facilities WHERE id = $1 RETURNING *', [id]);
  return rows[0] || null;
}
async function deleteProvider(id) {
  const { rows } = await db.query('DELETE FROM providers WHERE id = $1 RETURNING *', [id]);
  return rows[0] || null;
}

module.exports = { listFacilities, createFacility, updateFacility, deleteFacility, listProviders, getProvider, createProvider, updateProvider, deleteProvider, linkProviderSpeciality };