// Sesión del usuario en el navegador: token JWT + datos públicos del usuario en localStorage.

const TOKEN_KEY = 'token';
const USER_KEY = 'user';

export function saveSession({ token, user }) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export const getToken = () => localStorage.getItem(TOKEN_KEY);

// Cierra la sesión y recarga la app en el login. Recargar deja el mapa, la lista y los filtros
// limpios para la siguiente sesión (los géneros, por ejemplo, se vuelven a pedir).
export function endSession() {
  clearSession();
  history.replaceState(null, '', '#/login');
  location.reload();
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}

// Lee la fecha de caducidad (exp, en segundos) del JWT. Solo se decodifica, no se verifica la
// firma: eso lo hace el backend. Aquí sirve para no dar por iniciada una sesión ya caducada.
function tokenExpiry(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload));
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** true si hay un token guardado y no ha caducado. Si caducó, borra la sesión. */
export function isLoggedIn() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return false;
  const expiry = tokenExpiry(token);
  if (expiry === null || expiry <= Date.now()) {
    clearSession();
    return false;
  }
  return true;
}
