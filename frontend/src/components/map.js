import { getConcerts } from '../service/api.js';

// Pantalla principal (#/map): mapa Leaflet + buscador + lista de resultados.
// Leaflet se carga como script global (window.L) desde index.html.

const START_VIEW = { center: [42.0, 0.5], zoom: 5 }; // España / Europa occidental

const PIN_SVG =
  '<svg viewBox="0 0 24 34" aria-hidden="true"><path d="M12 0C5.4 0 0 5.2 0 11.7 0 20 12 34 12 34s12-14 12-22.3C24 5.2 18.6 0 12 0z" fill="#e5199a"/><circle cx="12" cy="11.5" r="4.5" fill="#fff"/></svg>';

const STAR_SVG =
  '<svg class="concert__star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1C12.8 8 16 11.2 23 12 16 12.8 12.8 16 12 23 11.2 16 8 12.8 1 12 8 11.2 11.2 8 12 1z" fill="currentColor"/></svg>';

const dateFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// Crea un elemento con texto. Los datos de la API se insertan siempre con textContent
// (nunca innerHTML) para que un nombre con "<script>" se muestre como texto.
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

const concertTitle = (c) => c.artist || c.name;

// null si no hay precio (Ticketmaster casi nunca lo da para España): entonces no se muestra nada.
function formatPrice({ priceMin: min, priceMax: max, currency }) {
  if (min === null && max === null) return null;
  const fmt = (n) => {
    try {
      return new Intl.NumberFormat('es-ES', { style: 'currency', currency: currency || 'EUR', maximumFractionDigits: 2 }).format(n);
    } catch {
      return `${n} ${currency ?? ''}`.trim(); // código de moneda raro
    }
  };
  if (min === null || max === null || min === max) return fmt(min ?? max);
  return `${fmt(min)} - ${fmt(max)}`;
}

// "2026-12-12" se parte a mano para crear la fecha en hora local
// (new Date("2026-12-12") la toma como UTC y podría mostrar el día anterior).
function formatDate(date, time) {
  if (!date) return 'Date TBA';
  const [y, m, d] = date.split('-').map(Number);
  const text = dateFormat.format(new Date(y, m - 1, d));
  return time ? `${text} · ${time}` : text;
}

// Solo enlaces http(s): evita URLs "javascript:" aunque vinieran de la BD.
function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

function ticketsLink(url) {
  const link = el('a', 'popup__link', 'Tickets');
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const safe = safeUrl(url);
  if (safe) link.href = safe;
  link.hidden = !safe;
  return link;
}

// Popup de un recinto: una entrada por artista. Si tiene varias fechas aquí, un desplegable
// permite elegir el día, y el enlace "Tickets" (y el precio) cambian a los de esa fecha.
// selectedId: concierto a mostrar ya elegido (cuando se llega desde la lista lateral).
function venuePopup(concerts, selectedId) {
  const box = el('div');
  box.append(el('p', 'popup__venue', [concerts[0].venue, concerts[0].city].filter(Boolean).join(', ')));

  const list = el('ul', 'popup__list');
  for (const artistConcerts of groupByArtist(concerts)) {
    const first = artistConcerts[0];
    const item = el('li');
    item.append(el('strong', null, concertTitle(first)));
    if (first.artist && first.name !== first.artist) item.append(el('div', null, first.name));

    const priceEl = el('div');
    const link = ticketsLink(first.url);
    const showDetails = (c) => {
      priceEl.textContent = formatPrice(c) ?? '';
      priceEl.hidden = !priceEl.textContent;
      const safe = safeUrl(c.url);
      link.hidden = !safe;
      if (safe) link.href = safe;
    };

    if (artistConcerts.length === 1) {
      item.append(el('div', null, formatDate(first.date, first.time)));
    } else {
      const select = el('select', 'popup__dates');
      select.setAttribute('aria-label', `Choose a date for ${concertTitle(first)}`);
      for (const c of artistConcerts) select.append(new Option(formatDate(c.date, c.time), c.id));
      if (artistConcerts.some((c) => c.id === selectedId)) select.value = selectedId;
      select.addEventListener('change', () => showDetails(artistConcerts.find((c) => c.id === select.value)));
      item.append(select);
    }

    const current = artistConcerts.find((c) => c.id === selectedId) ?? first;
    showDetails(current);
    item.append(priceEl, link);
    list.append(item);
  }
  box.append(list);
  return box;
}

