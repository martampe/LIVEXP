import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret';

// Imports dinámicos para que la variable de entorno esté puesta antes de cargar config.js
const { default: app } = await import('../src/app.js');
const { default: db } = await import('../src/db/db.js');
const { default: mailService } = await import('../src/service/mailService.js');
const { createHash } = await import('node:crypto');

// Emails enviados en cada test (no se envía nada de verdad).
let sentEmails;

// Sustituimos la base de datos real por una falsa en cada test.
let queries;
const fakeDb = (impl) => {
  queries = [];
  db.query = async (text, params) => {
    queries.push({ text, params });
    return impl(text, params);
  };
};

beforeEach(() => {
  fakeDb(() => ({ rows: [] }));
  sentEmails = [];
  mailService.sendPasswordReset = async (mail) => {
    sentEmails.push(mail);
  };
});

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

const tokenLifetime = (token) => {
  const { iat, exp } = jwt.verify(token, 'test-secret');
  return exp - iat;
};

test('login: sesión de 8 h por defecto y de 30 días con remember', async () => {
  const password_hash = await bcrypt.hash('supersecreta', 4);
  fakeDb(() => ({ rows: [{ user_id: 'uuid-1', name: 'Marta', email: 'marta@example.com', password_hash }] }));
  const credentials = { email: 'marta@example.com', password: 'supersecreta' };

  let res = await request(app).post('/api/v1/auth/login').send(credentials);
  assert.equal(tokenLifetime(res.body.token), 8 * 3600);

  res = await request(app).post('/api/v1/auth/login').send({ ...credentials, remember: true });
  assert.equal(tokenLifetime(res.body.token), 30 * 24 * 3600);

  // Solo vale true de verdad, no cualquier valor "truthy".
  res = await request(app).post('/api/v1/auth/login').send({ ...credentials, remember: 'yes' });
  assert.equal(tokenLifetime(res.body.token), 8 * 3600);
});

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

test('forgot-password: guarda el hash del token y envía el enlace', async () => {
  fakeDb((text) =>
    text.startsWith('SELECT') ? { rows: [{ user_id: 'uuid-1', name: 'Marta', email: 'marta@example.com' }] } : { rows: [] }
  );

  const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: ' MARTA@example.com ' });

  assert.equal(res.status, 200);
  assert.equal(queries[0].params[0], 'marta@example.com');
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].to, 'marta@example.com');

  const token = sentEmails[0].link.match(/#\/reset\?token=([0-9a-f]{64})$/)?.[1];
  assert.ok(token, sentEmails[0].link);
  const [tokenHash, userId] = queries[1].params;
  assert.equal(tokenHash, sha256(token)); // en la BD solo el hash
  assert.equal(userId, 'uuid-1');
});

test('forgot-password: misma respuesta si el email no existe, sin enviar nada', async () => {
  const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'nadie@example.com' });
  assert.equal(res.status, 200);
  assert.ok(res.body.message);
  assert.equal(sentEmails.length, 0);
  assert.equal(queries.length, 1);
});

test('forgot-password: misma respuesta aunque falle el envío del email', async () => {
  fakeDb((text) =>
    text.startsWith('SELECT') ? { rows: [{ user_id: 'uuid-1', name: 'Marta', email: 'marta@example.com' }] } : { rows: [] }
  );
  mailService.sendPasswordReset = async () => {
    throw new Error('SMTP down');
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'marta@example.com' });
    assert.equal(res.status, 200);
  } finally {
    console.error = originalError;
  }
});

test('forgot-password: 400 con email inválido', async () => {
  const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'no-es-un-email' });
  assert.equal(res.status, 400);
  assert.equal(queries.length, 0);
});

const resetToken = 'a'.repeat(64);

test('reset-password: cambia la contraseña con un token válido', async () => {
  fakeDb(() => ({ rows: [{ user_id: 'uuid-1' }] }));

  const res = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token: resetToken, password: 'nuevaclave' });

  assert.equal(res.status, 200);
  const [tokenHash, hash] = queries[0].params;
  assert.equal(tokenHash, sha256(resetToken));
  assert.ok(await bcrypt.compare('nuevaclave', hash));
});

test('reset-password: 400 si el token no existe, caducó o ya se usó', async () => {
  const res = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token: resetToken, password: 'nuevaclave' });
  assert.equal(res.status, 400);
});

test('reset-password: 400 con token mal formado o contraseña inválida (sin tocar la BD)', async () => {
  const cases = [
    {},
    { token: 'corto', password: 'nuevaclave' },
    { token: resetToken, password: 'corta' },
    { token: resetToken, password: 'a'.repeat(73) },
    { token: { $ne: '' }, password: 'nuevaclave' },
  ];
  for (const body of cases) {
    const res = await request(app).post('/api/v1/auth/reset-password').send(body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal(queries.length, 0);
});
