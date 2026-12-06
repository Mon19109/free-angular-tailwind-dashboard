'use strict';

// Ejecutar: node --test tests/orden-pago-bff.test.cjs
// Solo fixtures: el proveedor HTTP y Redis se sustituyen; no se crean pagos ni SMS.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const path = require('node:path');
const { createRequire } = require('node:module');
const bff = createRequire(path.join(process.env.ORDEN_PAGO_BFF_DIR ||
  path.resolve(__dirname, '../../../antares-bff'), 'package.json'));
const express = bff('express');
const service = bff('./src/services/orden-pago.service');
const { createOrdenPagoRoutes } = bff('./src/routes/orden-pago.routes');
const paymentRedis = bff('./test/helpers/orden-pago-redis');

const payment = {
  cuentaOr: 'ORIGEN-1', accountNumber: '123456789012345678',
  titular: 'Beneficiario de prueba', concepto: 'Prueba simulada',
  idIns: 40903, importe: '100.25', referencia: '1234567'
};

async function fixture(t, overrides = {}) {
  const auth = { authenticated: true, pendingSms: false, expiresAt: Date.now() + 60000,
    accessToken: 'fixture-access', user: { idUser: 11, guid: 'fixture-guid',
      sirioId: 'ORIGEN-1', cuenta: 'ORIGEN-1', mail: 'fixture@example.invalid' }, ...overrides };
  const redis = paymentRedis();
  const calls = [];
  function setEnv(key, value) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  for (const key of ['PAYARA_ANTARESV2', 'PAYARA_ANTARES_BASE_URL',
    'PAYARA_ALDEBARAN_BASE_URL', 'PAYARA_ALDEBARAN_KASH', 'SPRING_ENTITIES_BASE', 'PAYARA_SIRIO_BASE_URL']) {
    setEnv(key, 'https://fixture.example.invalid/');
  }
  setEnv('ORDEN_PAGO_BASIC_AUTH', 'fixture-basic');
  let reply = () => Response.json({ success: true, code: '00' });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).hostname, 'fixture.example.invalid');
    calls.push({ url: new URL(url), options });
    return reply(url, options);
  });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = { auth }; req.sessionID = 'fixture-session'; next();
  });
  app.use('/api/orden-pago', createOrdenPagoRoutes({ redis }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  function request(method, route, body) {
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port: server.address().port,
        path: '/api/orden-pago' + route, method,
        headers: { 'Content-Type': 'application/json', 'X-Portal-Request': '1' } }, res => {
        let raw = '';
        res.setEncoding('utf8'); res.on('data', chunk => { raw += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, data: raw ? JSON.parse(raw) : null }));
      });
      req.on('error', reject); req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
  return { request, calls, redis, auth, setReply(fn) { reply = fn; } };
}

async function authorize(f) {
  assert.equal((await f.request('POST', '/enviar-token', {})).data.success, true);
  assert.equal((await f.request('POST', '/validar-token', { token: '931B2803' })).data.success, true);
}

for (const key of ['PAYARA_ALDEBARAN_KASH', 'SPRING_ENTITIES_BASE']) {
  for (const invalid of [false, true]) {
    test(`saldo identifica ${key} ${invalid ? 'invalida' : 'ausente'} sin divulgar su valor`, async t => {
      const f = await fixture(t, { user: { idUser: 11, guid: 'fixture-guid', sirioId: 'SUB5514573451' } });
      f.setReply(() => Response.json({ accounts: [{ idSirio: 'SUB5514573451',
        name: key === 'SPRING_ENTITIES_BASE' ? 'Cuenta Adquirente' : 'Cuenta Emisión' }] }));
      if (invalid) process.env[key] = 'https://user:fixture-secret@example.invalid/';
      else delete process.env[key];
      const result = await f.request('GET', '/saldo/SUB5514573451');
      assert.equal(result.status, 503);
      assert.deepEqual(result.data, {
        success: false, code: invalid ? 'PROVIDER_CONFIG_INVALID' : 'PROVIDER_CONFIG_MISSING',
        configurationKey: key, message: 'Servicio no configurado'
      });
      assert.equal(f.calls.length, 1); // Solo el catalogo; no se llama al proveedor mal configurado.
    });
  }
}

