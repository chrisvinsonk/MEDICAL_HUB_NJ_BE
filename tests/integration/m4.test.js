process.env.NODE_ENV = 'test';
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
process.env.DB_PORT = process.env.DB_PORT || '55432';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { randomUUID } = require('crypto');
const app = require('../../src/app');
const db = require('../../src/config/database');

let server; let baseUrl;
const users = { owner: randomUUID(), admin: randomUUID(), member: randomUUID(), outsider: randomUUID() };

async function req(method, path, { body, headers = {}, familyScope, userId } = {}) {
  const h = { 'content-type': 'application/json', ...headers };
  if (familyScope) h['x-family-id'] = familyScope;
  if (userId) h['x-user-id'] = userId;
  const res = await fetch(`${baseUrl}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, text };
}
async function q(sql, params=[]) { return db.query(sql, params); }

async function setupFamilyAndPatient() {
  const family = (await req('POST', '/v1/families', { body: { name: 'M4 Fam ' + Date.now() }, userId: users.owner })).json.data.id;
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'admin','active') ON CONFLICT DO NOTHING`, [family, users.admin]);
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'member','active') ON CONFLICT DO NOTHING`, [family, users.member]);
  const patientRes = await req('POST', '/v1/patients', { familyScope: family, userId: users.admin, body: { legal_name: 'M4 Patient ' + Date.now() } });
  assert.equal(patientRes.status, 201, patientRes.text);
  const patientId = patientRes.json.data.id;
  // grants
  await req('POST', `/v1/families/${family}/patients/${patientId}/access-grants`, { userId: users.admin, body: { user_id: users.member, access_level: 'read', can_edit_clinical: false } });
  await req('POST', `/v1/families/${family}/patients/${patientId}/access-grants`, { userId: users.admin, body: { user_id: users.outsider, access_level: 'read', can_edit_clinical: false } });
  // revoke outsider grant if created by route? easier: create then revoke
  const grants = await req('GET', `/v1/families/${family}/patients/${patientId}/access-grants?familyId=${family}`, { userId: users.admin });
  const og = (grants.json?.data || []).find(g => g.user_id === users.outsider);
  if (og) await req('POST', `/v1/families/${family}/patients/${patientId}/access-grants/${og.id}/revoke`, { userId: users.admin, body: {} });
  return { family, patientId };
}

test.before(async () => {
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (const [k, preferredId] of Object.entries(users)) {
    const email = `${k}-m4@example.test`;
    const existing = await q(`SELECT id FROM users WHERE lower(email)=lower($1) AND deleted_at IS NULL LIMIT 1`, [email]);
    if (existing.rows[0]) users[k] = existing.rows[0].id;
    else { await q(`INSERT INTO users (id, email, username, status) VALUES ($1,$2,$3,'active')`, [preferredId, email, `${k}_m4`]); users[k] = preferredId; }
  }
});
test.after(async () => { if (server) await new Promise(r=>server.close(r)); await db.pool.end(); });

test('FHR-036/037: encounter CRUD, lifecycle/cancel, patient/case scoping', async () => {
  const { family, patientId } = await setupFamilyAndPatient();
  // case for linking
  const caseRes = await req('POST', '/v1/cases', { familyScope: family, userId: users.admin, body: { patient_id: patientId, title: 'M4 case', status: 'active' } });
  assert.equal(caseRes.status, 201, caseRes.text);
  const caseId = caseRes.json.data.id;

  const created = await req('POST', '/v1/encounters', { familyScope: family, userId: users.admin, body: { patient_id: patientId, case_id: caseId, encounter_type: 'consultation', status: 'planned', encounter_date: '2026-11-10', reason: 'checkup', timezone: 'Asia/Kolkata' } });
  assert.equal(created.status, 201, created.text);
  const encId = created.json.data.id;
  assert.equal(created.json.data.patient_id, patientId);
  assert.equal(created.json.data.case_id, caseId);

  const list = await req('GET', `/v1/encounters/patient/${patientId}?familyId=${family}`, { userId: users.admin });
  assert.equal(list.status, 200, list.text);
  assert.ok(list.json.data.some(e => e.id === encId));

  const got = await req('GET', `/v1/encounters/${encId}?familyId=${family}`, { userId: users.admin });
  assert.equal(got.status, 200, got.text);
  assert.equal(got.json.data.encounter_type, 'consultation');

  const updated = await req('PATCH', `/v1/encounters/${encId}`, { familyScope: family, userId: users.admin, body: { status: 'completed', notes: 'done' } });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.json.data.status, 'completed');

  const cancelled = await req('POST', `/v1/encounters/${encId}/cancel`, { familyScope: family, userId: users.admin, body: {} });
  assert.equal(cancelled.status, 200, cancelled.text);
  assert.equal(cancelled.json.data.status, 'cancelled');

  // read access ok for member with grant, write denied
  const memberList = await req('GET', `/v1/encounters/patient/${patientId}?familyId=${family}`, { userId: users.member });
  assert.equal(memberList.status, 200, memberList.text);
  const memberWrite = await req('POST', '/v1/encounters', { familyScope: family, userId: users.member, body: { patient_id: patientId, encounter_type: 'follow_up' } });
  assert.equal(memberWrite.status, 403, memberWrite.text);
});

test('FHR-038..042,044: clinical records CRUD, provenance/verification history, scoping', async () => {
  const { family, patientId } = await setupFamilyAndPatient();
  const caseRes = await req('POST', '/v1/cases', { familyScope: family, userId: users.admin, body: { patient_id: patientId, title: 'M4 clinical case', status: 'active' } });
  const caseId = caseRes.json.data.id;
  const encRes = await req('POST', '/v1/encounters', { familyScope: family, userId: users.admin, body: { patient_id: patientId, case_id: caseId, encounter_type: 'consultation', encounter_date: '2026-11-11' } });
  const encounterId = encRes.json.data.id;

  // diagnosis (038)
  const diag = await req('POST', '/v1/clinical-records/diagnoses', { familyScope: family, userId: users.admin, body: { patient_id: patientId, case_id: caseId, encounter_id: encounterId, display_text: 'Hypertension', clinical_status: 'active', certainty: 'suspected', source_type: 'patient_reported', verification_status: 'unverified', is_patient_reported: true } });
  assert.equal(diag.status, 201, diag.text);
  assert.equal(diag.json.data.verification_status, 'unverified');
  const diagId = diag.json.data.id;
  const diagVerify = await req('POST', `/v1/clinical-records/diagnoses/${diagId}/verify`, { familyScope: family, userId: users.admin, body: { verification_status: 'verified' } });
  assert.equal(diagVerify.status, 200, diagVerify.text);
  assert.equal(diagVerify.json.data.verification_status, 'verified');
  const diagCorrect = await req('POST', `/v1/clinical-records/diagnoses/${diagId}/verify`, { familyScope: family, userId: users.admin, body: { verification_status: 'corrected', correction_reason: 'updated term' } });
  assert.equal(diagCorrect.status, 200, diagCorrect.text);
  assert.equal(diagCorrect.json.data.verification_status, 'corrected');

  // medication order (039)
  const med = await req('POST', '/v1/clinical-records/medication-orders', { familyScope: family, userId: users.admin, body: { patient_id: patientId, case_id: caseId, encounter_id: encounterId, medication_name: 'Amlodipine', strength_value: 5, strength_unit: 'mg', dose_value: 1, dose_unit: 'tablet', route: 'oral', frequency: 'once daily', duration: '30 days', status: 'active', source_type: 'clinician_document' } });
  assert.equal(med.status, 201, med.text);
  const medStmt = await req('POST', '/v1/clinical-records/medication-statements', { familyScope: family, userId: users.admin, body: { patient_id: patientId, medication_name: 'Amlodipine', status: 'active', dose_text: '1 tablet daily', reported_by: 'patient', source_type: 'patient_reported' } });
  assert.equal(medStmt.status, 201, medStmt.text);

  // investigation + observation (040)
  const inv = await req('POST', '/v1/clinical-records/investigations', { familyScope: family, userId: users.admin, body: { patient_id: patientId, case_id: caseId, encounter_id: encounterId, test_name: 'CBC', investigation_type: 'lab', specimen: 'blood', source_type: 'clinician_document', original_text_result: 'See attached' } });
  assert.equal(inv.status, 201, inv.text);
  const obs = await req('POST', '/v1/clinical-records/observations', { familyScope: family, userId: users.admin, body: { patient_id: patientId, investigation_id: inv.json.data.id, test_name: 'Hemoglobin', value_type: 'numeric', value_numeric: 13.5, unit: 'g/dL', reference_range_text: '12-16', observed_date: '2026-11-11', source_type: 'clinician_document', original_text_result: 'Hb 13.5 g/dL' } });
  assert.equal(obs.status, 201, obs.text);

  // procedure + immunisation (041)
  const proc = await req('POST', '/v1/clinical-records/procedures', { familyScope: family, userId: users.admin, body: { patient_id: patientId, case_id: caseId, procedure_name: 'ECG', procedure_date: '2026-11-11', outcome: 'normal', source_type: 'clinician_document' } });
  assert.equal(proc.status, 201, proc.text);
  const imm = await req('POST', '/v1/clinical-records/immunisations', { familyScope: family, userId: users.admin, body: { patient_id: patientId, vaccine_name: 'Influenza', dose_number: '2026', dose_date: '2026-10-01', lot_number: 'L123', source_type: 'clinician_document' } });
  assert.equal(imm.status, 201, imm.text);

  // lists
  const diagList = await req('GET', `/v1/clinical-records/diagnoses/patient/${patientId}?familyId=${family}`, { userId: users.admin });
  assert.equal(diagList.status, 200, diagList.text);
  assert.ok(diagList.json.data.length >= 1);
  const obsList = await req('GET', `/v1/clinical-records/observations/patient/${patientId}?familyId=${family}`, { userId: users.admin });
  assert.equal(obsList.status, 200);
  assert.ok(obsList.json.data.some(o => o.unit === 'g/dL'));

  // history/provenance preserved
  const hist = await req('GET', `/v1/clinical-records/patient/${patientId}/history?familyId=${family}&resource_type=diagnosis&resource_id=${diagId}`, { userId: users.admin });
  assert.equal(hist.status, 200, hist.text);
  assert.ok((hist.json.data || []).length >= 2, 'expected created+verification history');

  // read grant ok, no grant denied
  const memberRead = await req('GET', `/v1/clinical-records/diagnoses/patient/${patientId}?familyId=${family}`, { userId: users.member });
  assert.equal(memberRead.status, 200, memberRead.text);
  const outsiderDenied = await req('GET', `/v1/clinical-records/diagnoses/patient/${patientId}?familyId=${family}`, { userId: users.outsider });
  assert.equal(outsiderDenied.status, 403, outsiderDenied.text);
});
