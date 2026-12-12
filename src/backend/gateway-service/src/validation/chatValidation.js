// Validación de POST /api/v1/chat: la conversación que manda el frontend.
// El servicio de IA vuelve a validar; aquí se dan mensajes de error claros y no se reenvía basura.

export const MAX_MESSAGES = 20;
export const USER_MESSAGE_MAX = 1000;
export const ASSISTANT_MESSAGE_MAX = 4000;

export function validateChat(body = {}) {
  const { messages } = body;
  if (!Array.isArray(messages) || messages.length === 0) {
    return { errors: ['"messages" must be a non-empty list'] };
  }
  if (messages.length > MAX_MESSAGES) {
    return { errors: ['The conversation is too long. Please start a new one.'] };
  }

  const clean = [];
  for (const message of messages) {
    const role = message?.role;
    const content = typeof message?.content === 'string' ? message.content.trim() : '';
    if (role !== 'user' && role !== 'assistant') return { errors: ['Invalid message role'] };
    if (!content) return { errors: ['Messages cannot be empty'] };
    const max = role === 'user' ? USER_MESSAGE_MAX : ASSISTANT_MESSAGE_MAX;
    if (content.length > max) return { errors: [`Messages cannot exceed ${max} characters`] };
    clean.push({ role, content });
  }
  if (clean.at(-1).role !== 'user') return { errors: ['The last message must be from the user'] };

  return { errors: [], value: { messages: clean } };
}
