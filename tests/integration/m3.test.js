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
  for (const [k, preferredId] of Object.entries(users)) {
    const email = `${k}-m3@example.test`;
    const existing = await q(`SELECT id FROM users WHERE lower(email)=lower($1) AND deleted_at IS NULL LIMIT 1`, [email]);
    if (existing.rows[0]) users[k] = existing.rows[0].id;
    else { await q(`INSERT INTO users (id, email, username, status) VALUES ($1,$2,$3,'active')`, [preferredId, email, `${k}_m3`]); users[k] = preferredId; }
  }
});
test.after(async () => { if (server) await new Promise(r=>server.close(r)); await db.pool.end(); });

test('FHR-028/029: taxonomy seed, CRUD, deactivation, and duplicate handling', async () => {
  const listed = await req('GET', '/v1/taxonomy/specialities');
  assert.equal(listed.status, 200, listed.text);
  assert.ok(Array.isArray(listed.json.data) && listed.json.data.length >= 1, 'seeded specialities expected');

  const family = (await req('POST', '/v1/families', { body: { name: 'M3 Taxonomy Fam' }, userId: users.owner })).json.data.id;
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'admin','active') ON CONFLICT DO NOTHING`, [family, users.admin]);

  const uniq = Date.now();
  const specName = `Test Allergy Specialty ${uniq}`;
  const created = await req('POST', '/v1/taxonomy/specialities', { familyScope: family, userId: users.admin, body: { name: specName, code: `test_allergy_${uniq}`, aliases: ['AllergyTest'], display_order: 5 } });
  assert.equal(created.status, 201, created.text);
  const specId = created.json.data.id;

  const dup = await req('POST', '/v1/taxonomy/specialities', { familyScope: family, userId: users.admin, body: { name: specName } });
  assert.equal(dup.status, 409, dup.text);

  const updated = await req('PATCH', `/v1/taxonomy/specialities/${specId}`, { familyScope: family, userId: users.admin, body: { description: 'updated', aliases: ['AllergyTest', 'AT'] } });
  assert.equal(updated.status, 200, updated.text);
  assert.ok(updated.json.data.aliases.includes('AT'));

  const deact = await req('POST', `/v1/taxonomy/specialities/${specId}/deactivate`, { familyScope: family, userId: users.admin });
  assert.equal(deact.status, 200, deact.text);
  assert.equal(deact.json.data.is_active, false);

  const cats = await req('GET', '/v1/taxonomy/document-categories');
  assert.equal(cats.status, 200);
  assert.ok(cats.json.data.length >= 1);
  const cat = await req('POST', '/v1/taxonomy/document-categories', { familyScope: family, userId: users.admin, body: { name: `M3 Custom Doc ${uniq}`, code: `m3_custom_${uniq}` } });
  assert.equal(cat.status, 201, cat.text);
  const tag = await req('POST', '/v1/taxonomy/tags', { familyScope: family, userId: users.admin, body: { name: `urgent-${uniq}`, tag_type: 'priority' } });
  assert.equal(tag.status, 201, tag.text);
  const tagList = await req('GET', '/v1/taxonomy/tags');
  assert.equal(tagList.status, 200);
  assert.ok(tagList.json.data.some(t => t.name === `urgent-${uniq}`));
});

test('FHR-032/033/030/031: providers/facilities, case CRUD/status/links, scoping and filters', async () => {
  const family = (await req('POST', '/v1/families', { body: { name: 'M3 Cases Fam' }, userId: users.owner })).json.data.id;
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'admin','active') ON CONFLICT DO NOTHING`, [family, users.admin]);
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'member','active') ON CONFLICT DO NOTHING`, [family, users.member]);

  const patientRes = await req('POST', '/v1/patients', { familyScope: family, userId: users.admin, body: { legal_name: 'M3 Patient' } });
  assert.equal(patientRes.status, 201, patientRes.text);
  const patientId = patientRes.json.data.id;
  await req('POST', `/v1/families/${family}/patients/${patientId}/access-grants`, { userId: users.admin, body: { user_id: users.member, access_level: 'read', can_edit_clinical: false } });

  const specRes = await req('POST', '/v1/taxonomy/specialities', { familyScope: family, userId: users.admin, body: { name: 'M3 Cardio', code: 'm3_cardio' } });
  assert.ok([201,409].includes(specRes.status), specRes.text);
  const specs = await req('GET', '/v1/taxonomy/specialities?q=M3 Cardio');
  const specId = (specs.json.data.find(s => s.name === 'M3 Cardio') || specs.json.data[0]).id;

  const fac = await req('POST', '/v1/providers/facilities', { familyScope: family, userId: users.admin, body: { name: 'M3 Hospital', facility_type: 'hospital' } });
  assert.equal(fac.status, 201, fac.text);
  const provider = await req('POST', '/v1/providers', { familyScope: family, userId: users.admin, body: { name: 'Dr M3', provider_type: 'doctor', primary_speciality_id: specId, facility_id: fac.json.data.id, speciality_ids: [specId] } });
  assert.equal(provider.status, 201, provider.text);
  const providerId = provider.json.data.id;

  const provList = await req('GET', `/v1/providers?q=Dr%20M3`);
  assert.equal(provList.status, 200);
  assert.ok(provList.json.data.some(p => p.id === providerId));

  const createdCase = await req('POST', '/v1/cases', { familyScope: family, userId: users.admin, body: { patient_id: patientId, title: 'Hypertension follow-up', description: 'Initial case', status: 'active', start_date: '2026-01-01', speciality_ids: [specId], providers: [{ provider_id: providerId, role: 'consultant' }] } });
  assert.equal(createdCase.status, 201, createdCase.text);
  const caseId = createdCase.json.data.id;
  assert.ok(createdCase.json.data.specialities.length >= 1);
  assert.ok(createdCase.json.data.providers.length >= 1);

  const list = await req('GET', `/v1/cases?familyId=${family}&patient_id=${patientId}&status=active`);
  assert.equal(list.status, 200);
  assert.ok(list.json.data.some(c => c.id === caseId));

  const bySpec = await req('GET', `/v1/cases?familyId=${family}&speciality_id=${specId}`);
  assert.equal(bySpec.status, 200);
  assert.ok(bySpec.json.data.some(c => c.id === caseId));

  const got = await req('GET', `/v1/cases/${caseId}?familyId=${family}`, { userId: users.admin });
  assert.equal(got.status, 200);
  assert.equal(got.json.data.status, 'active');

  const closed = await req('POST', `/v1/cases/${caseId}/close`, { familyScope: family, userId: users.admin });
  assert.equal(closed.status, 200, closed.text);
  assert.equal(closed.json.data.status, 'closed');

  const reopened = await req('POST', `/v1/cases/${caseId}/reopen`, { familyScope: family, userId: users.admin, body: { status: 'monitoring' } });
  assert.equal(reopened.status, 200, reopened.text);
  assert.equal(reopened.json.data.status, 'monitoring');

  const spec2 = await req('POST', '/v1/taxonomy/specialities', { familyScope: family, userId: users.admin, body: { name: 'M3 Neuro' } });
  const spec2Id = spec2.status === 201 ? spec2.json.data.id : (await req('GET', '/v1/taxonomy/specialities?q=M3 Neuro')).json.data[0].id;
  const linkedSpec = await req('POST', `/v1/cases/${caseId}/specialities`, { familyScope: family, userId: users.admin, body: { speciality_id: spec2Id } });
  assert.equal(linkedSpec.status, 200);
  assert.ok(linkedSpec.json.data.specialities.some(s => s.id === spec2Id));

  const unlinkedSpec = await req('DELETE', `/v1/cases/${caseId}/specialities/${spec2Id}?familyId=${family}`, { userId: users.admin });
  assert.equal(unlinkedSpec.status, 200);

  const provider2 = await req('POST', '/v1/providers', { familyScope: family, userId: users.admin, body: { name: 'Lab M3', provider_type: 'laboratory' } });
  assert.equal(provider2.status, 201);
  const linkedProv = await req('POST', `/v1/cases/${caseId}/providers`, { familyScope: family, userId: users.admin, body: { provider_id: provider2.json.data.id, role: 'lab' } });
  assert.equal(linkedProv.status, 200);
  const link = linkedProv.json.data.providers.find(p => p.provider_id === provider2.json.data.id);
  assert.ok(link && link.link_id);
  const unlinkedProv = await req('DELETE', `/v1/cases/${caseId}/providers/${link.link_id}?familyId=${family}`, { userId: users.admin });
  assert.equal(unlinkedProv.status, 200);

  // member has read grant only -> list/get ok, create/write denied
  const memberList = await req('GET', `/v1/cases?familyId=${family}&patient_id=${patientId}`, { userId: users.member });
  assert.equal(memberList.status, 200);
  const memberCreateDenied = await req('POST', '/v1/cases', { familyScope: family, userId: users.member, body: { patient_id: patientId, title: 'Nope' } });
  assert.equal(memberCreateDenied.status, 403, memberCreateDenied.text);
});