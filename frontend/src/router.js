import { isLoggedIn } from './service/session.js';

// Router muy simple basado en el hash de la URL (#/login, #/register, #/map).
// Cada ruta corresponde a un <section class="view" id="view-NOMBRE"> de index.html.
// Para añadir una vista nueva: crea <section id="view-NOMBRE"> y añade 'NOMBRE' aquí.
const ROUTES = ['login', 'register', 'forgot', 'reset', 'map'];
// Vistas que exigen sesión iniciada; sin sesión se redirige al login.
const PROTECTED_ROUTES = ['map'];
// Vistas para quien no tiene sesión; con sesión se redirige al mapa.
const GUEST_ROUTES = ['login', 'register', 'forgot'];
// 'reset' (enlace del email para cambiar la contraseña) se abre con o sin sesión.

// La ruta puede llevar parámetros detrás de '?' (#/reset?token=...): no forman parte del nombre.
const requestedRoute = () => {
  const name = location.hash.replace(/^#\/?/, '').split('?')[0];
  return ROUTES.includes(name) ? name : null;
};

// Ruta que se muestra realmente, según la pedida y si hay sesión.
function resolveRoute() {
  const loggedIn = isLoggedIn();
  const route = requestedRoute() ?? (loggedIn ? 'map' : 'login');
  if (!loggedIn && PROTECTED_ROUTES.includes(route)) return 'login';
  if (loggedIn && GUEST_ROUTES.includes(route)) return 'map';
  return route;
}

function render({ moveFocus }) {
  const route = resolveRoute();
  // Si hubo redirección, se corrige la URL sin añadir una entrada al historial
  // (así "Atrás" no vuelve a la ruta que nos ha redirigido).
  if (requestedRoute() !== route) history.replaceState(null, '', `#/${route}`);

  document.querySelectorAll('.view').forEach((view) => {
    view.hidden = view.id !== `view-${route}`;
  });

  const active = document.getElementById(`view-${route}`);
  document.title = active.dataset.title || 'LIVEXP';
  document.body.dataset.route = route; // app.css lo usa para el diseño a pantalla completa del mapa

  // Avisamos a los componentes de que ha cambiado la vista (el mapa lo necesita, ver map.js).
  window.dispatchEvent(new CustomEvent('routechange', { detail: { route } }));

  // Accesibilidad: al cambiar de vista, el lector de pantalla anuncia el nuevo título.
  if (moveFocus) active.querySelector('h2')?.focus();
}

// Parámetros de la ruta actual (#/reset?token=abc -> URLSearchParams con token=abc).
export function routeParams() {
  return new URLSearchParams(location.hash.split('?')[1] ?? '');
}

export function navigate(route) {
  location.hash = `#/${route}`;
}

export function startRouter() {
  window.addEventListener('hashchange', () => render({ moveFocus: true }));
  render({ moveFocus: false });
}
