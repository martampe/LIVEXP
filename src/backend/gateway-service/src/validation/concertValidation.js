// Validación de los filtros de GET /api/v1/concerts.
// favorites=true: solo los favoritos del usuario de la sesión.
// Todos son opcionales; un parámetro vacío (?genre=) cuenta como "sin filtro".

export const Q_MAX = 100;
export const GENRE_MAX = 100;

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// ?x=a&x=b llega como array: solo aceptamos un string.
const asString = (v) => (typeof v === 'string' ? v.trim() : '');

// "2026-02-30" cumple el formato pero no existe: se comprueba que Date no lo haya "corregido".
function isValidDate(text) {
  if (!DATE_REGEX.test(text)) return false;
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function validateConcertFilters(query = {}) {
  const q = asString(query.q);
  const from = asString(query.from);
  const to = asString(query.to);
  const genre = asString(query.genre);
  const favorites = asString(query.favorites);
  const errors = [];

  if (q.length > Q_MAX) errors.push(`Search cannot exceed ${Q_MAX} characters`);
  if (genre.length > GENRE_MAX) errors.push(`Genre cannot exceed ${GENRE_MAX} characters`);

  if (favorites && favorites !== 'true' && favorites !== 'false') {
    errors.push('"favorites" must be true or false');
  }

  if (from && !isValidDate(from)) errors.push('"from" must be a date in YYYY-MM-DD format');
  if (to && !isValidDate(to)) errors.push('"to" must be a date in YYYY-MM-DD format');
  // Las fechas en YYYY-MM-DD se pueden comparar como texto.
  if (from && to && isValidDate(from) && isValidDate(to) && from > to) {
    errors.push('"from" cannot be later than "to"');
  }

  return {
    errors,
    value: {
      q,
      from: from || null,
      to: to || null,
      genre: genre || null,
      favoritesOnly: favorites === 'true',
    },
  };
}
