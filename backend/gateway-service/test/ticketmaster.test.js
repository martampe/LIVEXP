import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'test-secret';
process.env.TICKETMASTER_API_KEY = 'fake-key';

// Imports dinámicos para que las variables de entorno estén puestas antes de cargar config.js
const { searchMusicEvents, TicketmasterError } = await import('../src/service/ticketmasterService.js');
const { mapTicketmasterEvent, shouldImport } = await import('../src/mapper/concertMapper.js');

// Evento de ejemplo con la forma que devuelve la Discovery API (recortado).
const sampleEvent = {
  id: 'Z698xZb_Z17qfaA',
  name: 'Vetusta Morla',
  url: 'https://www.ticketmaster.es/event/123',
  images: [
    { ratio: '3_2', url: 'https://img/3_2.jpg', width: 1024 },
    { ratio: '16_9', url: 'https://img/16_9_small.jpg', width: 640 },
    { ratio: '16_9', url: 'https://img/16_9_big.jpg', width: 2048 },
  ],
  dates: {
    start: { localDate: '2026-12-12', localTime: '21:00:00', dateTime: '2026-12-12T20:00:00Z' },
    status: { code: 'onsale' },
  },
  classifications: [{ primary: true, genre: { name: 'Rock' }, subGenre: { name: 'Undefined' } }],
  priceRanges: [{ type: 'standard', currency: 'EUR', min: 35, max: 55.5 }],
  _embedded: {
    venues: [{
      name: 'Bizkaia Arena BEC',
      city: { name: 'Barakaldo' },
      country: { countryCode: 'ES' },
      address: { line1: 'Ronda de Azkue, 1' },
      location: { longitude: '-2.9875', latitude: '43.2884' },
    }],
    attractions: [{ name: 'Vetusta Morla' }],
  },
};

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const mockFetch = (status, body) => {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(new URL(url));
    return new Response(JSON.stringify(body), { status });
  };
  return calls;
};

test('mapper: convierte un evento de Ticketmaster en una fila de concerts', () => {
  assert.deepEqual(mapTicketmasterEvent(sampleEvent), {
    source: 'ticketmaster',
    external_id: 'Z698xZb_Z17qfaA',
    name: 'Vetusta Morla',
    artist: 'Vetusta Morla',
    genre: 'Rock',
    subgenre: null, // "Undefined" -> null
    start_date: '2026-12-12',
    start_local_time: '21:00:00',
    start_datetime: '2026-12-12T20:00:00Z',
    status: 'onsale',
    venue_name: 'Bizkaia Arena BEC',
    address: 'Ronda de Azkue, 1',
    city: 'Barakaldo',
    country_code: 'ES',
    latitude: 43.2884, // string -> number
    longitude: -2.9875,
    price_min: 35,
    price_max: 55.5,
    currency: 'EUR',
    url: 'https://www.ticketmaster.es/event/123',
    image_url: 'https://img/16_9_small.jpg', // la 16:9 más pequeña de al menos 640 px
  });
});

test('mapper: aguanta eventos con datos mínimos (sin venue, precio, imágenes...)', () => {
  const row = mapTicketmasterEvent({ id: 'x', name: 'Fecha por anunciar' });
  assert.equal(row.external_id, 'x');
  assert.equal(row.latitude, null);
  assert.equal(row.start_date, null);
  assert.equal(row.image_url, null);
});

test('mapper: shouldImport descarta los recintos excluidos (sin importar mayúsculas)', () => {
  assert.equal(shouldImport({ venue_name: 'Bizkaia Arena' }), true);
  assert.equal(shouldImport({ venue_name: null }), true);
  assert.equal(shouldImport({ venue_name: ' TABLAO FLAMENCO 1911 ' }), false);
});

test('service: envía los parámetros correctos y devuelve los eventos', async () => {
  const calls = mockFetch(200, {
    _embedded: { events: [sampleEvent] },
    page: { size: 5, totalElements: 1, totalPages: 1, number: 0 },
  });

  const { events, page } = await searchMusicEvents({ city: 'Bilbao', size: 5 });

  assert.equal(events.length, 1);
  assert.equal(page.totalElements, 1);
  const params = calls[0].searchParams;
  assert.equal(calls[0].pathname, '/discovery/v2/events.json');
  assert.equal(params.get('apikey'), 'fake-key');
  assert.equal(params.get('classificationName'), 'music');
  assert.equal(params.get('countryCode'), 'ES');
  assert.equal(params.get('city'), 'Bilbao');
  assert.equal(params.get('size'), '5');
});

test('service: sin resultados devuelve una lista vacía', async () => {
  mockFetch(200, { page: { size: 20, totalElements: 0, totalPages: 0, number: 0 } });
  const { events } = await searchMusicEvents();
  assert.deepEqual(events, []);
});

test('service: rango de fechas en el formato de Ticketmaster (sin milisegundos)', async () => {
  const calls = mockFetch(200, {});
  await searchMusicEvents({
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    endDate: new Date('2026-12-31T23:59:59.000Z'),
  });
  assert.equal(calls[0].searchParams.get('startDateTime'), '2026-12-01T00:00:00Z');
  assert.equal(calls[0].searchParams.get('endDateTime'), '2026-12-31T23:59:59Z');
});

test('service: limita size a 200 (máximo de Ticketmaster)', async () => {
  const calls = mockFetch(200, {});
  await searchMusicEvents({ size: 5000 });
  assert.equal(calls[0].searchParams.get('size'), '200');
});

test('service: API key inválida -> TicketmasterError con el mensaje de Ticketmaster', async () => {
  mockFetch(401, { fault: { faultstring: 'Invalid ApiKey' } });
  await assert.rejects(searchMusicEvents(), (err) => {
    assert.ok(err instanceof TicketmasterError);
    assert.equal(err.status, 401);
    assert.match(err.message, /Invalid ApiKey/);
    assert.doesNotMatch(err.message, /fake-key/); // la key no se filtra en los errores
    return true;
  });
});
