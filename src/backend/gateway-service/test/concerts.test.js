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

// Las rutas de conciertos exigen sesión: get() hace la petición con un token válido.
const token = jwt.sign({ userId: 'uuid-1', email: 'marta@example.com' }, 'test-secret', { expiresIn: '1h' });
const get = (url) => request(app).get(url).set('Authorization', `Bearer ${token}`);

const ROW = {
  concert_id: '0b5e8a52-4c1f-4a8e-9d3b-1f2e3d4c5b6a',
  name: 'Vetusta Morla',
  artist: 'Vetusta Morla',
  genre: 'Rock',
  start_date: '2026-12-12',
  start_local_time: '21:00',
  venue_name: 'Bizkaia Arena',
  city: 'Barakaldo',
  latitude: 43.2884,
  longitude: -2.9848,
  price_min: '35.00',
  price_max: '55.50',
  currency: 'EUR',
  url: 'https://www.ticketmaster.es/event/123',
  image_url: 'https://s1.ticketm.net/img_640.jpg',
};

test('GET /concerts: devuelve los próximos conciertos en formato público', async () => {
  fakeDb(() => ({ rows: [ROW] }));

  const res = await get('/api/v1/concerts');

  assert.equal(res.status, 200);
  assert.deepEqual(res.body.concerts, [{
    id: ROW.concert_id,
    name: 'Vetusta Morla',
    artist: 'Vetusta Morla',
    genre: 'Rock',
    date: '2026-12-12',
    time: '21:00',
    venue: 'Bizkaia Arena',
    city: 'Barakaldo',
    latitude: 43.2884,
    longitude: -2.9848,
    priceMin: 35,
    priceMax: 55.5,
    currency: 'EUR',
    url: 'https://www.ticketmaster.es/event/123',
    imageUrl: 'https://s1.ticketm.net/img_640.jpg',
  }]);
  // Solo futuros y con coordenadas (si no, no se pueden pintar).
  assert.match(queries[0].text, /start_date >= CURRENT_DATE/);
  assert.match(queries[0].text, /latitude IS NOT NULL/);
});

test('GET /concerts?q=: busca por artista, concierto o ciudad (como parámetro, escapando comodines)', async () => {
  const res = await get('/api/v1/concerts').query({ q: "  50%_Bil'; DROP TABLE users;-- " });

  assert.equal(res.status, 200);
  const { text, params } = queries[0];
  assert.doesNotMatch(text, /DROP TABLE/);
  assert.match(text, /artist ILIKE \$2 OR name ILIKE \$2 OR city ILIKE \$2/);
  assert.equal(params[1], "%50\\%\\_Bil'; DROP TABLE users;--%");
});

test('GET /concerts: sin q (o q repetido) no filtra por texto', async () => {
  for (const url of ['/api/v1/concerts', '/api/v1/concerts?q=', '/api/v1/concerts?q=a&q=b']) {
    const res = await get(url);
    assert.equal(res.status, 200, url);
    assert.equal(queries.at(-1).params.length, 1, url); // solo el LIMIT
  }
});

test('GET /concerts?q=: 400 si la búsqueda es demasiado larga (sin tocar la BD)', async () => {
  const res = await get('/api/v1/concerts').query({ q: 'x'.repeat(101) });
  assert.equal(res.status, 400);
  assert.equal(queries.length, 0);
});

test('GET /concerts: aplica los filtros de fecha y género como parámetros', async () => {
  const res = await get('/api/v1/concerts').query({
    q: 'rock', from: '2026-12-01', to: '2026-12-31', genre: 'Rock',
  });

  assert.equal(res.status, 200);
  const { text, params } = queries[0];
  assert.match(text, /start_date >= \$3::date/);
  assert.match(text, /start_date <= \$4::date/);
  assert.match(text, /LOWER\(genre\) = LOWER\(\$5\)/);
  assert.deepEqual(params.slice(2), ['2026-12-01', '2026-12-31', 'Rock']);
});

test('GET /concerts: filtros vacíos se ignoran', async () => {
  const res = await get('/api/v1/concerts?from=&to=&genre=');
  assert.equal(res.status, 200);
  assert.equal(queries[0].params.length, 1); // solo el LIMIT
});

test('GET /concerts: 400 con filtros no válidos (sin tocar la BD)', async () => {
  const invalid = [
    { from: '12/01/2026' },
    { to: '2026-02-30' },
    { from: '2026-12-31', to: '2026-12-01' },
    { genre: 'x'.repeat(101) },
  ];
  for (const query of invalid) {
    const res = await get('/api/v1/concerts').query(query);
    assert.equal(res.status, 400, JSON.stringify(query));
    assert.ok(res.body.error, JSON.stringify(query));
  }
  assert.equal(queries.length, 0);
});

test('GET /concerts/genres: devuelve los géneros disponibles', async () => {
  fakeDb(() => ({ rows: [{ genre: 'Pop' }, { genre: 'Rock' }] }));
  const res = await get('/api/v1/concerts/genres');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.genres, ['Pop', 'Rock']);
  assert.match(queries[0].text, /start_date >= CURRENT_DATE/);
});

test('GET /concerts: sin conciertos -> lista vacía', async () => {
  const res = await get('/api/v1/concerts');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.concerts, []);
});

test('GET /concerts: 500 si falla la BD', async () => {
  fakeDb(() => {
    throw new Error('connection refused');
  });
  const original = console.error;
  console.error = () => {};
  try {
    const res = await get('/api/v1/concerts');
    assert.equal(res.status, 500);
    assert.equal(res.body.error, 'Internal server error');
  } finally {
    console.error = original;
  }
});

test('GET /concerts y /genres: 401 sin token (sin tocar la BD)', async () => {
  for (const url of ['/api/v1/concerts', '/api/v1/concerts/genres']) {
    const res = await request(app).get(url);
    assert.equal(res.status, 401, url);
  }
  assert.equal(queries.length, 0);
});

test('GET /concerts: 403 con token inválido, caducado o firmado con otro secreto (sin tocar la BD)', async () => {
  const invalid = [
    'not-a-jwt',
    jwt.sign({ userId: 'uuid-1' }, 'test-secret', { expiresIn: -10 }),
    jwt.sign({ userId: 'uuid-1' }, 'otro-secreto'),
  ];
  for (const bad of invalid) {
    const res = await request(app).get('/api/v1/concerts').set('Authorization', `Bearer ${bad}`);
    assert.equal(res.status, 403, bad);
  }
  assert.equal(queries.length, 0);
});

test('GET /concerts?favorites=true: solo los favoritos del usuario del token', async () => {
  const res = await get('/api/v1/concerts?favorites=true');
  assert.equal(res.status, 200);
  const { text, params } = queries[0];
  assert.match(text, /concert_id IN \(SELECT concert_id FROM user_favorites WHERE user_id = \$2\)/);
  assert.equal(params[1], 'uuid-1'); // userId del token
});

test('GET /concerts?favorites=false (o vacío): no filtra por favoritos', async () => {
  for (const url of ['/api/v1/concerts?favorites=false', '/api/v1/concerts?favorites=']) {
    const res = await get(url);
    assert.equal(res.status, 200, url);
    assert.doesNotMatch(queries.at(-1).text, /user_favorites/, url);
  }
});

test('GET /concerts?favorites=: 400 con un valor que no es true/false', async () => {
  const res = await get('/api/v1/concerts?favorites=yes');
  assert.equal(res.status, 400);
  assert.equal(queries.length, 0);
});
