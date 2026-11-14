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
  const family = (await req('POST', '/v1/families', { body: { name: 'M6 Fam ' + Date.now() }, userId: users.owner })).json.data.id;
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'admin','active') ON CONFLICT DO NOTHING`, [family, users.admin]);
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'member','active') ON CONFLICT DO NOTHING`, [family, users.member]);
  const patientRes = await req('POST', '/v1/patients', { familyScope: family, userId: users.admin, body: { legal_name: 'M6 Patient Timeline', preferred_name: 'M6T' } });
  assert.equal(patientRes.status, 201, patientRes.text);
  const patientId = patientRes.json.data.id;
  // member read grant
  await req('POST', `/v1/families/${family}/patients/${patientId}/access-grants`, { userId: users.admin, body: { user_id: users.member, access_level: 'read', can_edit_clinical: false } });
  return { family, patientId };
}

test.before(async () => {
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (const [k, preferredId] of Object.entries(users)) {
    const email = `${k}-m6@example.test`;
    const existing = await q(`SELECT id FROM users WHERE lower(email)=lower($1) AND deleted_at IS NULL LIMIT 1`, [email]);
    if (existing.rows[0]) users[k] = existing.rows[0].id;
    else { await q(`INSERT INTO users (id, email, username, status) VALUES ($1,$2,$3,'active')`, [preferredId, email, `${k}_m6`]); users[k] = preferredId; }
  }
});
test.after(async () => { if (server) await new Promise(r=>server.close(r)); await db.pool.end(); });

test('FHR-055: unified patient timeline sorted by event date with missing-date labels and pagination', async () => {
  const { family, patientId } = await setupFamilyAndPatient();
  const caseRes = await req('POST', '/v1/cases', { familyScope: family, userId: users.admin, body: { patient_id: patientId, title: 'M6 Timeline Case', status: 'active' } });
  assert.equal(caseRes.status, 201, caseRes.text);
  const caseId = caseRes.json.data.id;

  const enc = await req('POST', '/v1/encounters', { familyScope: family, userId: users.admin, body: { patient_id: patientId, case_id: caseId, encounter_type: 'consultation', encounter_date: '2026-10-01', reason: 'Initial consult' } });
  assert.equal(enc.status, 201, enc.text);
  const diag = await req('POST', '/v1/clinical-records/diagnoses', { familyScope: family, userId: users.admin, body: { patient_id: patientId, case_id: caseId, display_text: 'Timeline diagnosis', onset_date: '2026-11-05', clinical_status: 'active' } });
  assert.equal(diag.status, 201, diag.text);
  const med = await req('POST', '/v1/clinical-records/medication-orders', { familyScope: family, userId: users.admin, body: { patient_id: patientId, medication_name: 'TimelineMed', start_date: '2026-11-10' } });
  assert.equal(med.status, 201, med.text);
  const proc = await req('POST', '/v1/clinical-records/procedures', { familyScope: family, userId: users.admin, body: { patient_id: patientId, procedure_name: 'Timeline procedure' } }); // missing procedure_date
  assert.equal(proc.status, 201, proc.text);

  const tl = await req('GET', `/v1/patients/${patientId}/timeline?familyId=${family}&limit=50`, { userId: users.admin });
  assert.equal(tl.status, 200, tl.text);
  assert.ok(Array.isArray(tl.json.data) && tl.json.data.length >= 4, 'expected timeline events');
  assert.ok(tl.json.meta && typeof tl.json.meta.total === 'number', 'pagination meta expected');

  // dates present should come before missing-date events (date_missing last)
  const idxMissing = tl.json.data.findIndex(e => e.event_type === 'procedure' && e.source_id === proc.json.data.id);
  assert.ok(idxMissing >= 0, 'procedure event present');
  assert.equal(tl.json.data[idxMissing].date_missing, true);
  assert.ok(String(tl.json.data[idxMissing].date_label || '').includes('Date not recorded'));

  // event-date ordering among dated events desc (normalize to YYYY-MM-DD)
  const norm = (v) => { const d = new Date(v); return isNaN(d) ? String(v).slice(0,10) : d.toISOString().slice(0,10); };
  const dated = tl.json.data.filter(e => !e.date_missing && e.event_date);
  for (let i=1;i<dated.length;i++) {
    const prev = norm(dated[i-1].event_date);
    const cur = norm(dated[i].event_date);
    assert.ok(prev >= cur, `expected desc by event date: ${prev} >= ${cur} (${JSON.stringify({prev:dated[i-1],cur:dated[i]})})`);
  }

  // stable pagination window
  const p1 = await req('GET', `/v1/patients/${patientId}/timeline?familyId=${family}&limit=2&offset=0`, { userId: users.admin });
  const p2 = await req('GET', `/v1/patients/${patientId}/timeline?familyId=${family}&limit=2&offset=2`, { userId: users.admin });
  assert.equal(p1.status, 200); assert.equal(p2.status, 200);
  const ids1 = (p1.json.data||[]).map(e=>`${e.event_type}:${e.source_id}`);
  const ids2 = (p2.json.data||[]).map(e=>`${e.event_type}:${e.source_id}`);
  assert.equal(new Set([...ids1,...ids2]).size, ids1.length + ids2.length, 'pages should not overlap');

  // read grant allowed, outsider denied
  const member = await req('GET', `/v1/patients/${patientId}/timeline?familyId=${family}`, { userId: users.member });
  assert.equal(member.status, 200, member.text);
  const outsider = await req('GET', `/v1/patients/${patientId}/timeline?familyId=${family}`, { userId: users.outsider });
  assert.equal(outsider.status, 403, outsider.text);
});

