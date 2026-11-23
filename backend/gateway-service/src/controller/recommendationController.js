import config from '../config.js';

// Es una consulta a la BD (sin llamadas a Gemini): responde enseguida.
const AI_TIMEOUT_MS = 10_000;
const UNAVAILABLE = 'Recommendations are not available right now.';

// GET /api/v1/recommendations -> reenvía al servicio de IA (GET /recommendations?user_id=).
// El usuario sale del token, nunca de la petición: nadie puede ver las recomendaciones de otro.
export const getRecommendations = async (req, res) => {
  let response;
  try {
    const params = new URLSearchParams({ user_id: req.user.userId });
    response = await fetch(`${config.aiServiceUrl}/recommendations?${params}`, {
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
  } catch (error) {
    console.error('AI service unreachable:', error.message);
    return res.status(503).json({ error: UNAVAILABLE });
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(data?.concerts) || typeof data?.basedOn !== 'number') {
    console.error('AI service error:', response.status, data);
    return res.status(502).json({ error: UNAVAILABLE });
  }

  return res.json({ basedOn: data.basedOn, concerts: data.concerts });
};
