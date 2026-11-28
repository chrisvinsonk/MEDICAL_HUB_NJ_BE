process.env.NODE_ENV = 'test';
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
process.env.AUTH_DISABLED = 'true';
process.env.ENFORCE_AUTHZ = 'false';
process.env.AI_SERVICE_TOKEN = 'test-ai-service-token';
process.env.DB_PORT = process.env.DB_PORT || '55432';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { randomUUID } = require('crypto');
const app = require('../../src/app');
const db = require('../../src/config/database');

let server;
let baseUrl;
let familyId;
let userId;
let patientId;
const token = process.env.AI_SERVICE_TOKEN;

async function req(method, path, { body, headers = {} } = {}) {
  const h = { 'content-type': 'application/json', ...headers };
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: h,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, text };
}

test.before(async () => {
  familyId = randomUUID();
  userId = randomUUID();
  patientId = randomUUID();
  await db.query(`INSERT INTO families (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [familyId, 'AI approval integration family']);
  await db.query(`INSERT INTO users (id, username, status) VALUES ($1, $2, 'active') ON CONFLICT (id) DO NOTHING`, [userId, `ai-approval-${userId}`]);
  await db.query(`INSERT INTO patients (id, family_id, legal_name) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`, [patientId, familyId, 'Synthetic Approval Patient']);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await db.pool.end();
});

function approvalBody(proposalId = randomUUID()) {
  return {
    proposal_id: proposalId,
    patient_id: patientId,
    target_type: 'diagnosis',
    display_text: 'Synthetic approved finding',
    clinical_status: 'active',
    notes: 'Human-approved AI proposal',
    provenance: {
      document_version_id: randomUUID(),
      page: 2,
      span_start: 12,
      span_end: 40,
      pipeline_version: 'ocr-synthetic-2026-11-28.1',
      confidence: 0.92,
    },
  };
}

function serviceHeaders() {
  return {
    authorization: `Bearer ${token}`,
    'x-family-id': familyId,
    'x-user-id': userId,
    'x-request-id': randomUUID(),
    'idempotency-key': randomUUID(),
  };
}

test('internal AI approvals reject missing or invalid service tokens', async () => {
  const body = approvalBody();
  const missing = await req('POST', '/internal/v1/ai-approvals', { body, headers: { 'x-family-id': familyId, 'x-user-id': userId } });
  assert.equal(missing.status, 401);
  const invalid = await req('POST', '/internal/v1/ai-approvals', { body, headers: { ...serviceHeaders(), authorization: 'Bearer wrong' } });
  assert.equal(invalid.status, 401);
});

test('only the Clinical API writes approved data with provenance and verification history', async () => {
  const body = approvalBody();
  const created = await req('POST', '/internal/v1/ai-approvals', { body, headers: serviceHeaders() });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.json.meta.idempotent, false);
  const record = created.json.data;
  assert.equal(record.ai_proposal_id, body.proposal_id);
  assert.equal(record.source_document_version_id, body.provenance.document_version_id);
  assert.equal(record.source_page, 2);
  assert.equal(record.verification_status, 'verified');
  assert.equal(record.verified_by, userId);

  const again = await req('POST', '/internal/v1/ai-approvals', { body, headers: serviceHeaders() });
  assert.equal(again.status, 200, again.text);
  assert.equal(again.json.meta.idempotent, true);
  assert.equal(again.json.data.id, record.id);

  const history = await db.query(
    `SELECT action FROM clinical_record_history
     WHERE family_id=$1 AND patient_id=$2 AND resource_type='diagnosis' AND resource_id=$3
     ORDER BY created_at ASC`,
    [familyId, patientId, record.id]
  );
  const actions = history.rows.map((row) => row.action);
  assert.ok(actions.includes('created'));
  assert.ok(actions.includes('verified'));
});

test('approval is denied when patient is outside the requested family', async () => {
  const body = approvalBody();
  body.patient_id = randomUUID();
  const denied = await req('POST', '/internal/v1/ai-approvals', { body, headers: serviceHeaders() });
  assert.equal(denied.status, 404, denied.text);
});
