import { sendChatMessage } from '../service/api.js';

// Máximo de mensajes que se envían (el backend acepta 20): de los más antiguos se prescinde.
const MAX_MESSAGES = 20;
const WELCOME =
  'Hi! Tell me what you feel like and I\'ll find concerts for you. ' +
  'For example: "rock concerts in Bilbao this month" or "is Rosalía playing anywhere?".';

// Chatbot de búsqueda de conciertos (panel sobre el mapa). Los conciertos que encuentra se
// envían al mapa con el evento 'showconcerts' (ver map.js).
export function setupChat() {
  const panel = document.getElementById('chat-panel');
  if (!panel) return;

  const toggleBtn = document.getElementById('chat-toggle');
  const closeBtn = document.getElementById('chat-close');
  const resetBtn = document.getElementById('chat-reset');
  const list = document.getElementById('chat-messages');
  const form = document.getElementById('chat-form');
  const input = document.getElementById('chat-input');
  const sendBtn = form.querySelector('button[type="submit"]');

  let messages = []; // conversación: { role: 'user' | 'assistant', content }
  let conversationId = 0; // para ignorar respuestas de una conversación ya reiniciada

  function addBubble(text, kind) {
    const li = document.createElement('li');
    li.className = `chat__msg chat__msg--${kind}`;
    li.textContent = text; // textContent: nunca se interpreta como HTML
    list.append(li);
    list.scrollTop = list.scrollHeight;
    return li;
  }

  function reset() {
    conversationId++;
    messages = [];
    list.replaceChildren();
    addBubble(WELCOME, 'assistant');
    sendBtn.disabled = false;
  }

  function open(isOpen) {
    panel.hidden = !isOpen;
    toggleBtn.hidden = isOpen;
    toggleBtn.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) input.focus();
    else toggleBtn.focus();
  }

  toggleBtn.addEventListener('click', () => open(true));
  closeBtn.addEventListener('click', () => open(false));
  resetBtn.addEventListener('click', () => {
    reset();
    input.focus();
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') open(false);
  });

  // Enter envía; Mayús+Enter hace salto de línea.
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || sendBtn.disabled) return;

    const id = conversationId;
    messages.push({ role: 'user', content: text });
    addBubble(text, 'user');
    input.value = '';
    sendBtn.disabled = true;
    const pending = addBubble('Searching…', 'assistant chat__msg--pending');

    try {
      const { reply, concerts } = await sendChatMessage(messages.slice(-MAX_MESSAGES));
      if (id !== conversationId) return;
      pending.remove();
      messages.push({ role: 'assistant', content: reply });
      addBubble(reply, 'assistant');
      if (concerts) window.dispatchEvent(new CustomEvent('showconcerts', { detail: { concerts } }));
    } catch (err) {
      if (id !== conversationId) return;
      pending.remove();
      messages.pop(); // la pregunta sin respuesta no se queda en la conversación
      addBubble(err.message, 'error');
      input.value = text; // para poder reintentar sin volver a escribir
    } finally {
      if (id === conversationId) {
        sendBtn.disabled = false;
        input.focus();
      }
    }
  });

  reset();
}
