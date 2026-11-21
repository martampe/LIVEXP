import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Carga backend/gateway-service/.env sin importar desde qué carpeta se arranque.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

if (!process.env.JWT_SECRET) {
  throw new Error('Missing JWT_SECRET environment variable (see .env)');
}

const config = {
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  // Duración de la sesión si el usuario marca "Remember me".
  jwtRememberExpiresIn: process.env.JWT_REMEMBER_EXPIRES_IN || '30d',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  // Dirección de la SPA; con ella se forma el enlace del email de "Forgot password?".
  appUrl: process.env.APP_URL || 'http://localhost:5500/asset/index.html',
  passwordResetTtlMinutes: Number(process.env.PASSWORD_RESET_TTL_MINUTES) || 60,
  // Opcional: sin SMTP_HOST los emails no se envían y el enlace se escribe en el log del servidor.
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASSWORD || '',
    from: process.env.SMTP_FROM || 'LIVEXP <no-reply@livexp.local>',
  },
  // Servicio de IA (backend/python-service) al que se reenvía el chatbot.
  aiServiceUrl: process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000',
  // Servicio de estadísticas (backend/stats-service): datos hoteleros del INE para el popup del mapa.
  statsServiceUrl: process.env.STATS_SERVICE_URL || 'http://127.0.0.1:8001',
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
