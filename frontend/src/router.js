// Router muy simple basado en el hash de la URL (#/login, #/register, #/map).
// Cada ruta corresponde a un <section class="view" id="view-NOMBRE"> de index.html.
// Para añadir una vista nueva: crea <section id="view-NOMBRE"> y añade 'NOMBRE' aquí.
const ROUTES = ['login', 'register', 'map'];
const DEFAULT_ROUTE = 'login';

const currentRoute = () => {
  const name = location.hash.replace(/^#\/?/, '');
  return ROUTES.includes(name) ? name : DEFAULT_ROUTE;
};

function render({ moveFocus }) {
  const route = currentRoute();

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

export function navigate(route) {
  location.hash = `#/${route}`;
}

export function startRouter() {
  window.addEventListener('hashchange', () => render({ moveFocus: true }));
  render({ moveFocus: false });
}
