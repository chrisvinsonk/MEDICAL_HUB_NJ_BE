const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { requirePatientAccess } = require('../middleware/rbac');
const model = require('../models/medicationScheduleModel');

router.use(authContext({ required: false }));

router.get('/patient/:patientId', requireFamilyScope, audit('med_schedule.list','medication_schedule'), async (req,res,next)=>{ try {
  const a = await requirePatientAccess(req, req.params.patientId,'clinical:read'); if(!a.ok) return res.status(a.status).json({ error:{code:a.code, message:a.message} });
  res.json({ data: await model.listSchedules(req.familyId, req.params.patientId) });
} catch(e){next(e);} });

router.post('/', requireFamilyScope, audit('med_schedule.create','medication_schedule'), async (req,res,next)=>{ try {
  const body=req.body||{}; if(!body.patient_id||!body.medication_name) return res.status(400).json({error:{code:'validation_error',message:'patient_id and medication_name are required'}});
  const a = await requirePatientAccess(req, body.patient_id,'clinical:write'); if(!a.ok) return res.status(a.status).json({ error:{code:a.code, message:a.message} });
  const actor=req.auth?.userId||req.headers['x-user-id']||null;
  res.status(201).json({ data: await model.createSchedule(req.familyId, body, actor), meta:{ note:'Schedule/reminder is user-entered and opt-in; does not infer active medication from old prescriptions. Distinguish prescribed orders from user-confirmed active medication.' } });
} catch(e){next(e);} });

router.patch('/:id', requireFamilyScope, audit('med_schedule.update','medication_schedule'), async (req,res,next)=>{ try {
  const ex=await model.getSchedule(req.familyId, req.params.id); if(!ex) return res.status(404).json({error:{code:'not_found',message:'Schedule not found'}});
  const a = await requirePatientAccess(req, ex.patient_id,'clinical:write'); if(!a.ok) return res.status(a.status).json({ error:{code:a.code, message:a.message} });
  const actor=req.auth?.userId||req.headers['x-user-id']||null;
  res.json({ data: await model.updateSchedule(req.familyId, req.params.id, req.body||{}, actor) });
} catch(e){next(e);} });

router.get('/:id/adherence', requireFamilyScope, audit('med_adherence.list','medication_adherence'), async (req,res,next)=>{ try {
  const ex=await model.getSchedule(req.familyId, req.params.id); if(!ex) return res.status(404).json({error:{code:'not_found',message:'Schedule not found'}});
  const a = await requirePatientAccess(req, ex.patient_id,'clinical:read'); if(!a.ok) return res.status(a.status).json({ error:{code:a.code, message:a.message} });
  res.json({ data: await model.listAdherence(req.familyId, req.params.id) });
} catch(e){next(e);} });

router.post('/:id/adherence', requireFamilyScope, audit('med_adherence.create','medication_adherence'), async (req,res,next)=>{ try {
  const ex=await model.getSchedule(req.familyId, req.params.id); if(!ex) return res.status(404).json({error:{code:'not_found',message:'Schedule not found'}});
  const a = await requirePatientAccess(req, ex.patient_id,'clinical:write'); if(!a.ok) return res.status(a.status).json({ error:{code:a.code, message:a.message} });
  const actor=req.auth?.userId||req.headers['x-user-id']||null;
  res.status(201).json({ data: await model.addAdherence(req.familyId, ex.patient_id, req.params.id, req.body||{}, actor) });
} catch(e){next(e);} });

module.exports = router;
