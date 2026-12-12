import express from 'express';
import { listFavorites, putFavorite, deleteFavorite } from '../controller/favoriteController.js';
import { authenticateToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// Favoritos del usuario de la sesión: todas las rutas exigen token.
router.use(authenticateToken);

// GET /api/v1/favorites  → ids de los conciertos favoritos
router.get('/', listFavorites);

// PUT /api/v1/favorites/:concertId  → marcar como favorito
router.put('/:concertId', putFavorite);

// DELETE /api/v1/favorites/:concertId  → quitar de favoritos
router.delete('/:concertId', deleteFavorite);

export default router;
