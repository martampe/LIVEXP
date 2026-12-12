import express from 'express';
import { sendChatMessage } from '../controller/chatController.js';
import { authenticateToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// Exige sesión: cabecera "Authorization: Bearer <token>".
router.use(authenticateToken);

// POST /api/v1/chat  { messages: [{ role: 'user' | 'assistant', content }] }
//   -> { reply, concerts }  (concerts: null si el asistente no buscó en este turno)
router.post('/', sendChatMessage);

export default router;
