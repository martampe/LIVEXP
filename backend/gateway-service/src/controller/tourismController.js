import config from '../config.js';

// Los datos vienen de una caché en la BD: el servicio de estadísticas responde enseguida.
const STATS_TIMEOUT_MS = 10_000;
const CITY_MAX = 100;
const UNAVAILABLE = 'Hotel statistics are not available right now.';

// GET /api/v1/tourism?city=Bilbao -> reenvía al servicio de estadísticas (GET /tourism?city=).
// La ciudad va como parámetro y no en la ruta porque hay nombres con barra: "Pamplona/Iruña".
export const getTourismStats = async (req, res) => {
  const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
  if (!city) return res.status(400).json({ error: '"city" is required' });
  if (city.length > CITY_MAX) return res.status(400).json({ error: `City cannot exceed ${CITY_MAX} characters` });

  let response;
  try {
    response = await fetch(`${config.statsServiceUrl}/tourism?${new URLSearchParams({ city })}`, {
      signal: AbortSignal.timeout(STATS_TIMEOUT_MS),
    });
  } catch (error) {
    console.error('Statistics service unreachable:', error.message);
    return res.status(503).json({ error: UNAVAILABLE });
  }

  const data = await response.json().catch(() => null);
  if (response.status === 404) {
    return res.status(404).json({ error: data?.detail ?? `No hotel statistics for ${city}` });
  }
  if (!response.ok || !Array.isArray(data?.months)) {
    console.error('Statistics service error:', response.status, data);
    return res.status(502).json({ error: UNAVAILABLE });
  }

  return res.json({ city: data.city, place: data.place, source: data.source, months: data.months });
};
