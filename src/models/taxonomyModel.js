const db = require('../config/database');

function normAliases(aliases) {
  if (!aliases) return [];
  if (Array.isArray(aliases)) return aliases.map(a => String(a).trim()).filter(Boolean);
  if (typeof aliases === 'string') return aliases.split(',').map(a => a.trim()).filter(Boolean);
  return [];
}

async function listSpecialities({ active, q } = {}) {
  const params = [];
  const where = [];
  if (active === 'true' || active === true) where.push('is_active = TRUE');
  if (active === 'false' || active === false) where.push('is_active = FALSE');
  if (q) { params.push(`%${q.toLowerCase()}%`); where.push(`(lower(name) LIKE $${params.length} OR lower(code) LIKE $${params.length} OR EXISTS (SELECT 1 FROM unnest(aliases) a WHERE lower(a) LIKE $${params.length}))`); }
  const sql = `SELECT * FROM specialities ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY display_order ASC, name ASC`;
  const { rows } = await db.query(sql, params);
  return rows;
}
async function getSpeciality(id) { const { rows } = await db.query('SELECT * FROM specialities WHERE id = $1', [id]); return rows[0] || null; }
async function createSpeciality(payload, actorId = null) {
  const { rows } = await db.query(
    `INSERT INTO specialities (name, code, aliases, description, display_order, is_active, metadata, created_by, updated_by)
     VALUES ($1,$2,$3,$4,COALESCE($5,100),COALESCE($6,TRUE),COALESCE($7,'{}'::jsonb),$8,$8) RETURNING *`,
    [String(payload.name || '').trim(), payload.code || null, normAliases(payload.aliases), payload.description || null, payload.display_order ?? null, payload.is_active ?? true, payload.metadata || {}, actorId]
  ); return rows[0];
}
async function updateSpeciality(id, payload, actorId = null) {
  const existing = await getSpeciality(id); if (!existing) return null;
  const aliases = payload.aliases !== undefined ? normAliases(payload.aliases) : existing.aliases;
  const { rows } = await db.query(
    `UPDATE specialities SET name = COALESCE($2,name), code = COALESCE($3,code), aliases = $4, description = COALESCE($5,description), display_order = COALESCE($6,display_order), is_active = COALESCE($7,is_active), metadata = COALESCE($8,metadata), updated_by = $9, deactivated_at = CASE WHEN COALESCE($7,is_active) = FALSE THEN COALESCE(deactivated_at, NOW()) WHEN COALESCE($7,is_active) = TRUE THEN NULL ELSE deactivated_at END, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, payload.name?.trim() || null, payload.code ?? null, aliases, payload.description ?? null, payload.display_order ?? null, payload.is_active ?? null, payload.metadata ?? null, actorId]
  ); return rows[0] || null;
}
async function deactivateSpeciality(id, actorId = null) {
  const { rows } = await db.query(`UPDATE specialities SET is_active = FALSE, deactivated_at = COALESCE(deactivated_at,NOW()), updated_by = $2, updated_at = NOW() WHERE id = $1 RETURNING *`, [id, actorId]); return rows[0] || null;
}

async function listDocumentCategories({ active } = {}) {
  const where = active === 'true' || active === true ? 'WHERE is_active = TRUE' : active === 'false' || active === false ? 'WHERE is_active = FALSE' : '';
  const { rows } = await db.query(`SELECT * FROM document_categories ${where} ORDER BY display_order ASC, name ASC`);
  return rows;
}
async function createDocumentCategory(payload, actorId = null) {
  const { rows } = await db.query(`INSERT INTO document_categories (name, code, description, display_order, is_active, metadata, created_by, updated_by) VALUES ($1,$2,$3,COALESCE($4,100),COALESCE($5,TRUE),COALESCE($6,'{}'::jsonb),$7,$7) RETURNING *`, [String(payload.name||'').trim(), payload.code||null, payload.description||null, payload.display_order??null, payload.is_active??true, payload.metadata||{}, actorId]);
  return rows[0];
}
async function updateDocumentCategory(id, payload, actorId = null) {
  const { rows } = await db.query(`UPDATE document_categories SET name=COALESCE($2,name), code=COALESCE($3,code), description=COALESCE($4,description), display_order=COALESCE($5,display_order), is_active=COALESCE($6,is_active), metadata=COALESCE($7,metadata), updated_by=$8, deactivated_at=CASE WHEN COALESCE($6,is_active)=FALSE THEN COALESCE(deactivated_at,NOW()) WHEN COALESCE($6,is_active)=TRUE THEN NULL ELSE deactivated_at END, updated_at=NOW() WHERE id=$1 RETURNING *`, [id, payload.name?.trim()||null, payload.code??null, payload.description??null, payload.display_order??null, payload.is_active??null, payload.metadata??null, actorId]);
  return rows[0] || null;
}

async function listTags({ active, tag_type } = {}) {
  const params = []; const where = [];
  if (active === 'true' || active === true) where.push('is_active = TRUE');
  if (active === 'false' || active === false) where.push('is_active = FALSE');
  if (tag_type) { params.push(tag_type); where.push(`tag_type = $${params.length}`); }
  const { rows } = await db.query(`SELECT * FROM taxonomy_tags ${where.length ? 'WHERE '+where.join(' AND ') : ''} ORDER BY tag_type ASC, display_order ASC, name ASC`, params);
  return rows;
}
async function createTag(payload, actorId = null) {
  const { rows } = await db.query(`INSERT INTO taxonomy_tags (name, tag_type, description, display_order, is_active, metadata, created_by, updated_by) VALUES ($1,COALESCE($2,'general'),$3,COALESCE($4,100),COALESCE($5,TRUE),COALESCE($6,'{}'::jsonb),$7,$7) RETURNING *`, [String(payload.name||'').trim(), payload.tag_type||'general', payload.description||null, payload.display_order??null, payload.is_active??true, payload.metadata||{}, actorId]);
  return rows[0];
}
async function updateTag(id, payload, actorId = null) {
  const { rows } = await db.query(`UPDATE taxonomy_tags SET name=COALESCE($2,name), tag_type=COALESCE($3,tag_type), description=COALESCE($4,description), display_order=COALESCE($5,display_order), is_active=COALESCE($6,is_active), metadata=COALESCE($7,metadata), updated_by=$8, deactivated_at=CASE WHEN COALESCE($6,is_active)=FALSE THEN COALESCE(deactivated_at,NOW()) WHEN COALESCE($6,is_active)=TRUE THEN NULL ELSE deactivated_at END, updated_at=NOW() WHERE id=$1 RETURNING *`, [id, payload.name?.trim()||null, payload.tag_type??null, payload.description??null, payload.display_order??null, payload.is_active??null, payload.metadata??null, actorId]);
  return rows[0] || null;
}

module.exports = {
  listSpecialities, getSpeciality, createSpeciality, updateSpeciality, deactivateSpeciality,
  listDocumentCategories, createDocumentCategory, updateDocumentCategory,
  listTags, createTag, updateTag,
};
