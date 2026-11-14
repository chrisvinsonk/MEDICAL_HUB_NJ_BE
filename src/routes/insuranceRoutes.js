const router = require('express').Router();
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { getMembership, getPatientAccessGrant } = require('../middleware/authorization');
const patientModel = require('../models/patientModel');
const model = require('../models/insuranceModel');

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

router.get('/policies/patient/:patientId', requireFamilyScope, audit('insurance.policy.list','insurance_policy'), async (req,res,next)=>{ try {
  const a=await ensurePatientAccess(req, req.params.patientId,'read'); if(!a.ok) return res.status(a.status).json({error:{code:a.status===404?'not_found':'forbidden',message:a.message}});
  res.json({ data: await model.listPolicies(req.familyId, req.params.patientId), meta:{ sensitive_fields:['policy_number','member_id','group_number'], ui_note:'Mask sensitive identifiers in UI displays.' } });
} catch(e){next(e);} });
router.post('/policies', requireFamilyScope, audit('insurance.policy.create','insurance_policy'), async (req,res,next)=>{ try {
  const body=req.body||{}; if(!body.patient_id||!body.insurer_name) return res.status(400).json({error:{code:'validation_error',message:'patient_id and insurer_name are required'}});
  const a=await ensurePatientAccess(req, body.patient_id,'write'); if(!a.ok) return res.status(a.status).json({error:{code:a.status===404?'not_found':'forbidden',message:a.message}});
  res.status(201).json({ data: await model.createPolicy(req.familyId, body, req.auth?.userId||req.headers['x-user-id']||null) });
} catch(e){next(e);} });
router.patch('/policies/:id', requireFamilyScope, audit('insurance.policy.update','insurance_policy'), async (req,res,next)=>{ try {
  const ex=await model.getPolicy(req.familyId, req.params.id); if(!ex) return res.status(404).json({error:{code:'not_found',message:'Policy not found'}});
  const a=await ensurePatientAccess(req, ex.patient_id,'write'); if(!a.ok) return res.status(a.status).json({error:{code:a.status===404?'not_found':'forbidden',message:a.message}});
  res.json({ data: await model.updatePolicy(req.familyId, req.params.id, req.body||{}, req.auth?.userId||req.headers['x-user-id']||null) });
} catch(e){next(e);} });

router.get('/claims/patient/:patientId', requireFamilyScope, audit('insurance.claim.list','insurance_claim'), async (req,res,next)=>{ try {
  const a=await ensurePatientAccess(req, req.params.patientId,'read'); if(!a.ok) return res.status(a.status).json({error:{code:a.status===404?'not_found':'forbidden',message:a.message}});
  res.json({ data: await model.listClaims(req.familyId, req.params.patientId, { case_id: req.query.case_id||null }), meta:{ note:'Claims/preauthorisations/bills/correspondence records are access-controlled and may link to case/encounter and documents.' } });
} catch(e){next(e);} });
router.post('/claims', requireFamilyScope, audit('insurance.claim.create','insurance_claim'), async (req,res,next)=>{ try {
  const body=req.body||{}; if(!body.patient_id) return res.status(400).json({error:{code:'validation_error',message:'patient_id is required'}});
  const a=await ensurePatientAccess(req, body.patient_id,'write'); if(!a.ok) return res.status(a.status).json({error:{code:a.status===404?'not_found':'forbidden',message:a.message}});
  res.status(201).json({ data: await model.createClaim(req.familyId, body, req.auth?.userId||req.headers['x-user-id']||null) });
} catch(e){next(e);} });
router.patch('/claims/:id', requireFamilyScope, audit('insurance.claim.update','insurance_claim'), async (req,res,next)=>{ try {
  const ex=await model.getClaim(req.familyId, req.params.id); if(!ex) return res.status(404).json({error:{code:'not_found',message:'Claim not found'}});
  const a=await ensurePatientAccess(req, ex.patient_id,'write'); if(!a.ok) return res.status(a.status).json({error:{code:a.status===404?'not_found':'forbidden',message:a.message}});
  res.json({ data: await model.updateClaim(req.familyId, req.params.id, req.body||{}, req.auth?.userId||req.headers['x-user-id']||null) });
} catch(e){next(e);} });
router.post('/claims/:id/documents', requireFamilyScope, audit('insurance.claim.link_doc','insurance_claim'), async (req,res,next)=>{ try {
  const ex=await model.getClaim(req.familyId, req.params.id); if(!ex) return res.status(404).json({error:{code:'not_found',message:'Claim not found'}});
  const a=await ensurePatientAccess(req, ex.patient_id,'write'); if(!a.ok) return res.status(a.status).json({error:{code:a.status===404?'not_found':'forbidden',message:a.message}});
  const docId=req.body?.document_id; if(!docId) return res.status(400).json({error:{code:'validation_error',message:'document_id is required'}});
  const link=await model.linkDocument(req.familyId, req.params.id, docId, req.body?.link_role||'supporting');
  res.status(201).json({ data: link });
} catch(e){next(e);} });

module.exports = router;
