# LIVEXP

Buscador de conciertos con mapa interactivo. En construcción; de momento incluye registro y login de usuarios e importación de conciertos desde Ticketmaster.

## Estructura

```
backend/gateway-service/   API Gateway (Node.js + Express)
backend/python-service/    analítica e IA (FastAPI, pendiente)
frontend/                  SPA (HTML + JS)
db/init.sql                esquema de la base de datos
```

## Puesta en marcha

1. Crea la base de datos en PostgreSQL y aplica `db/init.sql`.
2. Copia `backend/gateway-service/.env` como `.env` y rellena los valores.
3. Desde la raíz:
   ```
   npm run setup   # instalar dependencias (solo la primera vez)
   npm run dev     # backend (puerto 3000) + frontend (puerto 5500)
   npm test        # tests
   ```
4. Abre `http://localhost:5500/asset/index.html`.

## Ticketmaster

```
npm run tm:check -- --city=Bilbao          # muestra conciertos
npm run tm:check -- --city=Bilbao --save   # y los guarda en la BD
npm run tm:import                          # importa todos los de España (próximos 24 meses)
```

`tm:import` pide mes a mes porque Ticketmaster solo deja recorrer 1000 resultados por búsqueda.
Se puede repetir sin duplicar: actualiza los que ya existen. Conviene ejecutarlo cada cierto tiempo
para tener conciertos nuevos y cancelaciones al día.
