import db from '../db/db.js';

// Columnas que rellena el mapper (mismo orden que en el INSERT).
const COLUMNS = [
  'source', 'external_id', 'name', 'artist', 'genre', 'subgenre',
  'start_date', 'start_local_time', 'start_datetime', 'status',
  'venue_name', 'address', 'city', 'country_code', 'latitude', 'longitude',
  'price_min', 'price_max', 'currency', 'url', 'image_url',
];

const placeholders = COLUMNS.map((_, i) => `$${i + 1}`).join(', ');
const updates = COLUMNS.filter((c) => c !== 'source' && c !== 'external_id')
  .map((c) => `${c} = EXCLUDED.${c}`)
  .join(',\n    ');

// Si el concierto ya existe (misma fuente + id externo) se actualiza en vez de duplicarse.
// (xmax = 0) es un truco de PostgreSQL: true si la fila se acaba de insertar, false si se actualizó.
const UPSERT_SQL = `
  INSERT INTO concerts (${COLUMNS.join(', ')})
  VALUES (${placeholders})
  ON CONFLICT (source, external_id) DO UPDATE SET
    ${updates},
    updated_at = NOW()
  RETURNING (xmax = 0) AS inserted`;

/** Guarda (o actualiza) una lista de conciertos ya mapeados. Devuelve { inserted, updated }. */
export async function upsertConcerts(concerts) {
  let inserted = 0;
  let updated = 0;
  for (const concert of concerts) {
    const { rows } = await db.query(UPSERT_SQL, COLUMNS.map((c) => concert[c]));
    if (rows[0].inserted) inserted++;
    else updated++;
  }
  return { inserted, updated };
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

// Máximo de conciertos que se envían al mapa de una vez (en España hay ~1100; el mapa los agrupa).
const MAP_LIMIT = 2000;

// En ILIKE, % y _ son comodines: los escapamos para buscar el texto tal cual.
const likePattern = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * Próximos conciertos (de hoy en adelante) que tienen coordenadas, para pintarlos en el mapa.
 * Si se pasa `q`, filtra por artista, nombre del concierto o ciudad.
 * start_date y start_local_time se formatean en SQL para que pg no los convierta a Date de JS
 * (y no aparezcan desplazados por la zona horaria del servidor).
 */
export async function findUpcomingConcerts({ q } = {}) {
  const params = [MAP_LIMIT];
  let search = '';
  if (q) {
    params.push(likePattern(q));
    search = 'AND (artist ILIKE $2 OR name ILIKE $2 OR city ILIKE $2)';
  }

  const { rows } = await db.query(
    `SELECT concert_id, name, artist, genre,
            to_char(start_date, 'YYYY-MM-DD') AS start_date,
            to_char(start_local_time, 'HH24:MI') AS start_local_time,
            venue_name, city, latitude, longitude,
            price_min, price_max, currency, url, image_url
     FROM concerts
     WHERE start_date >= CURRENT_DATE
       AND latitude IS NOT NULL AND longitude IS NOT NULL
       ${search}
     ORDER BY start_date, start_local_time NULLS LAST
     LIMIT $1`,
    params
  );
  return rows;
}
