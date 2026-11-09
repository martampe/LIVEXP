import { findUpcomingConcerts } from '../repository/concertRepository.js';

const Q_MAX = 100;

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

// GET /api/v1/concerts?q=texto  (q opcional: artista, concierto o ciudad)
export const listConcerts = async (req, res) => {
  // ?q=a&q=b llega como array: solo aceptamos un string.
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length > Q_MAX) {
    return res.status(400).json({ error: `Search cannot exceed ${Q_MAX} characters` });
  }

  try {
    const rows = await findUpcomingConcerts({ q });
    return res.json({ concerts: rows.map(publicConcert) });
  } catch (error) {
    console.error('List concerts error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
