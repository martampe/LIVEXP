import express from 'express';
import { getTourismStats } from '../controller/tourismController.js';
import { authenticateToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// Exige sesión: cabecera "Authorization: Bearer <token>".
router.use(authenticateToken);

// GET /api/v1/tourism?city=Bilbao
//   -> { city, place, source, months: [{ year, month, adr, occupancy, weekendOccupancy }] }
//   Estadísticas hoteleras del INE de los últimos 12 meses publicados. 404 si el INE no tiene la ciudad.
router.get('/', getTourismStats);

export default router;
