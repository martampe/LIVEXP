import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret';
process.env.AI_SERVICE_URL = 'http://ai.test';

// Imports dinámicos para que las variables de entorno estén puestas antes de cargar config.js
const { default: app } = await import('../src/app.js');

const USER_ID = '8f14e45f-ceea-467a-9575-6f0b3e2b3c11';
const token = jwt.sign({ userId: USER_ID, email: 'marta@example.com' }, 'test-secret', { expiresIn: '1h' });
const auth = (req) => req.set('Authorization', `Bearer ${token}`);

// Sustituimos fetch (la llamada al servicio de IA) por una falsa. supertest no usa fetch.
const realFetch = globalThis.fetch;
let aiCalls;
const fakeAi = (impl) => {
  aiCalls = [];
  globalThis.fetch = async (url, options) => {
    aiCalls.push(String(url));
    return impl(url, options);
  };
};
const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status });

const RECOMMENDATIONS = { basedOn: 2, concerts: [{ id: 'c-1', name: 'Rock Night' }] };

beforeEach(() => fakeAi(() => jsonResponse(200, RECOMMENDATIONS)));
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('recommendations: 401 sin token (sin llamar al servicio de IA)', async () => {
  const res = await request(app).get('/api/v1/recommendations');
  assert.equal(res.status, 401);
  assert.equal(aiCalls.length, 0);
});

test('recommendations: pide las del usuario del token, aunque la URL diga otro', async () => {
  const res = await auth(request(app).get('/api/v1/recommendations')).query({ user_id: 'otro-usuario' });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, RECOMMENDATIONS);
  const url = new URL(aiCalls[0]);
  assert.equal(url.origin + url.pathname, 'http://ai.test/recommendations');
  assert.equal(url.searchParams.get('user_id'), USER_ID);
});

test('recommendations: 503 si el servicio de IA no responde', async () => {
  fakeAi(() => {
    throw new TypeError('fetch failed');
  });
  const res = await auth(request(app).get('/api/v1/recommendations'));
  assert.equal(res.status, 503);
  assert.ok(res.body.error);
});

test('recommendations: 502 si el servicio de IA falla o responde algo raro', async () => {
  for (const response of [jsonResponse(503, { detail: 'db down' }), jsonResponse(200, { concerts: 'x' })]) {
    fakeAi(() => response);
    const res = await auth(request(app).get('/api/v1/recommendations'));
    assert.equal(res.status, 502);
  }
});
