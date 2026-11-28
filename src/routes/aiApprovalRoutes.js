const router = require('express').Router();
const crypto = require('crypto');
const { authContext, requireFamilyScope } = require('../middleware/authContext');
const { audit } = require('../middleware/audit');
const { requirePatientAccess } = require('../middleware/rbac');
const clinical = require('../models/clinicalRecordModel');
const db = require('../config/database');

// Internal service principal. The approver identity is carried separately in
// x-user-id and is recorded as verified_by; the service token never impersonates a human.
function requireAiServiceToken(req, res, next) {
  if (!process.env.AI_SERVICE_TOKEN) {
    return res.status(503).json({ error: { code: 'service_token_not_configured', message: 'AI approvals are disabled' } });
  }
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: { code: 'unauthorized', message: 'Service token required' } });
  }
  const presented = Buffer.from(header.slice(7));
  const expected = Buffer.from(process.env.AI_SERVICE_TOKEN);
  if (presented.length !== expected.length || !crypto.timingSafeEqual(presented, expected)) {
    return res.status(401).json({ error: { code: 'unauthorized', message: 'Invalid service token' } });
  }
  // Hand off to the human approver context below; do not let authContext parse the
  // service token as a user JWT.
  delete req.headers.authorization;
  req.aiService = { mode: 'service-token' };
  next();
}

const TARGETS = {
  diagnosis: { kind: 'diagnosis', table: 'clinical_diagnoses', required: 'display_text' },
  medication_order: { kind: 'medication_order', table: 'medication_orders', required: 'medication_name' },
  investigation: { kind: 'investigation', table: 'investigations', required: 'test_name' },
  observation: { kind: 'observation', table: 'observations', required: 'test_name' },
};

const ALLOWED = {
  diagnosis: ['display_text', 'onset_date', 'clinical_status', 'certainty', 'terminology_system', 'code'],
  medication_order: ['medication_name', 'raw_instruction_text', 'strength_value', 'strength_unit', 'dose_value', 'dose_unit', 'route', 'frequency', 'duration', 'status'],
  investigation: ['test_name', 'investigation_type', 'panel_name', 'original_text_result', 'status'],
  observation: ['test_name', 'value_type', 'value_numeric', 'value_text', 'unit', 'reference_range_text', 'abnormal_flag', 'observed_date', 'original_text_result'],
};

function isUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function mapBody(body) {
  const target = TARGETS[body.target_type];
  if (!target) return { error: { status: 400, code: 'validation_error', message: 'Unsupported target_type' } };
  if (!isUuid(body.patient_id)) return { error: { status: 400, code: 'validation_error', message: 'patient_id must be a UUID' } };
  if (!isUuid(body.proposal_id)) return { error: { status: 400, code: 'validation_error', message: 'proposal_id must be a UUID' } };
  if (!body[target.required]) return { error: { status: 400, code: 'validation_error', message: `${target.required} is required` } };
  const prov = body.provenance || {};
  if (!isUuid(prov.document_version_id)) return { error: { status: 400, code: 'validation_error', message: 'provenance.document_version_id must be a UUID' } };

  const patch = {};
  for (const key of ALLOWED[body.target_type]) {
    if (body[key] !== undefined && body[key] !== null) patch[key] = body[key];
  }
  patch.source_type = 'ai_proposed_approved';
  patch.verification_status = 'unverified';
  patch.ai_proposal_id = body.proposal_id;
  patch.source_document_version_id = prov.document_version_id;
  patch.source_page = prov.page ?? null;
  patch.source_span_start = prov.span_start ?? null;
  patch.source_span_end = prov.span_end ?? null;
  patch.source_pipeline_version = prov.pipeline_version || null;
  patch.source_confidence = prov.confidence ?? null;
  patch.notes = body.notes || `Approved AI proposal ${body.proposal_id}`;
  if (body.document_id && isUuid(body.document_id)) patch.source_document_id = body.document_id;
  if (body.case_id && isUuid(body.case_id)) patch.case_id = body.case_id;
  return { target, patch };
}

router.use(requireAiServiceToken);
router.use(authContext({ required: false }));

router.post('/', requireFamilyScope, audit('ai.approval.accept', 'clinical_record'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const mapped = mapBody(body);
    if (mapped.error) return res.status(mapped.error.status).json({ error: { code: mapped.error.code, message: mapped.error.message } });
    const { target, patch } = mapped;

    const existing = await db.query(
      `SELECT id FROM ${target.table} WHERE family_id=$1 AND ai_proposal_id=$2 AND deleted_at IS NULL LIMIT 1`,
      [req.familyId, body.proposal_id]
    );
    if (existing.rows[0]) {
      const row = await clinical.getById(target.kind, req.familyId, existing.rows[0].id);
      return res.status(200).json({ data: row, meta: { idempotent: true } });
    }

    const access = await requirePatientAccess(req, body.patient_id, 'clinical:write');
    if (!access.ok) return res.status(access.status).json({ error: { code: access.code, message: access.message } });
    const actorId = req.auth?.userId || req.headers['x-user-id'] || null;
    const created = await clinical.insert(target.kind, req.familyId, body.patient_id, patch, actorId);
    const verified = await clinical.setVerification(
      target.kind, req.familyId, created.id,
      { verification_status: 'verified', notes: patch.notes }, actorId
    );
    return res.status(201).json({ data: verified, meta: { idempotent: false } });
  } catch (e) { next(e); }
});

module.exports = router;
