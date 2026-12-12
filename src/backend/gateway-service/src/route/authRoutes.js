import express from 'express';
import { register, login, forgotPassword, resetPassword } from '../controller/authController.js';

const router = express.Router();

// POST /api/v1/auth/register
router.post('/register', register);

// POST /api/v1/auth/login
router.post('/login', login);

// POST /api/v1/auth/forgot-password  { email } -> envía el enlace para restablecer la contraseña
router.post('/forgot-password', forgotPassword);

// POST /api/v1/auth/reset-password  { token, password }
router.post('/reset-password', resetPassword);

export default router;
