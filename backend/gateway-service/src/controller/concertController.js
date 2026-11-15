import { findUpcomingConcerts, findUpcomingGenres } from '../repository/concertRepository.js';
import { validateConcertFilters } from '../validation/concertValidation.js';

// pg devuelve NUMERIC como string (para no perder precisión); para precios basta con number.
const toNumberOrNull = (v) => (v === null || v === undefined ? null : Number(v));

// Fila de la BD -> JSON público (camelCase, sin columnas internas).
const publicConcert = (row) => ({
  id: row.concert_id,
  name: row.name,
  artist: row.artist,
  genre: row.genre,
  date: row.start_date,
  time: row.start_local_time,
  venue: row.venue_name,
  city: row.city,
  latitude: row.latitude,
  longitude: row.longitude,
  priceMin: toNumberOrNull(row.price_min),
  priceMax: toNumberOrNull(row.price_max),
  currency: row.currency?.trim() ?? null, // CHAR(3) puede venir con espacios
  url: row.url,
  imageUrl: row.image_url,
});

// GET /api/v1/concerts?q=&from=&to=&genre=&favorites=  (todos opcionales)
//   q: artista, concierto o ciudad · from/to: YYYY-MM-DD · favorites=true: solo mis favoritos
export const listConcerts = async (req, res) => {
  const { errors, value } = validateConcertFilters(req.query);
  if (errors.length) {
    return res.status(400).json({ error: errors[0], errors });
  }

  try {
    const { favoritesOnly, ...filters } = value;
    const rows = await findUpcomingConcerts({
      ...filters,
      favoritesOf: favoritesOnly ? req.user.userId : null, // usuario del token
    });
    return res.json({ concerts: rows.map(publicConcert) });
  } catch (error) {
    console.error('List concerts error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

// GET /api/v1/concerts/genres  → géneros disponibles para el filtro del mapa
export const listGenres = async (req, res) => {
  try {
    return res.json({ genres: await findUpcomingGenres() });
  } catch (error) {
    console.error('List genres error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
