import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret';

// Imports dinámicos para que la variable de entorno esté puesta antes de cargar config.js
const { default: app } = await import('../src/app.js');
const { default: db } = await import('../src/db/db.js');

// Sustituimos la base de datos real por una falsa en cada test.
let queries;
const fakeDb = (impl) => {
  queries = [];
  db.query = async (text, params) => {
    queries.push({ text, params });
    return impl(text, params);
  };
};

beforeEach(() => fakeDb(() => ({ rows: [] })));

const validUser = { name: 'Marta', email: '  Marta@Example.com ', password: 'supersecreta' };

test('register: crea el usuario, guarda el hash y devuelve un JWT', async () => {
  fakeDb((text, [name, email]) => ({ rows: [{ user_id: 'uuid-1', name, email }] }));

  const res = await request(app).post('/api/v1/auth/register').send(validUser);

  assert.equal(res.status, 201);
  assert.deepEqual(res.body.user, { id: 'uuid-1', name: 'Marta', email: 'marta@example.com' });
  assert.equal(jwt.verify(res.body.token, 'test-secret').userId, 'uuid-1');

  const [name, email, hash] = queries[0].params;
  assert.equal(name, 'Marta');
  assert.equal(email, 'marta@example.com'); // normalizado
  assert.notEqual(hash, validUser.password); // nunca en texto plano
  assert.ok(await bcrypt.compare(validUser.password, hash));
  assert.equal(res.body.user.password_hash, undefined);
});

test('register: 400 si faltan datos o son inválidos (sin tocar la BD)', async () => {
  const cases = [
    {},
    { ...validUser, name: '   ' },
    { ...validUser, email: 'no-es-un-email' },
    { ...validUser, password: 'corta' },
    { ...validUser, password: 'a'.repeat(73) },
    { ...validUser, email: { $ne: '' } },
  ];
  for (const body of cases) {
    const res = await request(app).post('/api/v1/auth/register').send(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.ok(res.body.error);
  }
  assert.equal(queries.length, 0);
});

test('register: 409 si el email ya existe', async () => {
  fakeDb(() => {
    throw Object.assign(new Error('duplicate key'), { code: '23505' });
  });
  const res = await request(app).post('/api/v1/auth/register').send(validUser);
  assert.equal(res.status, 409);
});

test('register: 400 si el JSON está mal formado', async () => {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .set('Content-Type', 'application/json')
    .send('{"name": ');
  assert.equal(res.status, 400);
});

test('login: 200 con credenciales correctas', async () => {
  const password_hash = await bcrypt.hash('supersecreta', 4);
  fakeDb(() => ({ rows: [{ user_id: 'uuid-1', name: 'Marta', email: 'marta@example.com', password_hash }] }));

  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'MARTA@example.com', password: 'supersecreta' });

  assert.equal(res.status, 200);
  assert.equal(res.body.user.id, 'uuid-1');
  assert.ok(res.body.token);
  assert.equal(queries[0].params[0], 'marta@example.com');
});

test('login: 401 con contraseña incorrecta o usuario inexistente', async () => {
  const password_hash = await bcrypt.hash('supersecreta', 4);
  fakeDb(() => ({ rows: [{ user_id: 'uuid-1', name: 'Marta', email: 'marta@example.com', password_hash }] }));
  let res = await request(app).post('/api/v1/auth/login').send({ email: 'marta@example.com', password: 'mala' });
  assert.equal(res.status, 401);

  fakeDb(() => ({ rows: [] }));
  res = await request(app).post('/api/v1/auth/login').send({ email: 'nadie@example.com', password: 'x' });
  assert.equal(res.status, 401);
});
