import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import authRoutes from './route/authRoutes.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares globales
app.use(cors());
app.use(express.json());

// Rutas de la API
app.use('/api/v1/auth', authRoutes);

// Ruta de comprobación
app.get('/', (req, res) => {
  res.send('LiveHub Gateway Service funcionando 🚀');
});

// Iniciar servidor
app.listen(PORT, () => {
  console.log(`Servidor Node.js escuchando en http://localhost:${PORT}`);
});