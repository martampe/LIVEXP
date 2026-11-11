import express from 'express';
import { listConcerts, listGenres } from '../controller/concertController.js';

const router = express.Router();

// GET /api/v1/concerts?q=&from=&to=&genre=  → próximos conciertos para el mapa
router.get('/', listConcerts);

// GET /api/v1/concerts/genres  → géneros disponibles (desplegable de filtros)
router.get('/genres', listGenres);

export default router;
