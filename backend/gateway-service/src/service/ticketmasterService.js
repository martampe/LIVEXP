import config from '../config.js';

// Cliente mínimo de la Discovery API v2 de Ticketmaster.
// Docs: https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/
// Límites del plan gratuito: 5000 peticiones/día, 5 por segundo, y size * page < 1000.
const BASE_URL = 'https://app.ticketmaster.com/discovery/v2';
const MAX_PAGE_SIZE = 200;
const TIMEOUT_MS = 10_000;

export class TicketmasterError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'TicketmasterError';
    this.status = status;
  }
}

// Ticketmaster devuelve los errores en dos formatos distintos según el tipo de fallo.
const errorMessage = (body) =>
  body?.fault?.faultstring || body?.errors?.[0]?.detail || 'Unknown error';

// Ticketmaster exige fechas como "2026-11-09T00:00:00Z" (sin milisegundos).
const toTmDate = (date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

/**
 * Busca eventos de música. Devuelve { events, page } con los eventos "en crudo" de Ticketmaster
 * (para guardarlos en la BD, pásalos por mapTicketmasterEvent).
 * startDate/endDate (Date, opcionales) limitan el rango de fechas del evento.
 */
export async function searchMusicEvents({
  countryCode = 'ES',
  city,
  keyword,
  startDate,
  endDate,
  size = 20,
  page = 0,
} = {}) {
  if (!config.ticketmaster.apiKey) {
    throw new TicketmasterError('Missing TICKETMASTER_API_KEY environment variable (see .env)');
  }

  const params = new URLSearchParams({
    apikey: config.ticketmaster.apiKey,
    classificationName: 'music',
    sort: 'date,asc',
    size: String(Math.min(Math.max(size, 1), MAX_PAGE_SIZE)),
    page: String(page),
  });
  if (countryCode) params.set('countryCode', countryCode);
  if (city) params.set('city', city);
  if (keyword) params.set('keyword', keyword);
  if (startDate) params.set('startDateTime', toTmDate(startDate));
  if (endDate) params.set('endDateTime', toTmDate(endDate));

  let response;
  try {
    response = await fetch(`${BASE_URL}/events.json?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    // Ojo: no incluimos la URL en el mensaje porque lleva la API key.
    throw new TicketmasterError(`Cannot reach Ticketmaster: ${err.message}`);
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new TicketmasterError(`Ticketmaster ${response.status}: ${errorMessage(body)}`, response.status);
  }

  return {
    // Si no hay resultados, Ticketmaster no incluye _embedded.
    events: body?._embedded?.events ?? [],
    page: body?.page ?? { size: 0, totalElements: 0, totalPages: 0, number: page },
  };
}
