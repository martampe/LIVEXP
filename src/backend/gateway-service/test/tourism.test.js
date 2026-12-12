import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret';
process.env.STATS_SERVICE_URL = 'http://stats.test';

// Imports dinámicos para que las variables de entorno estén puestas antes de cargar config.js
const { default: app } = await import('../src/app.js');

const token = jwt.sign({ userId: 'uuid-1', email: 'marta@example.com' }, 'test-secret', { expiresIn: '1h' });
const auth = (req) => req.set('Authorization', `Bearer ${token}`);

// Sustituimos fetch (la llamada al servicio de estadísticas) por una falsa. supertest no usa fetch.
const realFetch = globalThis.fetch;
let statsCalls;
const fakeStats = (impl) => {
  statsCalls = [];
  globalThis.fetch = async (url, options) => {
    statsCalls.push(String(url));
    return impl(url, options);
  };
};
const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status });

const STATS = {
  city: 'Pamplona/Iruña',
  place: 'Pamplona/Iruña',
  source: 'INE',
  months: [{ year: 2026, month: 3, adr: 90.5, occupancy: 60.1, weekendOccupancy: 70.2 }],
};

beforeEach(() => fakeStats(() => jsonResponse(200, STATS)));
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('tourism: 401 sin token (sin llamar al servicio de estadísticas)', async () => {
  const res = await request(app).get('/api/v1/tourism').query({ city: 'Bilbao' });
  assert.equal(res.status, 401);
  assert.equal(statsCalls.length, 0);
});

test('tourism: reenvía la ciudad (con la barra codificada) y devuelve los datos', async () => {
  const res = await auth(request(app).get('/api/v1/tourism')).query({ city: '  Pamplona/Iruña ' });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, STATS);
  const url = new URL(statsCalls[0]);
  assert.equal(url.origin + url.pathname, 'http://stats.test/tourism');
  assert.equal(url.searchParams.get('city'), 'Pamplona/Iruña');
});

test('tourism: 400 sin ciudad o con una demasiado larga (sin llamar al servicio)', async () => {
  for (const query of [{}, { city: '   ' }, { city: 'x'.repeat(101) }]) {
    const res = await auth(request(app).get('/api/v1/tourism')).query(query);
    assert.equal(res.status, 400, JSON.stringify(query));
  }
  assert.equal(statsCalls.length, 0);
});

test('tourism: 404 si el INE no tiene la ciudad', async () => {
  fakeStats(() => jsonResponse(404, { detail: 'The INE has no hotel statistics for Benalup.' }));
  const res = await auth(request(app).get('/api/v1/tourism')).query({ city: 'Benalup' });
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'The INE has no hotel statistics for Benalup.');
});

test('tourism: 503 si el servicio de estadísticas no responde', async () => {
  fakeStats(() => {
    throw new TypeError('fetch failed');
  });
  const res = await auth(request(app).get('/api/v1/tourism')).query({ city: 'Bilbao' });
  assert.equal(res.status, 503);
  assert.ok(res.body.error);
});

test('tourism: 502 si el servicio de estadísticas falla o responde algo raro', async () => {
  for (const response of [jsonResponse(503, { detail: 'db down' }), jsonResponse(200, { nope: true })]) {
    fakeStats(() => response);
    const res = await auth(request(app).get('/api/v1/tourism')).query({ city: 'Bilbao' });
    assert.equal(res.status, 502);
  }
});
