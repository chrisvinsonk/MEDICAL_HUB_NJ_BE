const db = require('../config/database');

function asUuidOrNull(v) {
  if (!v) return null;
  const s = String(v);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

async function recordAudit(event) {
  const payload = {
    at: new Date().toISOString(),
    actor_user_id: asUuidOrNull(event.actorUserId),
    family_id: asUuidOrNull(event.familyId) || event.familyId || null,
    patient_id: asUuidOrNull(event.patientId) || event.patientId || null,
    action: event.action,
    resource_type: event.resourceType || null,
    resource_id: event.resourceId ? String(event.resourceId) : null,
    outcome: event.outcome || 'success',
    request_id: event.requestId || null,
    ip: event.ip || null,
    details: event.details || null,
  };
  try { console.log('[audit]', JSON.stringify(payload)); } catch {}
  try {
    await db.query(
      `INSERT INTO audit_events (actor_user_id, family_id, patient_id, action, resource_type, resource_id, outcome, request_id, ip, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [payload.actor_user_id, payload.family_id, payload.patient_id, payload.action, payload.resource_type, payload.resource_id, payload.outcome, payload.request_id, payload.ip, payload.details ? JSON.stringify(payload.details) : null]
    );
  } catch (err) {
    // audit_events table may not exist yet or be unavailable; do not fail request in scaffold/no-auth mode
  }
}

function audit(action, resourceType) {
  return async (req, res, next) => {
    res.on('finish', () => {
      recordAudit({
        actorUserId: req.auth?.userId || req.headers['x-user-id'] || null,
        familyId: req.familyId || req.auth?.familyId || req.headers['x-family-id'] || null,
        patientId: req.params?.patientId || req.params?.id || req.body?.patient_id || null,
        action,
        resourceType,
        resourceId: req.params?.id || req.params?.patientId || null,
        outcome: res.statusCode >= 400 ? 'failure' : 'success',
        requestId: req.headers['x-request-id'] || req.id || null,
        ip: req.ip,
        details: { method: req.method, path: req.originalUrl, status: res.statusCode, auth_mode: req.auth?.mode || (process.env.AUTH_DISABLED === 'true' ? 'disabled' : undefined) },
      }).catch(() => {});
    });
    next();
  };
}

module.exports = { audit, recordAudit };
