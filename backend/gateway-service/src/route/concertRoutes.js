import express from 'express';
import { listConcerts } from '../controller/concertController.js';

const router = express.Router();

// GET /api/v1/concerts?q=  → próximos conciertos para el mapa (q opcional)
router.get('/', listConcerts);

export default router;
