// Convierte un evento de Ticketmaster en una fila de la tabla concerts.
// Es una función pura (sin red ni BD) para poder testearla fácilmente.

const toNumber = (value) => {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
};

// Ticketmaster usa "Undefined" cuando no sabe el género.
const cleanName = (value) => (value && value !== 'Undefined' ? value : null);

// Imagen 16:9 (la que mejor queda en tarjetas) de al menos 640 px de ancho, la más pequeña que
// cumpla: la original de Ticketmaster pesa ~400 KB y en la lista se muestran decenas a la vez.
const IMAGE_MIN_WIDTH = 640;

function pickImage(images = []) {
  const candidates = images.filter((img) => img.ratio === '16_9');
  const pool = candidates.length ? candidates : images;
  const width = (img) => img.width ?? 0;
  const bigEnough = pool.filter((img) => width(img) >= IMAGE_MIN_WIDTH);
  const best = bigEnough.length
    ? bigEnough.reduce((a, b) => (width(b) < width(a) ? b : a))
    : pool.reduce((a, b) => (width(b) > width(a) ? b : a), pool[0]); // todas pequeñas: la mayor
  return best?.url ?? null;
}

export function mapTicketmasterEvent(event) {
  const venue = event._embedded?.venues?.[0] ?? {};
  const attraction = event._embedded?.attractions?.[0];
  const classification = event.classifications?.find((c) => c.primary) ?? event.classifications?.[0];
  const price = event.priceRanges?.[0];
  const start = event.dates?.start ?? {};

  return {
    source: 'ticketmaster',
    external_id: event.id,
    name: event.name,
    artist: attraction?.name ?? null,
    genre: cleanName(classification?.genre?.name),
    subgenre: cleanName(classification?.subGenre?.name),
    start_date: start.localDate ?? null,
    start_local_time: start.localTime ?? null,
    start_datetime: start.dateTime ?? null,
    status: event.dates?.status?.code ?? null,
    venue_name: venue.name ?? null,
    address: venue.address?.line1 ?? null,
    city: venue.city?.name ?? null,
    country_code: venue.country?.countryCode ?? null,
    latitude: toNumber(venue.location?.latitude),
    longitude: toNumber(venue.location?.longitude),
    price_min: toNumber(price?.min),
    price_max: toNumber(price?.max),
    currency: price?.currency ?? null,
    url: event.url ?? null,
    image_url: pickImage(event.images),
  };
}

// Recintos que no queremos en el mapa. Tablao Flamenco 1911 (Madrid) publica cada pase diario de su
// espectáculo como un evento distinto: eran ~900 de los ~1100 eventos de España y tapaban el resto.
const EXCLUDED_VENUES = new Set(['tablao flamenco 1911']);

/** true si el concierto (ya mapeado) se debe guardar en la BD. */
export const shouldImport = (concert) =>
  !EXCLUDED_VENUES.has(concert.venue_name?.trim().toLowerCase());
