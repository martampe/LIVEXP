import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret';
process.env.AI_SERVICE_URL = 'http://ai.test';

// Imports dinámicos para que las variables de entorno estén puestas antes de cargar config.js
const { default: app } = await import('../src/app.js');

const token = jwt.sign({ userId: 'uuid-1', email: 'marta@example.com' }, 'test-secret', { expiresIn: '1h' });
const auth = (req) => req.set('Authorization', `Bearer ${token}`);

// Sustituimos fetch (la llamada al servicio de IA) por una falsa. supertest no usa fetch.
const realFetch = globalThis.fetch;
let aiCalls;
const fakeAi = (impl) => {
  aiCalls = [];
  globalThis.fetch = async (url, options) => {
    aiCalls.push({ url, body: JSON.parse(options.body) });
    return impl(url, options);
  };
};
const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status });

const CONCERT = { id: 'c-1', name: 'Rock Night', city: 'Bilbao', latitude: 43.2, longitude: -2.9 };
const conversation = [{ role: 'user', content: '  Rock en Bilbao?  ' }];

beforeEach(() => fakeAi(() => jsonResponse(200, { reply: 'Hay 1 concierto.', concerts: [CONCERT] })));
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('chat: 401 sin token (sin llamar al servicio de IA)', async () => {
  const res = await request(app).post('/api/v1/chat').send({ messages: conversation });
  assert.equal(res.status, 401);
  assert.equal(aiCalls.length, 0);
});

test('chat: reenvía la conversación limpia y devuelve respuesta y conciertos', async () => {
  const res = await auth(request(app).post('/api/v1/chat')).send({ messages: conversation });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { reply: 'Hay 1 concierto.', concerts: [CONCERT] });
  assert.equal(aiCalls[0].url, 'http://ai.test/chat');
  assert.deepEqual(aiCalls[0].body, { messages: [{ role: 'user', content: 'Rock en Bilbao?' }] });
});

test('chat: concerts null si el asistente no buscó', async () => {
  fakeAi(() => jsonResponse(200, { reply: 'Hola', concerts: null }));
  const res = await auth(request(app).post('/api/v1/chat')).send({ messages: conversation });
  assert.equal(res.status, 200);
  assert.equal(res.body.concerts, null);
});

test('chat: 400 con conversaciones inválidas (sin llamar al servicio de IA)', async () => {
  const cases = [
    {},
    { messages: [] },
    { messages: 'hola' },
    { messages: [{ role: 'system', content: 'hola' }] },
    { messages: [{ role: 'user', content: '   ' }] },
    { messages: [{ role: 'user', content: 'x'.repeat(1001) }] },
    { messages: [{ role: 'user', content: 'hola' }, { role: 'assistant', content: 'hola' }] },
    { messages: Array(21).fill({ role: 'user', content: 'hola' }) },
  ];
  for (const body of cases) {
    const res = await auth(request(app).post('/api/v1/chat')).send(body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
    assert.ok(res.body.error);
  }
  assert.equal(aiCalls.length, 0);
});

test('chat: acepta conversaciones de más de 10 kB', async () => {
  const messages = [
    { role: 'user', content: 'a'.repeat(1000) },
    { role: 'assistant', content: 'b'.repeat(4000) },
    { role: 'user', content: 'c'.repeat(1000) },
    { role: 'assistant', content: 'd'.repeat(4000) },
    { role: 'user', content: 'e'.repeat(1000) },
  ];
  const res = await auth(request(app).post('/api/v1/chat')).send({ messages });
  assert.equal(res.status, 200);
});

test('chat: 503 si el servicio de IA no responde', async () => {
  fakeAi(() => {
    throw new TypeError('fetch failed');
  });
  const originalError = console.error;
  console.error = () => {};
  try {
    const res = await auth(request(app).post('/api/v1/chat')).send({ messages: conversation });
    assert.equal(res.status, 503);
    assert.ok(res.body.error);
  } finally {
    console.error = originalError;
  }
});

test('chat: 502 si el servicio de IA falla (con su mensaje si es un fallo de Gemini)', async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    fakeAi(() => jsonResponse(502, { detail: 'The assistant could not answer. Please try again.' }));
    let res = await auth(request(app).post('/api/v1/chat')).send({ messages: conversation });
    assert.equal(res.status, 502);
    assert.equal(res.body.error, 'The assistant could not answer. Please try again.');

    fakeAi(() => jsonResponse(500, { detail: 'Traceback...' }));
    res = await auth(request(app).post('/api/v1/chat')).send({ messages: conversation });
    assert.equal(res.status, 502);
    assert.doesNotMatch(res.body.error, /Traceback/);
  } finally {
    console.error = originalError;
  }
});
