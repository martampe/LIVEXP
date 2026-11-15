import express from 'express';
import { listConcerts, listGenres } from '../controller/concertController.js';
import { authenticateToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// Todas las rutas de conciertos exigen sesión: cabecera "Authorization: Bearer <token>".
router.use(authenticateToken);

// GET /api/v1/concerts?q=&from=&to=&genre=&favorites=  → próximos conciertos para el mapa
router.get('/', listConcerts);

// GET /api/v1/concerts/genres  → géneros disponibles (desplegable de filtros)
router.get('/genres', listGenres);

export default router;
