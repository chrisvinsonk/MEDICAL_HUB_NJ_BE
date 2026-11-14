const db = require('../config/database');

/**
 * Scaffold audit middleware/helper.
 * Attempts to persist to audit_events if table exists; always logs structured event.
 */
async function recordAudit(event) {
  const payload = {
    at: new Date().toISOString(),
    actor_user_id: event.actorUserId || null,
    family_id: event.familyId || null,
    patient_id: event.patientId || null,
    action: event.action,
    resource_type: event.resourceType || null,
    resource_id: event.resourceId || null,
    outcome: event.outcome || 'success',
    request_id: event.requestId || null,
    ip: event.ip || null,
    details: event.details || null,
  };
  console.log('[audit]', JSON.stringify(payload));
  try {
    await db.query(
      `INSERT INTO audit_events (actor_user_id, family_id, patient_id, action, resource_type, resource_id, outcome, request_id, ip, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [payload.actor_user_id, payload.family_id, payload.patient_id, payload.action, payload.resource_type, payload.resource_id, payload.outcome, payload.request_id, payload.ip, payload.details ? JSON.stringify(payload.details) : null]
    );
  } catch (err) {
    // audit_events table may not exist yet; do not fail request in scaffold mode
  }
}

function audit(action, resourceType) {
  return async (req, res, next) => {
    res.on('finish', () => {
      recordAudit({
        actorUserId: req.auth?.userId || req.headers['x-user-id'] || null,
        familyId: req.familyId || req.auth?.familyId || null,
        patientId: req.params?.patientId || req.params?.id || null,
        action,
        resourceType,
        resourceId: req.params?.id || null,
        outcome: res.statusCode >= 400 ? 'failure' : 'success',
        requestId: req.headers['x-request-id'] || null,
        ip: req.ip,
        details: { method: req.method, path: req.originalUrl, status: res.statusCode },
      }).catch(() => {});
    });
    next();
  };
}

module.exports = { audit, recordAudit };
