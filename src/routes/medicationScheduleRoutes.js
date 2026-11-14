const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');
const patientModel = require('../models/patientModel');
const model = require('../models/medicationScheduleModel');

router.use(authContext({ required: false }));
async function ensurePatientAccess(req, patientId, mode='read') {
  const userId = req.auth?.userId || req.headers['x-user-id'];
  if (!userId) return { ok: true };
  const membership = await getMembership(req.familyId, userId);
  if (!membership) return { ok: false, status: 403, message: 'Active family membership required' };
  const patient = await patientModel.getById(req.familyId, patientId);
  if (!patient) return { ok: false, status: 404, message: 'Patient not found' };
  const grant = await getPatientAccessGrant(patientId, userId);
  if (!grant || String(grant.family_id) !== String(req.familyId)) return { ok: false, status: 403, message: 'No explicit patient access grant' };
  if (mode === 'write' && !(grant.access_level === 'write' || grant.access_level === 'manage' || grant.can_edit_clinical)) return { ok: false, status: 403, message: 'Write access denied' };
  return { ok: true };
}

router.get('/patient/:patientId', requireFamilyScope, audit('med_schedule.list','medication_schedule'), async (req,res,next)=>{ try {
  const a = await ensurePatientAccess(req, req.params.patientId,'read'); if(!a.ok) return res.status(a.status).json({ error:{code:a.status===404?'not_found':'forbidden', message:a.message} });
  res.json({ data: await model.listSchedules(req.familyId, req.params.patientId) });
} catch(e){next(e);} });

router.post('/', requireFamilyScope, audit('med_schedule.create','medication_schedule'), async (req,res,next)=>{ try {
  const body=req.body||{}; if(!body.patient_id||!body.medication_name) return res.status(400).json({error:{code:'validation_error',message:'patient_id and medication_name are required'}});
  const a = await ensurePatientAccess(req, body.patient_id,'write'); if(!a.ok) return res.status(a.status).json({ error:{code:a.status===404?'not_found':'forbidden', message:a.message} });
  const actor=req.auth?.userId||req.headers['x-user-id']||null;
  res.status(201).json({ data: await model.createSchedule(req.familyId, body, actor), meta:{ note:'Schedule/reminder is user-entered and opt-in; does not infer active medication from old prescriptions. Distinguish prescribed orders from user-confirmed active medication.' } });
} catch(e){next(e);} });

router.patch('/:id', requireFamilyScope, audit('med_schedule.update','medication_schedule'), async (req,res,next)=>{ try {
  const ex=await model.getSchedule(req.familyId, req.params.id); if(!ex) return res.status(404).json({error:{code:'not_found',message:'Schedule not found'}});
  const a = await ensurePatientAccess(req, ex.patient_id,'write'); if(!a.ok) return res.status(a.status).json({ error:{code:a.status===404?'not_found':'forbidden', message:a.message} });
  const actor=req.auth?.userId||req.headers['x-user-id']||null;
  res.json({ data: await model.updateSchedule(req.familyId, req.params.id, req.body||{}, actor) });
} catch(e){next(e);} });

router.get('/:id/adherence', requireFamilyScope, audit('med_adherence.list','medication_adherence'), async (req,res,next)=>{ try {
  const ex=await model.getSchedule(req.familyId, req.params.id); if(!ex) return res.status(404).json({error:{code:'not_found',message:'Schedule not found'}});
  const a = await ensurePatientAccess(req, ex.patient_id,'read'); if(!a.ok) return res.status(a.status).json({ error:{code:a.status===404?'not_found':'forbidden', message:a.message} });
  res.json({ data: await model.listAdherence(req.familyId, req.params.id) });
} catch(e){next(e);} });

router.post('/:id/adherence', requireFamilyScope, audit('med_adherence.create','medication_adherence'), async (req,res,next)=>{ try {
  const ex=await model.getSchedule(req.familyId, req.params.id); if(!ex) return res.status(404).json({error:{code:'not_found',message:'Schedule not found'}});
  const a = await ensurePatientAccess(req, ex.patient_id,'write'); if(!a.ok) return res.status(a.status).json({ error:{code:a.status===404?'not_found':'forbidden', message:a.message} });
  const actor=req.auth?.userId||req.headers['x-user-id']||null;
  res.status(201).json({ data: await model.addAdherence(req.familyId, ex.patient_id, req.params.id, req.body||{}, actor) });
} catch(e){next(e);} });

module.exports = router;
