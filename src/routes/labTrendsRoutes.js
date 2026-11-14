const router = require('express').Router();
const db = require('../config/database');
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');
const patientModel = require('../models/patientModel');

router.use(authContext({ required: false }));
async function ensurePatientAccess(req, patientId) {
  const userId = req.auth?.userId || req.headers['x-user-id'];
  if (!userId) return { ok: true };
  const membership = await getMembership(req.familyId, userId);
  if (!membership) return { ok: false, status: 403, message: 'Active family membership required' };
  const patient = await patientModel.getById(req.familyId, patientId);
  if (!patient) return { ok: false, status: 404, message: 'Patient not found' };
  const grant = await getPatientAccessGrant(patientId, userId);
  if (!grant || String(grant.family_id) !== String(req.familyId)) return { ok: false, status: 403, message: 'No explicit patient access grant' };
  return { ok: true };
}

function normalizeUnit(u){ return u ? String(u).trim().toLowerCase().replace(/\s+/g,'') : ''; }

router.get('/patient/:patientId', requireFamilyScope, audit('lab_trends.read','observation'), async (req,res,next)=>{ try {
  const a=await ensurePatientAccess(req, req.params.patientId); if(!a.ok) return res.status(a.status).json({error:{code:a.status===404?'not_found':'forbidden',message:a.message}});
  const { rows } = await db.query(
    `SELECT o.*, i.source_document_id AS investigation_source_document_id
     FROM observations o
     LEFT JOIN investigations i ON i.id = o.investigation_id
     WHERE o.family_id=$1 AND o.patient_id=$2 AND o.deleted_at IS NULL
     ORDER BY COALESCE(o.observed_date, o.recorded_at::date) ASC, o.created_at ASC`,
    [req.familyId, req.params.patientId]
  );
  const groups = new Map();
  for (const r of rows) {
    const nameKey = String(r.test_name || 'Unknown test').trim().toLowerCase();
    const unitKey = normalizeUnit(r.unit);
    const valueType = r.value_type || 'text';
    // comparability: only numeric observations with same test name + same normalized unit (and not mixed methods context unavailable -> treated as same key but method not tracked)
    const comparable = valueType === 'numeric' && r.value_numeric !== null && r.value_numeric !== undefined;
    const groupKey = `${nameKey}||${unitKey}||${valueType}`;
    if (!groups.has(groupKey)) groups.set(groupKey, { test_name: r.test_name, normalized_unit: unitKey || null, unit: r.unit || null, value_type: valueType, comparable, points: [], excluded_non_numeric: 0, method_mixing_note: 'Method compatibility not explicitly tracked; results grouped by test name and unit only. Do not compare across incompatible methods/units.' });
    const g = groups.get(groupKey);
    const point = {
      id: r.id,
      observed_date: r.observed_date,
      recorded_at: r.recorded_at,
      value_numeric: r.value_numeric,
      value_text: r.value_text,
      value_boolean: r.value_boolean,
      unit: r.unit,
      reference_range_text: r.reference_range_text,
      reference_low: r.reference_low,
      reference_high: r.reference_high,
      abnormal_flag: r.abnormal_flag,
      source_document_id: r.source_document_id || r.investigation_source_document_id || null,
      investigation_id: r.investigation_id,
      encounter_id: r.encounter_id,
      case_id: r.case_id,
      notes: r.notes,
      original_text_result: r.original_text_result,
      verification_status: r.verification_status,
    };
    if (comparable) g.points.push(point); else g.excluded_non_numeric += 1, g.points.push({ ...point, plotted: false, reason: 'Non-numeric/incompatible value type excluded from numeric trend plot' });
  }
  const series = Array.from(groups.values()).map(g => ({
    ...g,
    count: g.points.length,
    plotted_count: g.points.filter(p => p.value_numeric !== null && p.value_numeric !== undefined && g.comparable).length,
  }));
  res.json({ data: series, meta: { note: 'Comparable results plotted only when numeric with same test name and unit. Incompatible units/methods/types are not mixed; no diagnostic interpretation provided. Source reports accessible via source_document_id when present.', no_diagnostic_interpretation: true } });
} catch(e){next(e);} });

module.exports = router;
