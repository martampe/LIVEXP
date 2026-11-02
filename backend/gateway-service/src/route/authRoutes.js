import express from 'express';
import { login } from '../controller/authController.js';
const router = express.Router();

// Ruta POST /api/v1/auth/login
router.post('/login', login);

export default router;