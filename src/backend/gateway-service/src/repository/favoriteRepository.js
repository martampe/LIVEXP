import db from '../db/db.js';

/** Ids de los conciertos favoritos de un usuario (los más recientes primero). */
export async function findFavoriteIds(userId) {
  const { rows } = await db.query(
    'SELECT concert_id FROM user_favorites WHERE user_id = $1 ORDER BY created_at DESC',
    [userId]
  );
  return rows.map((r) => r.concert_id);
}

/** Añade un favorito. Si ya lo era no hace nada (se puede repetir sin error). */
export async function addFavorite(userId, concertId) {
  await db.query(
    `INSERT INTO user_favorites (user_id, concert_id)
     VALUES ($1, $2)
     ON CONFLICT (user_id, concert_id) DO NOTHING`,
    [userId, concertId]
  );
}

/** Quita un favorito. Si no lo era no hace nada. */
export async function removeFavorite(userId, concertId) {
  await db.query('DELETE FROM user_favorites WHERE user_id = $1 AND concert_id = $2', [userId, concertId]);
}
