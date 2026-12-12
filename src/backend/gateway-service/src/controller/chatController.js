import config from '../config.js';
import { validateChat } from '../validation/chatValidation.js';

// Tiempo máximo esperando al servicio de IA (puede hacer varias llamadas a Gemini y a la BD).
const AI_TIMEOUT_MS = 60_000;
const UNAVAILABLE = 'The assistant is not available right now. Please try again later.';

// POST /api/v1/chat -> reenvía la conversación al servicio de IA (POST /chat).
export const sendChatMessage = async (req, res) => {
  const { errors, value } = validateChat(req.body);
  if (errors.length) {
    return res.status(400).json({ error: errors[0] });
  }

  let response;
  try {
    response = await fetch(`${config.aiServiceUrl}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
  } catch (error) {
    console.error('AI service unreachable:', error.message);
    return res.status(503).json({ error: UNAVAILABLE });
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.reply !== 'string') {
    console.error('AI service error:', response.status, data);
    // El servicio de IA ya da un mensaje pensado para el usuario cuando falla Gemini (502).
    const message = response.status === 502 && typeof data?.detail === 'string' ? data.detail : UNAVAILABLE;
    return res.status(502).json({ error: message });
  }

  return res.json({ reply: data.reply, concerts: Array.isArray(data.concerts) ? data.concerts : null });
};
