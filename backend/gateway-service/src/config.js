import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Carga backend/gateway-service/.env sin importar desde qué carpeta se arranque.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

if (!process.env.JWT_SECRET) {
  throw new Error('Missing JWT_SECRET environment variable (see .env.example)');
}

const config = {
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  // Opcional para arrancar el servidor; solo la necesita el código que llama a Ticketmaster.
  ticketmaster: {
    apiKey: process.env.TICKETMASTER_API_KEY || '',
  },
  db: {
    user: process.env.DB_USER || 'postgres',
    host: process.env.DB_HOST || 'localhost',
    database: process.env.DB_NAME || 'livehub',
    password: String(process.env.DB_PASSWORD || ''),
    port: Number(process.env.DB_PORT) || 5432,
  },
};

export default config;
