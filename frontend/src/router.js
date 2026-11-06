// Router muy simple basado en el hash de la URL (#/login, #/register...).
// Cada ruta corresponde a un <section class="view" id="view-NOMBRE"> de index.html.
// Para añadir una vista nueva (p. ej. el mapa): crea <section id="view-map"> y añade 'map' aquí.
const ROUTES = ['login', 'register'];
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
