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

test('FHR-024/027: patient profiles and membership-based access isolation (allergies/access grants removed; external auth later)', async () => {
  const familyA = (await req('POST', '/v1/families', { body: { name: 'Family A' }, userId: users.owner })).json.data.id;
  const familyB = (await req('POST', '/v1/families', { body: { name: 'Family B' }, userId: users.outsider })).json.data.id;
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'admin','active') ON CONFLICT DO NOTHING`, [familyA, users.admin]);
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'member','active') ON CONFLICT DO NOTHING`, [familyA, users.member]);
  await q(`INSERT INTO family_memberships (family_id,user_id,role,status) VALUES ($1,$2,'owner','active') ON CONFLICT DO NOTHING`, [familyB, users.outsider]);

  // create patient in family A
  const created = await req('POST', '/v1/patients', { familyScope: familyA, userId: users.admin, body: { legal_name: 'Patient A', preferred_name: 'Pat', date_of_birth: '1980-05-05', blood_group: 'A+', status: 'active' } });
  assert.equal(created.status, 201, created.text);
  const patientA = created.json.data.id;

  // admin can view/edit patient in family
  const got = await req('GET', `/v1/patients/${patientA}?familyId=${familyA}`, { userId: users.admin });
  assert.equal(got.status, 200);
  const upd = await req('PUT', `/v1/patients/${patientA}`, { familyScope: familyA, userId: users.admin, body: { status: 'monitoring', medical_background_summary: 'asthma' } });
  assert.equal(upd.status, 200);

  // member in same family can access (membership-based; external auth later)
  const memberRead = await req('GET', `/v1/patients/${patientA}?familyId=${familyA}`, { userId: users.member });
  assert.equal(memberRead.status, 200);

  // outsider (not a member of family A) denied
  const outsiderRead = await req('GET', `/v1/patients/${patientA}?familyId=${familyA}`, { userId: users.outsider });
  assert.equal(outsiderRead.status, 403);

  // guessed/cross-family access denied for outsider
  const guessed = await req('GET', `/v1/patients/${randomUUID()}?familyId=${familyA}`, { userId: users.outsider });
  assert.ok([403,404].includes(guessed.status));
  const crossFamily = await req('GET', `/v1/patients/${patientA}?familyId=${familyB}`, { userId: users.outsider });
  assert.ok([403,404].includes(crossFamily.status));
});
