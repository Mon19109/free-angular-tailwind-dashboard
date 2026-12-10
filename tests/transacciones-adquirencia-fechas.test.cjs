'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const bff = createRequire(path.join(process.env.ORDEN_PAGO_BFF_DIR ||
  path.resolve(__dirname, '../../../antares-bff'), 'package.json'));
const service = bff('./src/services/transacciones-adquirencia.service');

for (const [inicio, fin, esperadoInicio, esperadoFin] of [
  ['2026-12-01T00:00', '2026-12-09T11:34', '2026-12-01 00:00', '2026-12-09 11:34'],
  ['2026-12-09T00:00', '2026-12-09T11:34', '2026-12-09 00:00', '2026-12-09 11:34'],
  ['2026-12-09 00:00', '2026-12-09 11:34', '2026-12-09 00:00', '2026-12-09 11:34']
]) {
  test(`adquirencia normaliza fechas al proveedor: ${inicio} / ${fin}`, async t => {
    const original = process.env.PAYARA_ANTARES_BASE_URL;
    process.env.PAYARA_ANTARES_BASE_URL = 'https://fixture.example.invalid/';
    t.after(() => {
      if (original === undefined) delete process.env.PAYARA_ANTARES_BASE_URL;
      else process.env.PAYARA_ANTARES_BASE_URL = original;
    });
    const calls = [];
    t.mock.method(globalThis, 'fetch', async url => {
      calls.push(new URL(url));
      return Response.json({ content: [], totalElements: 0 });
    });
    const req = { session: { auth: {
      authenticated: true, pendingSms: false, expiresAt: Date.now() + 60000,
      accessToken: 'fixture-token', user: { idUser: 7, nodeID: 'root' }
    } } };
    const result = await service.buscarTransacciones(req, {
      subafiliado: '', entidad: '', sucursal: '', caja: '', operacion: '',
      monto: '', montoDesde: '', montoHasta: '', edoTransaccion: '',
      fechaInicio: inicio, fechaFin: fin
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].pathname, '/api/v1/operations/searchOperations');
    assert.equal(calls[0].searchParams.get('startDate'), esperadoInicio);
    assert.equal(calls[0].searchParams.get('endDate'), esperadoFin);
    assert.equal(calls[0].searchParams.get('rootNodeID'), 'root');
    assert.equal(calls[0].searchParams.get('typeOperation'), '');
    assert.equal(result.status, 200);
    assert.deepEqual(result.data.content, []);
  });
}

for (const [nombre, payload, valido] of [
  ['content nulo con total cero', { content: null, totalElements: 0, totalPages: 0 }, true],
  ['rows nulo con total cero', { rows: null, totalItems: 0 }, true],
  ['content nulo anidado con total cero', { response: { content: null, totalElements: 0 } }, true],
  ['content nulo sin total', { content: null }, false],
  ['content nulo con resultados pendientes', { content: null, totalElements: 9 }, false],
  ['totales contradictorios', { content: null, totalElements: 0, totalItems: 9 }, false],
  ['error del proveedor con total cero', { success: false, content: null, totalElements: 0 }, false]
]) {
  test(`adquirencia en un mismo día: ${nombre}`, async t => {
    const original = process.env.PAYARA_ANTARES_BASE_URL;
    process.env.PAYARA_ANTARES_BASE_URL = 'https://fixture.example.invalid/';
    t.after(() => {
      if (original === undefined) delete process.env.PAYARA_ANTARES_BASE_URL;
      else process.env.PAYARA_ANTARES_BASE_URL = original;
    });
    t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
    const req = { session: { auth: {
      authenticated: true, pendingSms: false, expiresAt: Date.now() + 60000,
      accessToken: 'fixture-token', user: { idUser: 7, nodeID: 'root' }
    } } };
    const result = service.buscarTransacciones(req, {
      fechaInicio: '2026-12-09 00:00', fechaFin: '2026-12-09 11:34'
    });
    if (valido) {
      const response = await result;
      assert.equal(response.status, 200);
      assert.deepEqual(response.data.content, []);
      assert.equal(response.data.totalElements, 0);
    } else {
      await assert.rejects(result, { status: 502 });
    }
  });
}
