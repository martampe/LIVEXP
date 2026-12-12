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
 * Filtros (todos opcionales):
 *  - q: texto en artista, nombre del concierto o ciudad
 *  - from / to: rango de fechas (YYYY-MM-DD, ambos incluidos)
 *  - genre: género exacto (sin distinguir mayúsculas)
 *  - favoritesOf: id de usuario -> solo sus conciertos favoritos
 * start_date y start_local_time se formatean en SQL para que pg no los convierta a Date de JS
 * (y no aparezcan desplazados por la zona horaria del servidor).
 */
export async function findUpcomingConcerts({ q, from, to, genre, favoritesOf } = {}) {
  const params = [MAP_LIMIT];
  const conditions = [];
  // Añade el valor como parámetro y devuelve su marcador ($2, $3...).
  const param = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  if (q) {
    const p = param(likePattern(q));
    conditions.push(`(artist ILIKE ${p} OR name ILIKE ${p} OR city ILIKE ${p})`);
  }
  if (from) conditions.push(`start_date >= ${param(from)}::date`);
  if (to) conditions.push(`start_date <= ${param(to)}::date`);
  if (genre) conditions.push(`LOWER(genre) = LOWER(${param(genre)})`);
  if (favoritesOf) {
    conditions.push(`concert_id IN (SELECT concert_id FROM user_favorites WHERE user_id = ${param(favoritesOf)})`);
  }

  const filters = conditions.map((c) => `AND ${c}`).join(' ');

  const { rows } = await db.query(
    `SELECT concert_id, name, artist, genre,
            to_char(start_date, 'YYYY-MM-DD') AS start_date,
            to_char(start_local_time, 'HH24:MI') AS start_local_time,
            venue_name, city, latitude, longitude,
            price_min, price_max, currency, url, image_url
     FROM concerts
     WHERE start_date >= CURRENT_DATE
       AND latitude IS NOT NULL AND longitude IS NOT NULL
       ${filters}
     ORDER BY start_date, start_local_time NULLS LAST
     LIMIT $1`,
    params
  );
  return rows;
}

/** Géneros de los próximos conciertos del mapa (para el desplegable de filtros), ordenados. */
export async function findUpcomingGenres() {
  const { rows } = await db.query(
    `SELECT DISTINCT genre
     FROM concerts
     WHERE start_date >= CURRENT_DATE
       AND latitude IS NOT NULL AND longitude IS NOT NULL
       AND genre IS NOT NULL
     ORDER BY genre`
  );
  return rows.map((r) => r.genre);
}
