import express from 'express';
import { getRecommendations } from '../controller/recommendationController.js';
import { authenticateToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// Exige sesión: cabecera "Authorization: Bearer <token>".
router.use(authenticateToken);

// GET /api/v1/recommendations
//   -> { basedOn, concerts }  conciertos parecidos a los favoritos del usuario (búsqueda vectorial).
//   basedOn: favoritos usados (0 si no tiene favoritos: concerts vacío).
router.get('/', getRecommendations);

export default router;
