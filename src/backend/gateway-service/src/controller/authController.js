import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../db/db.js';
import config from '../config.js';
import mailService from '../service/mailService.js';
import {
  validateRegister,
  validateLogin,
  validateForgotPassword,
  validateResetPassword,
} from '../validation/authValidation.js';

const BCRYPT_ROUNDS = 12;
const PG_UNIQUE_VIOLATION = '23505';

// remember = true ("Remember me") -> sesión larga.
const signToken = (user, { remember = false } = {}) =>
  jwt.sign({ userId: user.user_id, email: user.email }, config.jwtSecret, {
    expiresIn: remember ? config.jwtRememberExpiresIn : config.jwtExpiresIn,
  });

// En la BD solo se guarda el hash del token del enlace, nunca el token.
const hashResetToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Nunca devolvemos password_hash al cliente.
const publicUser = (user) => ({ id: user.user_id, email: user.email, name: user.name });

export const register = async (req, res) => {
  const { errors, value } = validateRegister(req.body);
  if (errors.length) {
    return res.status(400).json({ error: errors[0], details: errors });
  }

  try {
    const passwordHash = await bcrypt.hash(value.password, BCRYPT_ROUNDS);
    const result = await db.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING user_id, name, email`,
      [value.name, value.email, passwordHash]
    );
    const user = result.rows[0];

    return res.status(201).json({
      message: 'User registered successfully',
      token: signToken(user),
      user: publicUser(user),
    });
  } catch (error) {
    if (error.code === PG_UNIQUE_VIOLATION) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    console.error('Register error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

export const login = async (req, res) => {
  const { errors, value } = validateLogin(req.body);
  if (errors.length) {
    return res.status(400).json({ error: errors[0] });
  }

  try {
    const result = await db.query(
      'SELECT user_id, name, email, password_hash FROM users WHERE email = $1',
      [value.email]
    );
    const user = result.rows[0];

    // Mismo mensaje si no existe el usuario o la contraseña falla (no revelamos qué emails existen).
    const isMatch = user ? await bcrypt.compare(value.password, user.password_hash) : false;
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    return res.status(200).json({
      message: 'Login successful',
      token: signToken(user, { remember: value.remember }),
      user: publicUser(user),
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

// Siempre la misma respuesta, exista o no la cuenta (no revelamos qué emails están registrados).
const FORGOT_PASSWORD_MESSAGE =
  'If an account exists for that email, we have sent you a link to reset your password';

export const forgotPassword = async (req, res) => {
  const { errors, value } = validateForgotPassword(req.body);
  if (errors.length) {
    return res.status(400).json({ error: errors[0] });
  }

  try {
    const result = await db.query('SELECT user_id, name, email FROM users WHERE email = $1', [value.email]);
    const user = result.rows[0];

    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      const ttlMinutes = config.passwordResetTtlMinutes;
      await db.query(
        `INSERT INTO password_resets (token_hash, user_id, expires_at)
         VALUES ($1, $2, NOW() + make_interval(mins => $3))`,
        [hashResetToken(token), user.user_id, ttlMinutes]
      );

      const link = `${config.appUrl}#/reset?token=${token}`;
      // Si falla el envío se registra, pero se responde igual (si no, se sabría que el email existe).
      try {
        await mailService.sendPasswordReset({ to: user.email, name: user.name, link, ttlMinutes });
      } catch (mailError) {
        console.error('Password reset email error:', mailError);
      }
    }

    return res.status(200).json({ message: FORGOT_PASSWORD_MESSAGE });
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

export const resetPassword = async (req, res) => {
  const { errors, value } = validateResetPassword(req.body);
  if (errors.length) {
    return res.status(400).json({ error: errors[0] });
  }

  try {
    const passwordHash = await bcrypt.hash(value.password, BCRYPT_ROUNDS);
    // Todo en una sentencia (atómico): gasta el enlace si es válido, invalida los demás enlaces
    // pendientes del usuario y cambia la contraseña.
    const result = await db.query(
      `WITH reset AS (
         UPDATE password_resets SET used_at = NOW()
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
          RETURNING user_id
       ), others AS (
         UPDATE password_resets p SET used_at = NOW()
           FROM reset
          WHERE p.user_id = reset.user_id AND p.token_hash <> $1 AND p.used_at IS NULL
       )
       UPDATE users u SET password_hash = $2
         FROM reset
        WHERE u.user_id = reset.user_id
       RETURNING u.user_id`,
      [hashResetToken(value.token), passwordHash]
    );

    if (!result.rows[0]) {
      return res.status(400).json({ error: 'This reset link is invalid or has expired' });
    }
    return res.status(200).json({ message: 'Your password has been updated. You can now log in.' });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
