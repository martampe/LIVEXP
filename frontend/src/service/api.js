import { API_BASE_URL } from '../config.js';
import { saveSession, getToken, endSession } from './session.js';

// Petición POST con JSON. Lanza un Error con el mensaje del backend si la respuesta no es 2xx.
async function postJson(path, body, fallbackError) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the server. Please try again later.');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || fallbackError);
  }
  return data;
}

export async function registerUser(name, email, password) {
  const data = await postJson('/auth/register', { name, email, password }, 'Sign up failed');
  saveSession(data, { remember: true }); // como hasta ahora: el registro deja la sesión guardada
  return data;
}

// remember = "Remember me": sesión larga y guardada aunque se cierre el navegador.
export async function loginUser(email, password, remember = false) {
  const data = await postJson('/auth/login', { email, password, remember }, 'Login failed');
  saveSession(data, { remember });
  return data;
}

// "Forgot password?": pide el email con el enlace para restablecer la contraseña.
// Devuelve el mensaje del backend (es el mismo exista o no la cuenta).
export async function requestPasswordReset(email) {
  const data = await postJson('/auth/forgot-password', { email }, 'Could not send the reset link');
  return data.message;
}

// Cambia la contraseña con el token del enlace del email.
export async function resetPassword(token, password) {
  const data = await postJson('/auth/reset-password', { token, password }, 'Could not reset your password');
  return data.message;
}

// Petición con sesión (token en la cabecera). Devuelve el JSON de la respuesta ({} si no trae
// cuerpo, como un 204). Lanza un Error con el mensaje del backend si la respuesta no es 2xx.
// body (opcional) se envía como JSON.
async function authRequest(method, path, fallbackError, body) {
  const headers = { Authorization: `Bearer ${getToken()}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the server. Please try again later.');
  }
  // 401/403: falta el token, es inválido o ha caducado -> de vuelta al login.
  if (response.status === 401 || response.status === 403) {
    endSession();
    throw new Error('Your session has expired. Please log in again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || fallbackError);
  return data;
}

const getJson = (path, fallbackError) => authRequest('GET', path, fallbackError);

// Próximos conciertos con coordenadas, para el mapa.
// q (opcional) busca por artista o ciudad. filters: { from, to, genre, favorites },
// todos opcionales; los vacíos no se envían.
export async function getConcerts(q = '', filters = {}) {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  for (const [key, value] of Object.entries(filters)) {
    if (value !== '' && value !== null && value !== undefined) params.set(key, value);
  }
  const query = params.size ? `?${params}` : '';
  const data = await getJson(`/concerts${query}`, 'Could not load concerts');
  return data.concerts;
}

// Géneros disponibles para el filtro del mapa.
export async function getGenres() {
  const data = await getJson('/concerts/genres', 'Could not load genres');
  return data.genres;
}

// Estadísticas hoteleras del INE de una ciudad: { city, place, source, months: [...] }.
// Lanza un Error si el INE no tiene la ciudad o el servicio no responde.
export async function getHotelStats(city) {
  return getJson(`/tourism?${new URLSearchParams({ city })}`, 'Could not load hotel statistics');
}

// Ids de los conciertos favoritos del usuario de la sesión.
export async function getFavorites() {
  const data = await getJson('/favorites', 'Could not load your favorites');
  return data.favorites;
}

// Marca (on = true) o quita (on = false) un concierto de favoritos.
export async function setFavorite(concertId, on) {
  const path = `/favorites/${encodeURIComponent(concertId)}`;
  await authRequest(on ? 'PUT' : 'DELETE', path, 'Could not update your favorites');
}

// Conciertos parecidos a los favoritos del usuario: { basedOn, concerts }.
// basedOn = 0 si no tiene favoritos (no hay con qué recomendar).
export async function getRecommendations() {
  return getJson('/recommendations', 'Could not load your recommendations');
}

// Chatbot de búsqueda. messages: conversación entera [{ role: 'user' | 'assistant', content }].
// Devuelve { reply, concerts } (concerts es null si el asistente no buscó en este turno).
export async function sendChatMessage(messages) {
  return authRequest('POST', '/chat', 'The assistant could not answer. Please try again.', { messages });
}
