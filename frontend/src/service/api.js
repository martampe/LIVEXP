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

// Próximos conciertos con coordenadas, para el mapa. q (opcional) busca por artista o ciudad.
export async function getConcerts(q = '') {
  const query = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/concerts${query}`);
  } catch {
    throw new Error('Cannot reach the server. Please try again later.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not load concerts');
  return data.concerts;
}
