# LIVEXP

Concert finder with an interactive map. Work in progress; for now it includes:

- User registration, login and logout (JWT); the map and the API require being logged in.
- "Remember me" (30-day session kept after closing the browser; otherwise 8 h and only for that tab).
- "Forgot password?": emails a single-use link (valid 60 min) to choose a new password. Without SMTP
  settings in `.env` no email is sent and the link is printed in the API log.
- Importing concerts from Ticketmaster.
- Interactive map with venue pins, search by artist or city, and filters by date and genre.
- Favourite concerts saved per user, with an "Only my favorites" filter.

## Structure

```
backend/gateway-service/   API Gateway (Node.js + Express)
backend/python-service/    analytics and AI (FastAPI, pending)
frontend/                  SPA (HTML + JS)
db/init.sql                database schema
```

## Getting started

1. Create the database in PostgreSQL and apply `db/init.sql`.
2. Copy `backend/gateway-service/.env.example` as `backend/gateway-service/.env` and fill in the values.
3. From the root folder:
   ```
   npm run setup   # install dependencies (first time only)
   npm run dev     # backend (port 3000) + frontend (port 5500)
   npm test        # tests
   ```
4. Open `http://localhost:5500/asset/index.html`.

## Docker (local)

Runs the database, the API and the web app in their own containers (project `livexp`):

```
docker compose up -d --build                              # start (the first time it creates the schema)
docker compose exec api node scripts/ticketmaster-import.js   # import concerts
docker compose down                                       # stop (data is kept)
```

- App: `http://localhost:8080` (nginx serves the frontend and forwards `/api` to the API).
- DB (pgAdmin): `127.0.0.1:5433`, user/password/DB `livexp`.
- The API uses the secrets in `backend/gateway-service/.env` (JWT, Ticketmaster); the DB connection is set by `docker-compose.yml`.
- `docker compose down -v` also deletes the DB data.
- The schema is only applied automatically to an empty DB. After pulling schema changes, apply it again
  (safe to repeat): `docker compose exec -T db psql -U livexp -d livexp < db/init.sql`

## Ticketmaster

```
npm run tm:check -- --city=Bilbao          # show concerts
npm run tm:check -- --city=Bilbao --save   # and save them to the DB
npm run tm:import                          # import all concerts in Spain (next 24 months)
```

`tm:import` fetches month by month because Ticketmaster only lets you page through 1000 results per search.
It can be run again without creating duplicates: existing concerts are updated. It's worth running it from time
to time to keep new concerts and cancellations up to date.
