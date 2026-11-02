import bycrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../db/db.js';

// Classic search: We connect to the database and search for the user by email
const JWT_SECRET = process.env.JWT_SECRET || 'secreto_super_seguro_livehub';

export const login = async (req, res) => {
  const { email, password } = req.body;

  // 1. Validar que vengan los datos
  if (!email || !password) {
    return res.status(400).json({ error: 'Por favor, proporciona email y contraseña' });
  }

  try {
    // 2. Buscar usuario en la base de datos
    const result = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    // 3. Comparar contraseña encriptada
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    // 4. Generar el Token JWT
    const token = jwt.sign(
      { userId: user.id, email: user.email },
      JWT_SECRET,
      { expiresIn: '8h' } // El token expira en 8 horas
    );

    // 5. Responder con los datos del usuario y el token
    return res.status(200).json({
      message: 'Inicio de sesión exitoso',
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name
      }
    });

  } catch (error) {
    console.error('Error en login:', error);
    return res.status(500).json({ error: 'Error interno del servidor' });
  }
};