for (const tipo of ['emision', 'adquirencia']) {
  test(`saldo ${tipo} usa solo su proveedor para la cuenta seleccionada`, async t => {
    const f = await fixture(t);
    const id = tipo === 'emision' ? 'EMI.SUB5514573451' : 'SUB5514573451';
    const name = tipo === 'emision' ? 'Cuenta Emisión' : 'Cuenta Adquirente';
    // La configuracion del otro proveedor no debe bloquear esta consulta.
    delete process.env[tipo === 'emision' ? 'SPRING_ENTITIES_BASE' : 'PAYARA_ALDEBARAN_KASH'];
    f.setReply(url => new URL(url).pathname.endsWith('/getConcentratorAccounts')
      ? Response.json({ accounts: [{ idSirio: id, name }] })
      : Response.json(tipo === 'emision' ? { onsignaEntity: { balance: '125.50' } } : { balance: '250.75' }));
    const result = await f.request('GET', `/saldo/${id}?tipoCuenta=otro`);
    assert.equal(result.status, 200);
    assert.deepEqual(result.data, { balance: tipo === 'emision' ? 125.5 : 250.75 });
    assert.equal(f.calls.length, 2);
    const call = f.calls[1];
    assert.equal(call.url.pathname, tipo === 'emision' ? `/getBalance/${id}` : '/getBalance');
    assert.equal(call.options.headers.Authorization, 'Bearer fixture-access');
    assert.equal(call.options.headers.versionApp, '3');
    if (tipo === 'adquirencia') {
      assert.equal(call.options.headers['Entity-i'], 'com.onsigna');
      assert.equal(call.options.headers['SonEntity-i'], id);
    }
  });
}

test('saldo adquirente conserva la URL y los headers del contrato PHP', async t => {
  const previous = process.env.SPRING_ENTITIES_BASE;
  process.env.SPRING_ENTITIES_BASE = 'https://sirio.kashplataforma.com/api/aegis.kwt-v1.0.7/';
  t.after(() => {
    if (previous === undefined) delete process.env.SPRING_ENTITIES_BASE;
    else process.env.SPRING_ENTITIES_BASE = previous;
  });
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(String(url), 'https://sirio.kashplataforma.com/api/aegis.kwt-v1.0.7/getBalance');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer fixture-token');
    assert.equal(options.headers['Entity-i'], 'com.onsigna');
    assert.equal(options.headers.versionApp, '3');
    assert.equal(options.headers['SonEntity-i'], 'SUB5514573451');
    assert.equal(options.body, undefined);
    return Response.json({ balance: '420.50' });
  });
  const result = await service.obtenerSaldo('SUB5514573451', 'fixture-token', 'adquirencia');
  assert.deepEqual(result, { status: 200, data: { balance: 420.5 } });
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('saldo rechaza cuentas ajenas, reserva y tipo desconocido sin consultar saldo', async t => {
  const f = await fixture(t);
  f.setReply(() => Response.json({ accounts: [
    { idSirio: 'RESERVA', name: 'Cuenta Reserva' }, { idSirio: 'OTRA', name: 'Cuenta desconocida' }
  ] }));
  for (const [id, status] of [['AJENA', 403], ['RESERVA', 403], ['OTRA', 502]]) {
    assert.equal((await f.request('GET', `/saldo/${id}`)).status, status);
  }
  assert.equal(f.calls.length, 3);
  assert.ok(f.calls.every(call => call.url.pathname.endsWith('/getConcentratorAccounts')));
});

test('saldo conserva cero y rechaza respuestas incompletas o fallidas de ambos proveedores', async t => {
  const f = await fixture(t);
  for (const tipo of ['emision', 'adquirencia']) {
    for (const value of [0, null, '', 'incorrecto', undefined]) {
      f.setReply(url => new URL(url).pathname.endsWith('/getConcentratorAccounts')
        ? Response.json({ cuentas: [{ idSirio: 'ORIGEN-1', name: tipo === 'emision' ? 'Cuenta Emision' : 'Cuenta Adquirente' }] })
        : Response.json(tipo === 'emision' ? { onsignaEntity: { balance: value } } : { balance: value }));
      const result = await f.request('GET', '/saldo/ORIGEN-1');
      assert.equal(result.status, value === 0 ? 200 : 502);
      if (value === 0) assert.deepEqual(result.data, { balance: 0 });
    }
    f.setReply(url => new URL(url).pathname.endsWith('/getConcentratorAccounts')
      ? Response.json({ accounts: [{ idSirio: 'ORIGEN-1', name: tipo === 'emision' ? 'Cuenta Emision' : 'Cuenta Adquirente' }] })
      : Response.json({ success: false, balance: 100, onsignaEntity: { balance: 100 } }));
    assert.equal((await f.request('GET', '/saldo/ORIGEN-1')).status, 502);
  }
});

test('cuentas y contactos usan identidad y token de la sesion', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('GET', '/cuentas')).status, 200);
  assert.equal((await f.request('GET', '/contactos')).status, 200);
  assert.equal(f.calls[0].url.searchParams.get('sirioId'), 'ORIGEN-1');
  assert.equal(f.calls[1].url.searchParams.get('idUser'), 'fixture-guid');
  assert.equal(f.calls[0].options.headers.Authorization, 'Bearer fixture-access');
  assert.equal((await f.request('GET', '/contactos?idUser=otro')).status, 403);
  assert.equal(f.calls.length, 2);
});

test('sesion vencida impide consultar y pagar', async t => {
  const f = await fixture(t, { expiresAt: Date.now() - 1 });
  assert.equal((await f.request('GET', '/cuentas')).status, 401);
  assert.equal((await f.request('POST', '/spei', payment)).status, 401);
  assert.equal(f.calls.length, 0);
});

