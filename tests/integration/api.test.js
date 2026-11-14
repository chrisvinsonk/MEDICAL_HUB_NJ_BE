process.env.NODE_ENV = 'test';
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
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

async function req(method, path, { body, headers = {}, familyScope } = {}) {
  const h = { 'content-type': 'application/json', ...headers };
  if (familyScope) h['x-family-id'] = familyScope;
  const res = await fetch(`${baseUrl}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

test.before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await db.pool.end();
});

test('health endpoint works', async () => {
  const res = await req('GET', '/health');
  assert.equal(res.status, 200);
  assert.equal(res.json.status, 'ok');
});

test('openapi contract is served and valid JSON', async () => {
  const res = await req('GET', '/openapi.json');
  assert.equal(res.status, 200);
  assert.ok(res.json.openapi);
  assert.ok(res.json.paths['/v1/patients']);
});

test('family create/list/get/update against live PostgreSQL', async () => {
  const created = await req('POST', '/v1/families', { body: { name: `Test Family ${Date.now()}` } });
  assert.equal(created.status, 201, created.text);
  assert.ok(created.json.data.id);
  familyId = created.json.data.id;

  const list = await req('GET', '/v1/families');
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.json.data));

  const got = await req('GET', `/v1/families/${familyId}`);
  assert.equal(got.status, 200);
  assert.equal(got.json.data.id, familyId);

  const patched = await req('PATCH', `/v1/families/${familyId}`, { body: { status: 'active', name: created.json.data.name + ' Updated' } });
  assert.equal(patched.status, 200);
});

test('patient APIs require family scope', async () => {
  const res = await req('GET', '/v1/patients');
  assert.equal(res.status, 400);
  assert.equal(res.json.error.code, 'validation_error');
});

test('patient CRUD is family-scoped and soft-deletes', async () => {
  const fid = familyId;
  const created = await req('POST', '/v1/patients', { familyScope: fid, body: { legal_name: 'Jane Doe', preferred_name: 'Jane', date_of_birth: '1990-01-02', blood_group: 'O+' } });
  assert.equal(created.status, 201, created.text);
  const pid = created.json.data.id;

  const list = await req('GET', `/v1/patients?familyId=${fid}`);
  assert.equal(list.status, 200);
  assert.ok(list.json.data.some(p => p.id === pid));

  const got = await req('GET', `/v1/patients/${pid}?familyId=${fid}`);
  assert.equal(got.status, 200);

  const updated = await req('PUT', `/v1/patients/${pid}`, { familyScope: fid, body: { preferred_name: 'Janey', status: 'monitoring' } });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.data.preferred_name, 'Janey');

  const del = await req('DELETE', `/v1/patients/${pid}`, { familyScope: fid });
  assert.equal(del.status, 200);

  const gotAfter = await req('GET', `/v1/patients/${pid}?familyId=${fid}`);
  assert.equal(gotAfter.status, 404);
});

test('cross-family access denied when auth context family mismatches request scope', async () => {
  process.env.JWT_SECRET = 'test-secret';
  const jwt = require('jsonwebtoken');
  const token = jwt.sign({ sub: randomUUID(), familyId: familyId }, 'test-secret');
  const otherFamily = randomUUID();
  const res = await req('GET', `/v1/patients?familyId=${otherFamily}`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.status, 403);
  delete process.env.JWT_SECRET;
});

test('invalid bearer token is rejected when secret configured', async () => {
  process.env.JWT_SECRET = 'test-secret';
  const res = await req('GET', '/v1/families', { headers: { authorization: 'Bearer not-a-token' } });
  assert.equal(res.status, 401);
  delete process.env.JWT_SECRET;
});

test('encounter endpoints are implemented (no longer scaffold 501)', async () => {
  const res = await req('GET', `/v1/encounters/patient/${randomUUID()}?familyId=${familyId}`);
  assert.notEqual(res.status, 501, res.text);
  assert.equal(res.status, 200, res.text);
  assert.ok(Array.isArray(res.json.data));
});
