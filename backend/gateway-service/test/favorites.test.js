import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret';

// Imports dinámicos para que la variable de entorno esté puesta antes de cargar config.js
const { default: app } = await import('../src/app.js');
const { default: db } = await import('../src/db/db.js');

let queries;
const fakeDb = (impl) => {
  queries = [];
  db.query = async (text, params) => {
    queries.push({ text, params });
    return impl(text, params);
  };
};

beforeEach(() => fakeDb(() => ({ rows: [] })));

const USER_ID = 'a1b2c3d4-0000-4000-8000-000000000001';
const CONCERT_ID = '0b5e8a52-4c1f-4a8e-9d3b-1f2e3d4c5b6a';
const token = jwt.sign({ userId: USER_ID, email: 'marta@example.com' }, 'test-secret', { expiresIn: '1h' });
const auth = (req) => req.set('Authorization', `Bearer ${token}`);

test('favorites: 401 sin token en todas las rutas (sin tocar la BD)', async () => {
  const responses = await Promise.all([
    request(app).get('/api/v1/favorites'),
    request(app).put(`/api/v1/favorites/${CONCERT_ID}`),
    request(app).delete(`/api/v1/favorites/${CONCERT_ID}`),
  ]);
  for (const res of responses) assert.equal(res.status, 401);
  assert.equal(queries.length, 0);
});

test('GET /favorites: devuelve los ids de los favoritos del usuario del token', async () => {
  fakeDb(() => ({ rows: [{ concert_id: CONCERT_ID }] }));
  const res = await auth(request(app).get('/api/v1/favorites'));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.favorites, [CONCERT_ID]);
  assert.deepEqual(queries[0].params, [USER_ID]);
});

test('PUT /favorites/:id: guarda el favorito para el usuario del token (idempotente)', async () => {
  const res = await auth(request(app).put(`/api/v1/favorites/${CONCERT_ID}`));
  assert.equal(res.status, 204);
  assert.match(queries[0].text, /ON CONFLICT \(user_id, concert_id\) DO NOTHING/);
  assert.deepEqual(queries[0].params, [USER_ID, CONCERT_ID]);
});

test('PUT /favorites/:id: el usuario sale del token, no del body', async () => {
  const res = await auth(request(app).put(`/api/v1/favorites/${CONCERT_ID}`)).send({ userId: 'otro' });
  assert.equal(res.status, 204);
  assert.equal(queries[0].params[0], USER_ID);
});

test('PUT /favorites/:id: 404 si el concierto no existe', async () => {
  fakeDb(() => {
    throw Object.assign(new Error('fk'), { code: '23503' });
  });
  const res = await auth(request(app).put(`/api/v1/favorites/${CONCERT_ID}`));
  assert.equal(res.status, 404);
});

test('DELETE /favorites/:id: quita el favorito del usuario del token', async () => {
  const res = await auth(request(app).delete(`/api/v1/favorites/${CONCERT_ID}`));
  assert.equal(res.status, 204);
  assert.match(queries[0].text, /DELETE FROM user_favorites WHERE user_id = \$1 AND concert_id = \$2/);
  assert.deepEqual(queries[0].params, [USER_ID, CONCERT_ID]);
});

test('PUT/DELETE /favorites/:id: 400 si el id no es un UUID (sin tocar la BD)', async () => {
  for (const method of ['put', 'delete']) {
    const res = await auth(request(app)[method]('/api/v1/favorites/123'));
    assert.equal(res.status, 400, method);
  }
  assert.equal(queries.length, 0);
});

test('favorites: 500 si falla la BD', async () => {
  fakeDb(() => {
    throw new Error('connection refused');
  });
  const original = console.error;
  console.error = () => {};
  try {
    const res = await auth(request(app).get('/api/v1/favorites'));
    assert.equal(res.status, 500);
  } finally {
    console.error = original;
  }
});
