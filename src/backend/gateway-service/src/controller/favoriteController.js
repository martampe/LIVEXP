import { findFavoriteIds, addFavorite, removeFavorite } from '../repository/favoriteRepository.js';

// concert_id es un UUID: validarlo evita mandar a la BD algo que haría fallar la consulta con un 500.
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PG_FOREIGN_KEY_VIOLATION = '23503';

// El usuario sale siempre del token (authMiddleware), nunca de la URL ni del body:
// así nadie puede tocar los favoritos de otro.
const currentUserId = (req) => req.user.userId;

// GET /api/v1/favorites  → { favorites: [concertId, ...] }
export const listFavorites = async (req, res) => {
  try {
    return res.json({ favorites: await findFavoriteIds(currentUserId(req)) });
  } catch (error) {
    console.error('List favorites error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

// PUT /api/v1/favorites/:concertId  → 204 (idempotente: repetirlo no da error)
export const putFavorite = async (req, res) => {
  const { concertId } = req.params;
  if (!UUID_REGEX.test(concertId)) {
    return res.status(400).json({ error: 'Invalid concert id' });
  }

  try {
    await addFavorite(currentUserId(req), concertId);
    return res.status(204).end();
  } catch (error) {
    // El concierto (o el usuario del token) ya no existe.
    if (error.code === PG_FOREIGN_KEY_VIOLATION) {
      return res.status(404).json({ error: 'Concert not found' });
    }
    console.error('Add favorite error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

// DELETE /api/v1/favorites/:concertId  → 204 (también si no era favorito)
export const deleteFavorite = async (req, res) => {
  const { concertId } = req.params;
  if (!UUID_REGEX.test(concertId)) {
    return res.status(400).json({ error: 'Invalid concert id' });
  }

  try {
    await removeFavorite(currentUserId(req), concertId);
    return res.status(204).end();
  } catch (error) {
    console.error('Remove favorite error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
