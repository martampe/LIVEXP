import { endSession, getUser } from '../service/session.js';

// Botón de cerrar sesión de la cabecera del mapa.
export function setupLogoutButton() {
  const btn = document.getElementById('logout-btn');
  if (!btn) return;

  // Al entrar en el mapa, el botón dice quién tiene la sesión iniciada.
  window.addEventListener('routechange', ({ detail }) => {
    if (detail.route !== 'map') return;
    const name = getUser()?.name;
    const label = name ? `Log out (${name})` : 'Log out';
    btn.setAttribute('aria-label', label);
    btn.title = label;
  });

  // Borra la sesión y recarga en el login (el router ya no deja volver al mapa sin sesión).
  btn.addEventListener('click', endSession);
}
