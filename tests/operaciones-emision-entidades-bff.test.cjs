'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const bff = createRequire(path.resolve(__dirname, '../../../antares-bff/package.json'));
const router = bff('./src/routes/operaciones-emision.routes');
function call(session) {
  return new Promise((resolve, reject) => {
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); return this; } };
    router.handle({ method: 'GET', url: '/catalogo-entidades', query: {}, session }, response, reject);
  });
}
test('catalogo de operaciones usa getEntityLevels con la entidad y token de sesion', async t => {
  const previous = process.env.PAYARA_ALDEBARAN_KASH;
  process.env.PAYARA_ALDEBARAN_KASH = 'https://example.invalid/base/';
  t.after(() => { if (previous === undefined) delete process.env.PAYARA_ALDEBARAN_KASH; else process.env.PAYARA_ALDEBARAN_KASH = previous; });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    assert.equal(url.pathname, '/base/getEntityLevels');
    assert.equal(url.searchParams.get('fatherId'), 'EMI.SUB1451896');
    assert.equal(url.searchParams.get('level'), '');
    assert.equal(options.headers.Authorization, 'Bearer session-token');
    assert.equal(options.headers.versionApp, '3');
    return Response.json([{ type: 4, active: true, bundle: 'EMI.SUB1451896' }]);
  });
  const auth = { authenticated: true, pendingSms: false, expiresAt: Date.now() + 60000,
    accessToken: 'session-token', user: { issueId: 'EMI.SUB1451896' } };
  assert.equal((await call({ auth })).status, 200);
  assert.equal((await call({ auth: { ...auth, user: {} } })).status, 403);
  assert.equal((await call({})).status, 401);
  assert.equal(calls, 1);
});