test('FHR-056: search baseline finds scoped clinical entities and respects patient grants', async () => {
  const { family, patientId } = await setupFamilyAndPatient();
  await req('POST', '/v1/cases', { familyScope: family, userId: users.admin, body: { patient_id: patientId, title: 'Hypertension Journey UniqueM6', status: 'active', description: 'pressure notes' } });
  await req('POST', '/v1/clinical-records/diagnoses', { familyScope: family, userId: users.admin, body: { patient_id: patientId, display_text: 'UniqueM6 Diagnosis', clinical_status: 'active' } });
  await req('POST', '/v1/clinical-records/investigations', { familyScope: family, userId: users.admin, body: { patient_id: patientId, test_name: 'UniqueM6 Panel', investigation_type: 'lab', original_text_result: 'manual text' } });

  const res = await req('GET', `/v1/search?familyId=${family}&q=UniqueM6&limit=20`, { userId: users.admin });
  assert.equal(res.status, 200, res.text);
  const types = new Set((res.json.data||[]).map(r=>r.entity_type));
  assert.ok(types.has('case') || types.has('diagnosis') || types.has('investigation'), 'expected matching clinical entities');

  // member with grant should see patient-scoped results
  const member = await req('GET', `/v1/search?familyId=${family}&q=UniqueM6&limit=20`, { userId: users.member });
  assert.equal(member.status, 200, member.text);
  assert.ok((member.json.data||[]).length >= 1);

  // outsider has no grant to this patient -> should not see patient-scoped matches
  const outsider = await req('GET', `/v1/search?familyId=${family}&q=UniqueM6&limit=20`, { userId: users.outsider });
  assert.equal(outsider.status, 200, outsider.text);
  const leaked = (outsider.json.data||[]).some(r => r.patient_id === patientId);
  assert.equal(leaked, false, 'outsider must not receive patient-scoped results');
});

test('FHR-056: search requires minimum query length', async () => {
  const { family } = await setupFamilyAndPatient();
  const res = await req('GET', `/v1/search?familyId=${family}&q=a`, { userId: users.admin });
  assert.equal(res.status, 200, res.text);
  assert.equal((res.json.data||[]).length, 0);
});
