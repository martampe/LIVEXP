import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import config from './config.js';
import db from './db/db.js';
import authRoutes from './route/authRoutes.js';
import concertRoutes from './route/concertRoutes.js';
import favoriteRoutes from './route/favoriteRoutes.js';
import chatRoutes from './route/chatRoutes.js';
import tourismRoutes from './route/tourismRoutes.js';
import recommendationRoutes from './route/recommendationRoutes.js';

// Documentación OpenAPI de la API (escrita a mano: Express no la genera).
const openApiSpec = YAML.parse(fs.readFileSync(new URL('../openapi.yaml', import.meta.url), 'utf8'));

// La app se exporta sin arrancar el servidor para poder testearla (ver server.js).
const app = express();

app.use(cors({ origin: config.corsOrigin }));
// El chatbot envía la conversación entera: necesita un límite mayor. Va antes que el general
// (si este ya leyó el body, el general no lo vuelve a leer).
app.use('/api/v1/chat', express.json({ limit: '100kb' }));
app.use(express.json({ limit: '10kb' }));

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/concerts', concertRoutes);
app.use('/api/v1/favorites', favoriteRoutes);
app.use('/api/v1/chat', chatRoutes);
app.use('/api/v1/tourism', tourismRoutes);
app.use('/api/v1/recommendations', recommendationRoutes);

// Documentación pública (sin token): el documento en JSON y Swagger UI para probar la API.
app.get('/api/v1/openapi.json', (req, res) => res.json(openApiSpec));
app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

// Health check (para Docker / monitorización)
app.get('/health', async (req, res) => {
  try {
    await db.checkConnection();
    res.json({ status: 'ok', db: 'ok' });
  } catch {
    res.status(503).json({ status: 'error', db: 'unreachable' });
  }
});

app.get('/', (req, res) => {
  res.send('LiveHub Gateway Service running');
});

// JSON mal formado en el body -> 400 en vez de un 500 con HTML
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

export default app;
