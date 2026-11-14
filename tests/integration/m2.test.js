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

test.before(async () => {
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  // seed users idempotently (email has partial unique index)
  for (const [k, preferredId] of Object.entries(users)) {
    const email = `${k}@example.test`;
    const existing = await q(`SELECT id FROM users WHERE lower(email)=lower($1) AND deleted_at IS NULL LIMIT 1`, [email]);
    if (existing.rows[0]) {
      users[k] = existing.rows[0].id;
    } else {
      await q(`INSERT INTO users (id, email, username, status) VALUES ($1,$2,$3,'active')`, [preferredId, email, k]);
      users[k] = preferredId;
    }
  }
});
test.after(async () => { if (server) await new Promise(r=>server.close(r)); await db.pool.end(); });

test('FHR-023: family workspace, memberships, role changes, admin-only actions', async () => {
  const created = await req('POST', '/v1/families', { body: { name: 'M2 Family' }, userId: users.owner });
  assert.equal(created.status, 201, created.text);
  const familyId = created.json.data.id;

  // owner membership should be bootstrapped
  const memberships = await req('GET', `/v1/families/${familyId}/memberships`, { userId: users.owner });
  assert.equal(memberships.status, 200);
  assert.ok(memberships.json.data.some(m => m.user_id === users.owner && m.role === 'owner'));

  // admin can invite/add member
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'admin','active') ON CONFLICT DO NOTHING`, [familyId, users.admin]);
  const invited = await req('POST', `/v1/families/${familyId}/memberships`, { userId: users.admin, body: { user_id: users.member, role: 'member', status: 'active' } });
  assert.equal(invited.status, 201, invited.text);
  const membershipId = invited.json.data.id;

  // role change
  const changed = await req('PATCH', `/v1/families/${familyId}/memberships/${membershipId}`, { userId: users.admin, body: { role: 'viewer' } });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.json.data.role, 'viewer');

  // admin-only action denied for regular member
  const denied = await req('PATCH', `/v1/families/${familyId}/memberships/${membershipId}`, { userId: users.member, body: { role: 'admin' } });
  assert.equal(denied.status, 403);

  // family update admin-only
  const upd = await req('PATCH', `/v1/families/${familyId}`, { userId: users.admin, body: { name: 'M2 Family Updated' } });
  assert.equal(upd.status, 200);
  const updDenied = await req('PATCH', `/v1/families/${familyId}`, { userId: users.member, body: { name: 'Nope' } });
  assert.equal(updDenied.status, 403);

  return { familyId };
});

test('FHR-024/026/027: patient profiles, grants, allergies/conditions states, and access isolation', async () => {
  const familyA = (await req('POST', '/v1/families', { body: { name: 'Family A' }, userId: users.owner })).json.data.id;
  const familyB = (await req('POST', '/v1/families', { body: { name: 'Family B' }, userId: users.outsider })).json.data.id;
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'admin','active') ON CONFLICT DO NOTHING`, [familyA, users.admin]);
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'member','active') ON CONFLICT DO NOTHING`, [familyA, users.member]);
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'owner','active') ON CONFLICT DO NOTHING`, [familyB, users.outsider]);

  // create patient in family A by admin (auto-grant)
  const created = await req('POST', '/v1/patients', { familyScope: familyA, userId: users.admin, body: { legal_name: 'Patient A', preferred_name: 'Pat', date_of_birth: '1980-05-05', blood_group: 'A+', status: 'active' } });
  assert.equal(created.status, 201, created.text);
  const patientA = created.json.data.id;

  // admin can view/edit own granted patient
  const got = await req('GET', `/v1/patients/${patientA}?familyId=${familyA}`, { userId: users.admin });
  assert.equal(got.status, 200);
  const upd = await req('PUT', `/v1/patients/${patientA}`, { familyScope: familyA, userId: users.admin, body: { status: 'monitoring', medical_background_summary: 'asthma' } });
  assert.equal(upd.status, 200);

  // member without grant denied (isolation)
  const deniedNoGrant = await req('GET', `/v1/patients/${patientA}?familyId=${familyA}`, { userId: users.member });
  assert.equal(deniedNoGrant.status, 403);

  // grant member access, then allowed
  const grantRes = await req('POST', `/v1/families/${familyA}/patients/${patientA}/access-grants`, { userId: users.admin, body: { user_id: users.member, access_level: 'read', can_edit_clinical: false } });
  assert.equal(grantRes.status, 201, grantRes.text);
  const grantId = grantRes.json.data.id;
  const allowedRead = await req('GET', `/v1/patients/${patientA}?familyId=${familyA}`, { userId: users.member });
  assert.equal(allowedRead.status, 200);
  const deniedWrite = await req('PUT', `/v1/patients/${patientA}`, { familyScope: familyA, userId: users.member, body: { status: 'active' } });
  assert.equal(deniedWrite.status, 403);

  // FHR-026 allergies and conditions with states/source/verification
  const allergyKnown = await req('POST', `/v1/patients/${patientA}/allergies`, { familyScope: familyA, userId: users.admin, body: { state: 'known', substance: 'Penicillin', reaction: 'Rash', severity: 'moderate', verification_status: 'clinician_documented', source_type: 'clinician_document', source_note: 'Clinic letter 2025' } });
  assert.equal(allergyKnown.status, 201, allergyKnown.text);
  const allergyNone = await req('POST', `/v1/patients/${patientA}/allergies`, { familyScope: familyA, userId: users.admin, body: { state: 'no_known_allergies', verification_status: 'verified', source_type: 'patient_reported' } });
  assert.equal(allergyNone.status, 201, allergyNone.text);
  const allergyUnknown = await req('POST', `/v1/patients/${patientA}/allergies`, { familyScope: familyA, userId: users.admin, body: { state: 'unknown', source_type: 'manual' } });
  assert.equal(allergyUnknown.status, 201);
  const allergyNR = await req('POST', `/v1/patients/${patientA}/allergies`, { familyScope: familyA, userId: users.admin, body: { state: 'not_recorded', verification_status: 'unverified' } });
  assert.equal(allergyNR.status, 201);
  const allergies = await req('GET', `/v1/patients/${patientA}/allergies?familyId=${familyA}`, { userId: users.admin });
  assert.equal(allergies.status, 200);
  const states = allergies.json.data.map(a => a.state);
  assert.ok(states.includes('known') && states.includes('no_known_allergies') && states.includes('unknown') && states.includes('not_recorded'));
  assert.ok(allergies.json.data.some(a => a.verification_status && a.source_type));

  const condKnown = await req('POST', `/v1/patients/${patientA}/conditions`, { familyScope: familyA, userId: users.admin, body: { state: 'known', condition_name: 'Hypertension', clinical_status: 'active', verification_status: 'clinician_documented', source_type: 'clinician_document' } });
  assert.equal(condKnown.status, 201);
  for (const st of ['none','unknown','not_recorded']) {
    const r = await req('POST', `/v1/patients/${patientA}/conditions`, { familyScope: familyA, userId: users.admin, body: { state: st, source_type: 'manual' } });
    assert.equal(r.status, 201, r.text);
  }
  const conds = await req('GET', `/v1/patients/${patientA}/conditions?familyId=${familyA}`, { userId: users.admin });
  assert.equal(conds.status, 200);
  const cstates = conds.json.data.map(c => c.state);
  assert.ok(cstates.includes('known') && cstates.includes('none') && cstates.includes('unknown') && cstates.includes('not_recorded'));

  // FHR-027: IDOR/guessed UUID denied for outsider and for no-grant member
  const outsiderRead = await req('GET', `/v1/patients/${patientA}?familyId=${familyA}`, { userId: users.outsider });
  assert.equal(outsiderRead.status, 403);
  const guessed = await req('GET', `/v1/patients/${randomUUID()}?familyId=${familyA}`, { userId: users.outsider });
  assert.ok([403,404].includes(guessed.status)); // no grant => 403 before/at access check; 404 acceptable only if not leaking existence across scope
  const crossFamily = await req('GET', `/v1/patients/${patientA}?familyId=${familyB}`, { userId: users.outsider });
  assert.ok([403,404].includes(crossFamily.status));

  // revoked grant => denied
  const revoke = await req('POST', `/v1/families/${familyA}/patients/${patientA}/access-grants/${grantId}/revoke`, { userId: users.admin });
  assert.equal(revoke.status, 200);
  const afterRevoke = await req('GET', `/v1/patients/${patientA}?familyId=${familyA}`, { userId: users.member });
  assert.equal(afterRevoke.status, 403);
});