test('pago requiere OTP y la autorizacion se consume una sola vez', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('POST', '/spei', payment)).status, 403);
  await authorize(f);
  const results = await Promise.all([f.request('POST', '/spei', payment), f.request('POST', '/spei', payment)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 403]);
  const payments = f.calls.filter(call => call.url.pathname.endsWith('/operations'));
  assert.equal(payments.length, 1);
  const body = JSON.parse(payments[0].options.body);
  assert.equal(body.amount, 100.25);
  assert.equal(body.target_origin_ID, 'ORIGEN-1');
  assert.equal(body.targetID, payment.accountNumber);
  assert.equal(body.numericReference, '1234567');
  assert.equal(body.type, 4);
  assert.equal(body.observation, 'fixture@example.invalid');
  assert.equal(payments[0].options.headers.Authorization, 'Basic fixture-basic');
});

test('validacion OTP envia el GUID de sesion y el tipo de operacion al proveedor', async t => {
  const f = await fixture(t);
  await authorize(f);
  const validation = f.calls.find(call => call.url.pathname.endsWith('/f3a917'));
  assert.ok(validation);
  assert.equal(validation.url.pathname, '/api/v1/c8m4-r7k-/v2/f3a917');
  assert.equal(validation.options.method, 'POST');
  assert.equal(validation.options.headers.Authorization, 'Bearer fixture-access');
  assert.equal(validation.options.headers.versionApp, '3');
  assert.equal(validation.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(validation.options.body), {
    userGuid: 'fixture-guid', idOperationType: 1, token: '931B2803'
  });
});

test('OTP incompleto y OTP sin solicitud previa se rechazan', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('POST', '/validar-token', { token: '123' })).status, 400);
  assert.equal((await f.request('POST', '/validar-token', { token: '931B2803' })).status, 403);
  assert.equal(f.calls.length, 0);
});

test('OTP incorrecto no autoriza pagos y se limitan los intentos a cinco', async t => {
  const f = await fixture(t);
  await f.request('POST', '/enviar-token', {});
  f.setReply(() => Response.json({ success: false }));
  for (let i = 0; i < 5; i++) {
    assert.equal((await f.request('POST', '/validar-token', { token: '11111111' })).data.success, false);
  }
  assert.equal((await f.request('POST', '/validar-token', { token: '11111111' })).status, 403);
  assert.equal((await f.request('POST', '/spei', payment)).status, 403);
  assert.equal(f.calls.length, 6);
});

test('reenviar OTP invalida una autorizacion anterior', async t => {
  const f = await fixture(t);
  await authorize(f);
  await f.request('POST', '/enviar-token', {});
  assert.equal((await f.request('POST', '/spei', payment)).status, 403);
});

test('autorizacion vencida no llega al proveedor de pagos', async t => {
  const f = await fixture(t);
  await authorize(f);
  for (const [key, record] of f.redis.records) if (key.endsWith(':grant')) record.expiresAt = Date.now() - 1;
  assert.equal((await f.request('POST', '/spei', payment)).status, 403);
  assert.equal(f.calls.length, 2);
});

test('cuenta ajena se rechaza antes de enviar SPEI', async t => {
  const f = await fixture(t);
  await authorize(f);
  f.setReply(() => Response.json({ accounts: [{ idSirio: 'ORIGEN-1', name: 'Cuenta emision' }] }));
  assert.equal((await f.request('POST', '/spei', { ...payment, cuentaOr: 'AJENA' })).status, 403);
  assert.equal(f.calls.filter(call => call.url.pathname.endsWith('/operations')).length, 0);
});

test('error de comunicacion consume el permiso y bloquea reintento duplicado', async t => {
  const f = await fixture(t);
  await authorize(f);
  f.setReply(() => { throw new Error('fixture-timeout'); });
  assert.equal((await f.request('POST', '/spei', payment)).status, 502);
  assert.equal((await f.request('POST', '/spei', payment)).status, 403);
  assert.equal(f.calls.filter(call => call.url.pathname.endsWith('/operations')).length, 1);
});

test('montos, destino y referencia invalidos se rechazan sin consultar proveedor', async t => {
  const f = await fixture(t);
  for (const changes of [{ importe: 0 }, { importe: -1 }, { importe: '1.001' },
    { importe: '1e3' }, { importe: 'Infinity' }, { importe: '9007199254740991' },
    { accountNumber: '123' }, { referencia: '12345678' }, { idIns: 0 }, { concepto: '' }]) {
    assert.equal((await f.request('POST', '/spei', { ...payment, ...changes })).status, 400,
      JSON.stringify(changes));
  }
  assert.equal(f.calls.length, 0);
});

test('respuesta HTML del proveedor se informa como 502 sin propagar contenido', async t => {
  const f = await fixture(t);
  f.setReply(() => new Response('<html>fixture-sensitive-error</html>', { status: 500 }));
  const result = await f.request('GET', '/cuentas');
  assert.equal(result.status, 502);
  assert.equal(JSON.stringify(result.data).includes('fixture-sensitive-error'), false);
});
