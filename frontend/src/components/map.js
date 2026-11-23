import {
  getConcerts, getGenres, getFavorites, setFavorite, getHotelStats, getRecommendations,
} from '../service/api.js';

// Pantalla principal (#/map): mapa Leaflet + buscador + lista de resultados.
// Leaflet se carga como script global (window.L) desde index.html.

const START_VIEW = { center: [42.0, 0.5], zoom: 5 }; // España / Europa occidental

const PIN_SVG =
  '<svg viewBox="0 0 24 34" aria-hidden="true"><path d="M12 0C5.4 0 0 5.2 0 11.7 0 20 12 34 12 34s12-14 12-22.3C24 5.2 18.6 0 12 0z" fill="#e5199a"/><circle cx="12" cy="11.5" r="4.5" fill="#fff"/></svg>';

const STAR_SVG =
  '<svg class="concert__star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1C12.8 8 16 11.2 23 12 16 12.8 12.8 16 12 23 11.2 16 8 12.8 1 12 8 11.2 11.2 8 12 1z" fill="currentColor"/></svg>';

const HEART_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.7 4.5c2.2 0 3.6 1.2 4.4 2.5h1.8c.8-1.3 2.2-2.5 4.4-2.5 3.7 0 5.8 3.8 4.3 7.2C19.5 16.4 12 21 12 21z"/></svg>';

// Ids de los conciertos favoritos del usuario (se cargan al abrir el mapa).
const favoriteIds = new Set();

// Marca los corazones de la lista lateral: cada línea lleva en data-concert-ids los conciertos
// que representa, y su corazón se ve si alguno es favorito.
function refreshFavoriteMarks() {
  document.querySelectorAll('[data-concert-ids]').forEach((node) => {
    const ids = node.dataset.concertIds.split(' ');
    node.querySelector('.fav-mark').hidden = !ids.some((id) => favoriteIds.has(id));
  });
}

function favoriteMark() {
  const mark = el('span', 'fav-mark');
  mark.innerHTML = HEART_SVG; // SVG fijo nuestro, no datos de la API
  mark.hidden = true;
  return mark;
}

// Botón ♥ del popup para el concierto que devuelve getConcert() (cambia con el desplegable de fechas).
// Devuelve { node, update }: update() lo redibuja para el concierto actual.
function favoriteButton(getConcert, errorEl) {
  const btn = el('button', 'fav-btn');
  btn.type = 'button';
  btn.innerHTML = HEART_SVG; // SVG fijo nuestro, no datos de la API
  const text = el('span', 'fav-btn__text');
  btn.append(text);

  const update = () => {
    const c = getConcert();
    const on = favoriteIds.has(c.id);
    btn.setAttribute('aria-pressed', String(on));
    text.textContent = on ? 'Saved' : 'Save';
    btn.setAttribute('aria-label', `${on ? 'Remove from' : 'Add to'} favorites: ${concertTitle(c)}, ${formatDate(c.date, c.time)}`);
  };

  btn.addEventListener('click', async () => {
    const c = getConcert();
    const on = !favoriteIds.has(c.id);
    errorEl.textContent = '';
    btn.disabled = true;
    try {
      await setFavorite(c.id, on);
      if (on) favoriteIds.add(c.id);
      else favoriteIds.delete(c.id);
      refreshFavoriteMarks();
    } catch (err) {
      errorEl.textContent = err.message;
    } finally {
      btn.disabled = false;
      update();
    }
  });

  update();
  return { node: btn, update };
}

const dateFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const shortDateFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long' });
const monthYearFormat = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' });
const euroFormat = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

// Mapa base de OpenStreetMap (gratis y sin API key). En app.css se pasa a gris claro con un
// filtro, para que los pines rosas destaquen y no choque con los colores de la app.
// (CARTO Positron daría ese aspecto directamente, pero ahora exige API key.)
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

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

