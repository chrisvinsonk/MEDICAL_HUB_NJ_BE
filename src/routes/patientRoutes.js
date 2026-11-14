const router = require('express').Router();
const patientModel = require('../models/patientModel');
const clinicalBackgroundModel = require('../models/clinicalBackgroundModel');
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');

router.use(authContext({ required: process.env.NODE_ENV === 'production' }));

function validationError(res, message) {
  return res.status(400).json({ error: { code: 'validation_error', message } });
}

async function enforcePatientAccessIfUser(req, res, mode = 'read') {
  const userId = req.auth?.userId || req.headers['x-user-id'];
  const patientId = req.params.id || req.params.patientId;
  if (!userId) return { ok: true, devBypass: true };
  if (!patientId || !req.familyId) return { ok: false, status: 403, message: 'Patient access denied' };
  const membership = await getMembership(req.familyId, userId);
  const grant = await getPatientAccessGrant(patientId, userId);
  if (!membership) return { ok: false, status: 403, message: 'Active family membership required' };
  if (!grant || String(grant.family_id) !== String(req.familyId)) return { ok: false, status: 403, message: 'No explicit patient access grant' };
  if (mode === 'write' && !(grant.access_level === 'write' || grant.access_level === 'manage' || grant.can_edit_clinical)) return { ok: false, status: 403, message: 'Write access denied' };
  req.membership = membership; req.patientGrant = grant; return { ok: true };
}

router.get('/', requireFamilyScope, audit('patient.list', 'patient'), async (req, res, next) => {
  try {
    // if user context present, only return patients with explicit grants (or dev bypass)
    const userId = req.auth?.userId || req.headers['x-user-id'];
    const patients = await patientModel.listByFamily(req.familyId);
    if (!userId) return res.json({ data: patients, meta: { count: patients.length } });
    const filtered = [];
    for (const p of patients) {
      const grant = await getPatientAccessGrant(p.id, userId);
      if (grant) filtered.push(p);
    }
    res.json({ data: filtered, meta: { count: filtered.length, scoped: true } });
  } catch (err) { next(err); }
});

router.post('/', requireFamilyScope, audit('patient.create', 'patient'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const legalName = body.legal_name || body.legalName;
    if (!legalName || !String(legalName).trim()) return validationError(res, 'legal_name is required');
    const actorUserId = req.auth?.userId || req.headers['x-user-id'] || body.actor_user_id || null;
    const patient = await patientModel.create(req.familyId, {
      ...body,
      legal_name: String(legalName).trim(),
      preferred_name: body.preferred_name ?? body.preferredName ?? null,
      date_of_birth: body.date_of_birth ?? body.dateOfBirth ?? null,
      blood_group: body.blood_group ?? body.bloodGroup ?? null,
      actor_user_id: actorUserId,
    });
    // auto-grant creator manage access when user context exists (supports M2 flows/tests)
    if (actorUserId) {
      const db = require('../config/database');
      await db.query(
        `INSERT INTO patient_access_grants (patient_id, family_id, user_id, granted_by, access_level, can_view_documents, can_edit_clinical, can_manage_access, reason)
         VALUES ($1,$2,$3,$3,'manage',true,true,true,'creator auto-grant')
         ON CONFLICT (patient_id, user_id) WHERE revoked_at IS NULL AND deleted_at IS NULL DO NOTHING`,
        [patient.id, req.familyId, actorUserId]
      );
    }
    res.status(201).json({ data: patient });
  } catch (err) { next(err); }
});

router.get('/:id', requireFamilyScope, audit('patient.read', 'patient'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const patient = await patientModel.getById(req.familyId, req.params.id);
    if (!patient) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: patient });
  } catch (err) { next(err); }
});

router.put('/:id', requireFamilyScope, audit('patient.update', 'patient'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const body = req.body || {};
    const patient = await patientModel.update(req.familyId, req.params.id, {
      ...body,
      legal_name: body.legal_name ?? body.legalName,
      preferred_name: body.preferred_name ?? body.preferredName,
      date_of_birth: body.date_of_birth ?? body.dateOfBirth,
      blood_group: body.blood_group ?? body.bloodGroup,
      actor_user_id: req.auth?.userId || req.headers['x-user-id'] || body.actor_user_id || null,
    });
    if (!patient) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: patient });
  } catch (err) { next(err); }
});

router.delete('/:id', requireFamilyScope, audit('patient.delete', 'patient'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const deleted = await patientModel.softDelete(req.familyId, req.params.id, req.auth?.userId || req.headers['x-user-id'] || req.body?.actor_user_id || null);
    if (!deleted) return res.status(404).json({ error: { code: 'not_found', message: 'Patient not found' } });
    res.json({ data: deleted, message: 'Patient deleted' });
  } catch (err) { next(err); }
});

// FHR-026: allergies and medical background (conditions)
router.get('/:id/allergies', requireFamilyScope, audit('patient.allergies.list', 'patient_allergy'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const rows = await clinicalBackgroundModel.listAllergies(req.familyId, req.params.id);
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (err) { next(err); }
});
router.post('/:id/allergies', requireFamilyScope, audit('patient.allergies.create', 'patient_allergy'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const body = req.body || {};
    if (!body.state) return validationError(res, 'state is required (known|no_known_allergies|unknown|not_recorded)');
    const row = await clinicalBackgroundModel.createAllergy(req.familyId, req.params.id, { ...body, recorded_by: req.auth?.userId || req.headers['x-user-id'] || body.recorded_by || null });
    res.status(201).json({ data: row });
  } catch (err) { next(err); }
});

router.get('/:id/conditions', requireFamilyScope, audit('patient.conditions.list', 'patient_condition'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'read');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const rows = await clinicalBackgroundModel.listConditions(req.familyId, req.params.id);
    res.json({ data: rows, meta: { count: rows.length } });
  } catch (err) { next(err); }
});
router.post('/:id/conditions', requireFamilyScope, audit('patient.conditions.create', 'patient_condition'), async (req, res, next) => {
  try {
    const access = await enforcePatientAccessIfUser(req, res, 'write');
    if (!access.ok) return res.status(access.status).json({ error: { code: 'forbidden', message: access.message } });
    const body = req.body || {};
    if (!body.state) return validationError(res, 'state is required (known|none|unknown|not_recorded)');
    const row = await clinicalBackgroundModel.createCondition(req.familyId, req.params.id, { ...body, recorded_by: req.auth?.userId || req.headers['x-user-id'] || body.recorded_by || null });
    res.status(201).json({ data: row });
  } catch (err) { next(err); }
});

module.exports = router;
