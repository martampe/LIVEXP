import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../db/db.js';
import config from '../config.js';
import { validateRegister, validateLogin } from '../validation/authValidation.js';

const BCRYPT_ROUNDS = 12;
const PG_UNIQUE_VIOLATION = '23505';

const signToken = (user) =>
  jwt.sign({ userId: user.user_id, email: user.email }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });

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
      token: signToken(user),
      user: publicUser(user),
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