// Versión corta para la lista: "Sat 14 Nov" (con año solo si no es el actual).
function formatShortDate(date) {
  if (!date) return 'Date TBA';
  const [y, m, d] = date.split('-').map(Number);
  const text = shortDateFormat.format(new Date(y, m - 1, d));
  return y === new Date().getFullYear() ? text : `${text} ${y}`;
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

// Imagen del concierto. Si no hay o falla al cargar, se pone `fallback` en su lugar (o se oculta).
// loading="lazy": solo se descargan las imágenes que llegan a verse.
function concertImage(url, className, fallback) {
  const src = safeUrl(url);
  if (!src) return fallback?.() ?? null;
  const img = el('img', className);
  img.src = src;
  img.alt = ''; // decorativa: el nombre del concierto ya está en texto al lado
  img.loading = 'lazy';
  img.decoding = 'async';
  img.addEventListener('error', () => {
    const replacement = fallback?.();
    if (replacement) img.replaceWith(replacement);
    else img.remove();
  });
  return img;
}

function starIcon() {
  const wrap = el('span', 'concert__thumb concert__thumb--empty');
  wrap.innerHTML = STAR_SVG; // SVG fijo nuestro, no datos de la API
  return wrap;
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

// Estadísticas hoteleras del INE por ciudad. Se pide cada ciudad una sola vez (se guarda la
// promesa): abrir otro popup de la misma ciudad no vuelve a llamar a la API.
// Si falla (el INE no tiene la ciudad, servicio caído...) no se muestra nada y se olvida el
// intento, para volver a probar al abrir otro popup.
const hotelStatsByCity = new Map();
function hotelStatsFor(city) {
  if (!hotelStatsByCity.has(city)) {
    const request = getHotelStats(city).catch(() => {
      hotelStatsByCity.delete(city);
      return null;
    });
    hotelStatsByCity.set(city, request);
  }
  return hotelStatsByCity.get(city);
}

// Datos del mes del concierto. El INE publica con ~2 meses de retraso: para un concierto en marzo
// se usa el último marzo publicado (los 12 meses que llegan son 12 meses distintos).
function hotelMonthFor(stats, date) {
  if (!stats || !date) return null;
  const month = Number(date.split('-')[1]);
  return stats.months.find((m) => m.month === month) ?? null;
}

// "~100 € a night · 56 % of beds taken (67 % at weekends)". null si el INE no da ni precio ni ocupación.
function hotelSummary({ adr, occupancy, weekendOccupancy }) {
  const parts = [];
  if (adr !== null) parts.push(`~${euroFormat.format(adr)} a night`);
  if (occupancy !== null) {
    const weekend = weekendOccupancy !== null ? ` (${Math.round(weekendOccupancy)} % at weekends)` : '';
    parts.push(`${Math.round(occupancy)} % of beds taken${weekend}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

// Bloque "Hotels in March" del popup. Devuelve { node, update }: update(concierto) lo rellena
// para la fecha elegida (cambia con el desplegable de fechas).
function hotelStatsBox() {
  const box = el('div', 'popup__hotels');
  const title = el('span', 'popup__hotels-title');
  const summary = el('span');
  const source = el('span', 'popup__hotels-source');
  box.append(title, summary, source);
  box.hidden = true;

  let shown = null; // concierto que se está mostrando (para ignorar respuestas que llegan tarde)
  const update = async (c) => {
    shown = c;
    box.hidden = true;
    const stats = c.city ? await hotelStatsFor(c.city) : null;
    if (shown !== c) return; // mientras tanto se eligió otra fecha
    const data = hotelMonthFor(stats, c.date);
    const text = data && hotelSummary(data);
    if (!text) return;
    title.textContent = `Hotels in ${monthFormat.format(new Date(2000, data.month - 1, 1))}`;
    summary.textContent = text;
    source.textContent = `Average for ${monthYearFormat.format(new Date(data.year, data.month - 1, 1))} · Source: INE`;
    box.hidden = false;
  };
  return { node: box, update };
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
    const image = concertImage(first.imageUrl, 'popup__img');
    if (image) item.append(image);
    item.append(el('strong', 'popup__name', concertTitle(first)));
    if (first.artist && first.name !== first.artist) item.append(el('div', null, first.name));

    const priceEl = el('div', 'popup__price');
    const link = ticketsLink(first.url);
    const errorEl = el('p', 'popup__error');
    errorEl.setAttribute('role', 'alert');
    let current = first;
    const fav = favoriteButton(() => current, errorEl);
    const hotels = hotelStatsBox();
    const showDetails = (c) => {
      current = c;
      fav.update();
      hotels.update(c);
      errorEl.textContent = '';
      priceEl.textContent = formatPrice(c) ?? '';
      priceEl.hidden = !priceEl.textContent;
      const safe = safeUrl(c.url);
      link.hidden = !safe;
      if (safe) link.href = safe;
    };

    if (artistConcerts.length === 1) {
      item.append(el('div', 'popup__date', formatDate(first.date, first.time)));
    } else {
      const select = el('select', 'popup__dates');
      select.setAttribute('aria-label', `Choose a date for ${concertTitle(first)}`);
      for (const c of artistConcerts) select.append(new Option(formatDate(c.date, c.time), c.id));
      if (artistConcerts.some((c) => c.id === selectedId)) select.value = selectedId;
      select.addEventListener('change', () => showDetails(artistConcerts.find((c) => c.id === select.value)));
      item.append(select);
    }

    showDetails(artistConcerts.find((c) => c.id === selectedId) ?? first);
    const actions = el('div', 'popup__actions');
    actions.append(link, fav.node);
    item.append(priceEl, actions, errorEl, hotels.node);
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

// Botón de la lista: miniatura (o estrella si no hay imagen), nombre, lugar y fecha(s).
// ids: conciertos que representa (para el corazón de favoritos, ver refreshFavoriteMarks).
function concertButton({ title, place, meta, imageUrl, ids }) {
  const btn = el('button', 'concert');
  btn.type = 'button';
  btn.dataset.concertIds = ids.join(' ');
  const name = el('span', 'concert__name', title);
  name.append(favoriteMark());
  btn.append(
    concertImage(imageUrl, 'concert__thumb', starIcon),
    name,
    el('span', 'concert__place', place),
    el('span', 'concert__meta', meta),
  );
  return btn;
}

// Artista con una sola fecha: al pulsar, el mapa va a su recinto (goTo).
function singleItem(c, goTo) {
  const btn = concertButton({
    title: concertTitle(c),
    place: [c.venue, c.city].filter(Boolean).join(', '),
    meta: [formatShortDate(c.date), formatPrice(c)].filter(Boolean).join(' · '),
    imageUrl: c.imageUrl,
    ids: [c.id],
  });
  btn.addEventListener('click', () => goTo(c));
  return btn;
}

// Artista con varias fechas: el botón despliega la lista de fechas; cada fecha lleva a su recinto.
function multiDateItem(concerts, goTo) {
  const btn = concertButton({
    title: concertTitle(concerts[0]),
    place: placesLabel(concerts),
    meta: `${concerts.length} dates · from ${formatShortDate(concerts[0].date)}`,
    imageUrl: concerts[0].imageUrl,
    ids: concerts.map((c) => c.id),
  });
  btn.setAttribute('aria-expanded', 'false');

  const dates = el('ul', 'concert-dates');
  dates.hidden = true;
  for (const c of concerts) {
    const dateBtn = el('button', 'concert-dates__btn');
    dateBtn.type = 'button';
    dateBtn.dataset.concertIds = c.id;
    const date = el('span', 'concert-dates__date', formatDate(c.date, c.time));
    date.append(favoriteMark());
    dateBtn.append(
      date,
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
  const filtersBtn = document.getElementById('filters-btn');
  const filtersForm = document.getElementById('filters-form');
  const filtersBadge = document.getElementById('filters-badge');
  const filtersMessage = document.getElementById('filters-message');
  const genreSelect = document.getElementById('filter-genre');

  let map = null;
  let markers = null;
  let pinIcon = null;
  let requestId = 0; // para ignorar respuestas de búsquedas anteriores que lleguen tarde
  let filters = {}; // filtros aplicados (los del panel solo cuentan al pulsar "Apply")

  function showMessage(text) {
    list.replaceChildren(el('li', 'results__empty', text));
  }

  function render(concerts) {
    list.replaceChildren();
    markers.clearLayers();

    if (concerts.length === 0) {
      if (filters.favorites) {
        showMessage('No favorite concerts here yet. Open a concert on the map and press Save to add it.');
        return;
      }
      showMessage(Object.keys(filters).length
        ? 'No concerts found. Try another search or change the filters.'
        : 'No concerts found. Try another artist or city.');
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
        .bindPopup((m) => venuePopup(venueConcerts, m.options.selectedId), { minWidth: 240, maxWidth: 280 })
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
    refreshFavoriteMarks();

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

  const resultsTitle = document.getElementById('results-title');
  const RESULTS_TITLE = resultsTitle.textContent;

  async function runSearch(query) {
    resultsTitle.textContent = RESULTS_TITLE;
    const id = ++requestId;
    try {
      const concerts = await getConcerts(query, filters);
      if (id === requestId) render(concerts);
    } catch (err) {
      if (id === requestId) showMessage(err.message || 'Could not load concerts. Please try again.');
    }
  }

  function initMap() {
    // El mapa se crea una sola vez: el zoom y la posición se mantienen entre búsquedas.
    map = L.map('map', { zoomControl: true }).setView(START_VIEW.center, START_VIEW.zoom);
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION }).addTo(map);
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

  // ---- Filtros ----

  function toggleFilters(open = filtersForm.hidden) {
    filtersForm.hidden = !open;
    filtersBtn.setAttribute('aria-expanded', String(open));
    if (open) filtersForm.querySelector('input, select')?.focus();
  }

  // Lee el panel: solo los campos rellenos. Devuelve { value } o { error } (mismas reglas que el backend).
  function readFilters() {
    const data = Object.fromEntries(
      [...new FormData(filtersForm)].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v !== ''),
    );
    if (data.from && data.to && data.from > data.to) return { error: '"From" must be before "To".' };
    return { value: data };
  }

  // Número de filtros activos sobre el botón (el rango de fechas cuenta como uno).
  function updateBadge() {
    const count = [
      filters.from || filters.to,
      filters.genre,
      filters.favorites,
    ].filter(Boolean).length;
    filtersBadge.textContent = count || '';
    filtersBadge.hidden = !count;
    filtersBtn.setAttribute('aria-label', count ? `Filters (${count} active)` : 'Filters');
  }

  function applyFilters(next) {
    filters = next;
    filtersMessage.textContent = '';
    updateBadge();
    if (map) runSearch(input.value);
  }

  filtersBtn.addEventListener('click', () => toggleFilters());

  filtersForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const { value, error } = readFilters();
    if (error) {
      filtersMessage.textContent = error;
      return;
    }
    applyFilters(value);
  });

  document.getElementById('filters-clear').addEventListener('click', () => {
    filtersForm.reset();
    applyFilters({});
  });

  // Escape cierra el panel y devuelve el foco al botón.
  filtersForm.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    toggleFilters(false);
    filtersBtn.focus();
  });

  // No tiene sentido buscar conciertos pasados: el calendario empieza hoy.
  function setMinDates() {
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((n) => String(n).padStart(2, '0')).join('-');
    filtersForm.querySelectorAll('input[type="date"]').forEach((i) => { i.min = today; });
  }

  // Si no se pueden cargar los géneros, el desplegable se queda solo con "All genres".
  async function loadGenres() {
    try {
      for (const genre of await getGenres()) genreSelect.append(new Option(genre, genre));
    } catch {
      /* el resto de filtros sigue funcionando */
    }
  }

  // Si no se pueden cargar, el mapa funciona igual (sin corazones marcados).
  async function loadFavorites() {
    try {
      for (const id of await getFavorites()) favoriteIds.add(id);
      refreshFavoriteMarks();
    } catch {
      /* el resto del mapa sigue funcionando */
    }
  }

  // ---- Recomendaciones según los favoritos (búsqueda vectorial en el servicio de IA) ----

  function showEmpty(text) {
    markers.clearLayers();
    showMessage(text);
  }

  async function showRecommendations() {
    if (!map) return;
    const id = ++requestId; // una búsqueda anterior que llegue tarde no debe pisar estos resultados
    resultsTitle.textContent = 'Recommended for you';
    showMessage('Looking for concerts you may like…');
    try {
      const { basedOn, concerts } = await getRecommendations();
      if (id !== requestId) return;
      if (basedOn === 0) {
        showEmpty('Save some concerts as favorites and we will recommend similar ones.');
      } else if (concerts.length === 0) {
        showEmpty('No new concerts similar to your favorites right now.');
      } else {
        render(concerts);
      }
    } catch (err) {
      if (id === requestId) showMessage(err.message || 'Could not load your recommendations.');
    }
  }

  document.getElementById('recommend-btn').addEventListener('click', showRecommendations);

  // Conciertos que ha encontrado el chatbot (components/chat.js): se pintan en el mapa y la lista.
  window.addEventListener('showconcerts', ({ detail }) => {
    if (!map) return;
    ++requestId; // una búsqueda normal que llegue tarde no debe pisar estos resultados
    resultsTitle.textContent = 'Found by the assistant';
    render(detail.concerts);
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
    setMinDates();
    loadGenres();
    loadFavorites();
    runSearch('');
  });
}
