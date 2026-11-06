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