// Un grupo por recinto (mismas coordenadas), manteniendo el orden por fecha.
function groupByVenue(concerts) {
  const groups = new Map();
  for (const c of concerts) {
    if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) continue;
    const key = `${c.latitude},${c.longitude}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  return groups;
}

// Burbuja rosa con el nº de conciertos de un grupo de pines; más grande cuantos más tenga.
// Cada pin es un recinto, así que sumamos sus conciertos (no contamos pines).
function clusterIcon(cluster) {
  const count = cluster.getAllChildMarkers().reduce((sum, m) => sum + (m.options.concertCount ?? 1), 0);
  const size = count < 10 ? 34 : count < 100 ? 42 : 50;
  return L.divIcon({
    className: 'cluster',
    html: `<span>${count}</span>`, // número calculado por nosotros, no datos de la API
    iconSize: [size, size],
  });
}

// Grupo de pines: con Leaflet.markercluster los cercanos se agrupan en burbujas. Si el plugin no
// hubiera cargado, se usa un grupo normal: el mapa sigue funcionando sin agrupar.
function createMarkerGroup() {
  if (typeof L.markerClusterGroup !== 'function') return L.layerGroup();
  return L.markerClusterGroup({
    iconCreateFunction: clusterIcon,
    showCoverageOnHover: false,
    maxClusterRadius: 50,
  });
}

// Agrupa por artista (sin distinguir mayúsculas), en el orden de su primera fecha.
function groupByArtist(concerts) {
  const groups = new Map();
  for (const c of concerts) {
    const key = concertTitle(c).trim().toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  return [...groups.values()];
}

// "Sala Azkena" si todas las fechas son en el mismo recinto; si no, las ciudades ("Madrid, Barcelona +1").
function placesLabel(concerts) {
  const venues = new Set(concerts.map((c) => c.venue || c.city));
  if (venues.size === 1) return [...venues][0];
  const cities = [...new Set(concerts.map((c) => c.city).filter(Boolean))];
  if (cities.length <= 2) return cities.join(', ');
  return `${cities.slice(0, 2).join(', ')} +${cities.length - 2}`;
}

// Botón con el formato de la lista: estrella, nombre, lugar y un texto a la derecha (precio o nº de fechas).
function concertButton(title, place, right) {
  const btn = el('button', 'concert');
  btn.type = 'button';
  btn.insertAdjacentHTML('afterbegin', STAR_SVG); // SVG fijo nuestro, no datos de la API
  btn.append(el('span', 'concert__name', title), el('span', 'concert__place', place));
  if (right) btn.append(el('span', 'concert__price', right));
  return btn;
}

// Artista con una sola fecha: al pulsar, el mapa va a su recinto (goTo).
function singleItem(c, goTo) {
  const btn = concertButton(concertTitle(c), c.venue || c.city, formatPrice(c));
  btn.addEventListener('click', () => goTo(c));
  return btn;
}

// Artista con varias fechas: el botón despliega la lista de fechas; cada fecha lleva a su recinto.
function multiDateItem(concerts, goTo) {
  const btn = concertButton(concertTitle(concerts[0]), placesLabel(concerts), `${concerts.length} dates`);
  btn.setAttribute('aria-expanded', 'false');

  const dates = el('ul', 'concert-dates');
  dates.hidden = true;
  for (const c of concerts) {
    const dateBtn = el('button', 'concert-dates__btn');
    dateBtn.type = 'button';
    dateBtn.append(
      el('span', 'concert-dates__date', formatDate(c.date, c.time)),
      el('span', 'concert-dates__place', [c.venue, c.city].filter(Boolean).join(', ')),
    );
    dateBtn.addEventListener('click', () => goTo(c));
    const li = el('li');
    li.append(dateBtn);
    dates.append(li);
  }

  btn.addEventListener('click', () => {
    const open = dates.hidden;
    dates.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  });
  return [btn, dates];
}

export function setupMapView() {
  const form = document.getElementById('search-form');
  if (!form) return;

  const input = document.getElementById('search-input');
  const list = document.getElementById('results-list');

  let map = null;
  let markers = null;
  let pinIcon = null;
  let requestId = 0; // para ignorar respuestas de búsquedas anteriores que lleguen tarde

  function showMessage(text) {
    list.replaceChildren(el('li', 'results__empty', text));
  }

  function render(concerts) {
    list.replaceChildren();
    markers.clearLayers();

    if (concerts.length === 0) {
      showMessage('No concerts found. Try another artist or city.');
      return;
    }

    // Un pin por recinto: si no, los conciertos del mismo sitio quedarían apilados.
    const venueMarkers = new Map();
    for (const [key, venueConcerts] of groupByVenue(concerts)) {
      const { latitude, longitude, venue } = venueConcerts[0];
      const marker = L.marker([latitude, longitude], {
        icon: pinIcon,
        title: venue || concertTitle(venueConcerts[0]),
        concertCount: venueConcerts.length, // para el número de las burbujas (clusterIcon)
      })
        // Se construye cada vez que se abre, para respetar la fecha elegida en la lista (selectedId).
        .bindPopup((m) => venuePopup(venueConcerts, m.options.selectedId), { maxWidth: 280 })
        // Al cerrar se olvida la fecha elegida: si luego se pulsa el pin, sale la primera.
        .on('popupclose', (e) => { e.target.options.selectedId = undefined; })
        .addTo(markers);
      venueMarkers.set(key, marker);
    }

    // Lleva el mapa al pin del recinto de un concierto (abriendo su burbuja si hace falta).
    const goTo = (c) => {
      const marker = venueMarkers.get(`${c.latitude},${c.longitude}`);
      if (!marker) return;
      marker.closePopup(); // si ya estaba abierto, se cierra para que se redibuje con la nueva fecha
      marker.options.selectedId = c.id; // el popup abrirá con esta fecha elegida
      showOnMap(marker);
    };

    // Una línea por artista: si tiene varias fechas, al pulsarla se despliegan para elegir día.
    for (const artistConcerts of groupByArtist(concerts)) {
      const li = el('li');
      if (artistConcerts.length === 1) {
        li.append(singleItem(artistConcerts[0], goTo));
      } else {
        li.append(...multiDateItem(artistConcerts, goTo));
      }
      list.append(li);
    }

    if (venueMarkers.size) {
      const bounds = [...venueMarkers.values()].map((m) => m.getLatLng());
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 13 });
    }
  }

  function showOnMap(marker) {
    if (markers.zoomToShowLayer) {
      markers.zoomToShowLayer(marker, () => marker.openPopup());
    } else {
      map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 13));
      marker.openPopup();
    }
  }

  async function runSearch(query) {
    const id = ++requestId;
    try {
      const concerts = await getConcerts(query);
      if (id === requestId) render(concerts);
    } catch (err) {
      if (id === requestId) showMessage(err.message || 'Could not load concerts. Please try again.');
    }
  }

  function initMap() {
    // El mapa se crea una sola vez: el zoom y la posición se mantienen entre búsquedas.
    map = L.map('map', { zoomControl: true }).setView(START_VIEW.center, START_VIEW.zoom);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    markers = createMarkerGroup().addTo(map);
    pinIcon = L.divIcon({
      className: 'pin',
      html: PIN_SVG,
      iconSize: [22, 30],
      iconAnchor: [11, 30],
      popupAnchor: [0, -28],
    });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (map) runSearch(input.value);
  });

  document.getElementById('filters-btn').addEventListener('click', () => {
    // TODO: abrir el panel de filtros (rango de fechas, rango de precios)
  });

  // El mapa se crea la primera vez que se muestra la vista: Leaflet necesita que el
  // contenedor tenga tamaño, y mientras la vista tiene "hidden" mide 0×0.
  window.addEventListener('routechange', ({ detail }) => {
    if (detail.route !== 'map') return;
    if (map) {
      map.invalidateSize(); // la vista se ocultó y volvió a mostrarse: recalcula el tamaño
      return;
    }
    if (typeof L === 'undefined') {
      showMessage('The map could not be loaded. Check your connection and reload the page.');
      return;
    }
    initMap();
    runSearch('');
  });
}
