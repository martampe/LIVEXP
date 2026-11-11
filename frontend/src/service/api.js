const API_BASE_URL = 'http://localhost:3000/api/v1';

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

// Guarda token y usuario en localStorage para mantener la sesión activa
function saveSession({ token, user }) {
  localStorage.setItem('token', token);
  localStorage.setItem('user', JSON.stringify(user));
}

export async function registerUser(name, email, password) {
  const data = await postJson('/auth/register', { name, email, password }, 'Sign up failed');
  saveSession(data);
  return data;
}

export async function loginUser(email, password) {
  const data = await postJson('/auth/login', { email, password }, 'Login failed');
  saveSession(data);
  return data;
}

// GET que devuelve JSON. Lanza un Error con el mensaje del backend si la respuesta no es 2xx.
async function getJson(path, fallbackError) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`);
  } catch {
    throw new Error('Cannot reach the server. Please try again later.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || fallbackError);
  return data;
}

// Próximos conciertos con coordenadas, para el mapa.
// q (opcional) busca por artista o ciudad. filters: { from, to, genre },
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
