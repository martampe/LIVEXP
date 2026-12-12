# LIVEXP

Concert finder for Spain with an interactive map, an AI search assistant and trip planning data.

Features:

- User registration, login and logout (JWT); the map and the API require being logged in.
- "Remember me" (30-day session kept after closing the browser; otherwise 8 h and only for that tab).
- "Forgot password?": emails a single-use link (valid 60 min) to choose a new password. Without SMTP
  settings in `.env` no email is sent and the link is printed in the API log.
- Importing concerts from Ticketmaster.
- Interactive map with venue pins, search by artist or city, and filters by date and genre.
- Favourite concerts saved per user, with an "Only my favorites" filter.
- AI search assistant (Gemini): ask in plain language ("rock concerts in Bilbao this month") and the
  concerts it finds are shown on the map.
- Semantic search in the assistant: vaguer wishes ("something calm, acoustic singer-songwriter") are
  matched by meaning using Gemini embeddings stored in PostgreSQL (pgvector).
- Similar artist search: ask the assistant for "bands like Arctic Monkeys" and it looks up the artist's styles
  in Wikidata to find concerts by similar artists, even if that artist has no concerts.
- Recommendations based on your taste ("Recommended for you" button): concerts close to the average of your
  favorites' embeddings (vector search with pgvector).
- Artist data from Wikidata (Web of Data): description, styles, country and start year of each artist, added
  to the text of each concert's embedding. Ticketmaster only gives a broad genre ("Rock"), so this is what
  tells an indie rock band from a heavy metal one.
- Trip planning with official hotel statistics from the INE (Spain's National Statistics Institute): average
  price per hotel room and night and hotel occupancy per city and month. Each concert's popup on the map shows
  them for the concert's month, and the assistant answers questions like "how much does it cost to sleep in
  Bilbao in March?". This is why the app only covers Spain.

## Structure

```
presentation/                  final presentation
src/                           full source code of the application
  backend/gateway-service/     API Gateway (Node.js + Express)
  backend/python-service/      AI service: search chatbot and embeddings (FastAPI + Gemini)
  backend/stats-service/       Statistics service: INE hotel statistics (FastAPI)
  frontend/                    SPA (HTML + JS)
  db/init.sql                  database schema
  docker/                      nginx configuration for the web container
  docker-compose.yml           all services in Docker
  package.json                 scripts to install, run and test everything locally
```

All the commands below are run from the `src/` folder, and the paths are relative to it.

There are two ways to run the project: [locally](#getting-started) (Node.js, uv and PostgreSQL) or with
[Docker](#docker-local), which only needs Docker. Both need the `.env` files of step 2 below.

## Getting started

1. Create the database in PostgreSQL. It needs the [pgvector](https://github.com/pgvector/pgvector)
   extension installed (the Docker image already includes it).
2. Copy `backend/gateway-service/.env.example` as `backend/gateway-service/.env` and fill in the values.
   Do the same with `backend/python-service/.env.example` (the chatbot needs `GEMINI_API_KEY`,
   from https://aistudio.google.com/apikey, and the Wikidata sync needs `WIKIDATA_USER_AGENT`) and
   `backend/stats-service/.env.example` (database only: the INE API needs no key).
3. From the `src/` folder (needs Node.js and [uv](https://docs.astral.sh/uv/) for the Python services):
   ```
   cd src
   npm run setup     # install dependencies (first time only)
   npm run db:init   # apply db/init.sql with the connection in the gateway's .env (safe to repeat)
   npm run dev       # API (3000) + AI service (8000) + statistics service (8001) + frontend (5500)
   npm test          # tests
   ```
4. Load the data (see [Data](#data)): `npm run tm:import`, then `npm run ai:artists`, `npm run ai:embed` and
   `npm run stats:sync`.
5. Open `http://localhost:5500/asset/index.html`.

## API documentation (OpenAPI)

- **Gateway** (the public REST API): OpenAPI 3.0 document in
  [`backend/gateway-service/openapi.yaml`](src/backend/gateway-service/openapi.yaml), written by hand because
  Express does not generate it. Swagger UI at `/api/v1/docs` and the JSON document at `/api/v1/openapi.json`
  (`http://localhost:3000/...` in local, `http://localhost:8080/...` with Docker). To try the protected
  routes, log in, copy the `token` and paste it in **Authorize**.
- **AI service** and **statistics service** (internal, FastAPI): FastAPI generates their OpenAPI document from
  the Pydantic models. Swagger UI at `http://localhost:8000/docs` and `http://localhost:8001/docs` when they
  run locally (with Docker they are not published).

## Docker (local)

Runs the database, the API, the AI service, the statistics service and the web app in their own containers
(project `livexp`). Create the `.env` files first (step 2 of [Getting started](#getting-started)).

```
cd src
docker compose up -d --build                                  # start (the first time it creates the schema)
docker compose exec api node scripts/ticketmaster-import.js   # import concerts
docker compose exec ai python -m app.core.wikidata            # artist data from Wikidata
docker compose exec ai python -m app.core.embeddings          # embeddings for the semantic search
docker compose exec stats python -m app.core.ine              # INE hotel statistics
docker compose down                                           # stop (data is kept)
```

- App: `http://localhost:8080` (nginx serves the frontend and forwards `/api` to the API).
- DB (pgAdmin): `127.0.0.1:5433`, user/password/DB `livexp`.
- Only the web app is published. The AI service is only reachable from the API, and the statistics
  service from the API (map popups) and the AI service (assistant).
- The API uses the secrets in `backend/gateway-service/.env` (JWT, Ticketmaster) and the AI service the ones in
  `backend/python-service/.env` (Gemini). Each service only gets the secrets it needs; the statistics service
  needs none. The DB connection is set by `docker-compose.yml`.
- `docker compose down -v` also deletes the DB data.
- The schema is only applied automatically to an empty DB. After pulling schema changes, apply it again
  (safe to repeat): `docker compose exec -T db psql -U livexp -d livexp < db/init.sql`

## Data

All the commands can be run again safely; run them in this order after importing new concerts.

### Ticketmaster

```
npm run tm:check -- --city=Bilbao          # show concerts
npm run tm:check -- --city=Bilbao --save   # and save them to the DB
npm run tm:import                          # import all concerts in Spain (next 24 months)
```

`tm:import` fetches month by month because Ticketmaster only lets you page through 1000 results per search.
It can be run again without creating duplicates: existing concerts are updated. It's worth running it from time
to time to keep new concerts and cancellations up to date.

### Artists from Wikidata

```
npm run ai:artists
```

Looks up every artist of the upcoming concerts in Wikidata and stores in `artists` their description
("English rock band"), styles ("indie rock", "garage rock"), country and start year. For each name it:

1. Searches Wikidata (`wbsearchentities`) and keeps the results whose name or alias is exactly the same
   (ignoring case and accents).
2. Asks for those candidates with one SPARQL query per batch of 25 artists, and only accepts music artists:
   items with a MusicBrainz (P434) or Spotify (P1902) artist ID. That way "Queen" is the band and not a queen.

Artists not found (tribute shows, small local bands, festivals) are stored too, so they are not searched
again until 30 days later; their concerts keep only the Ticketmaster data. Wikimedia requires a User-Agent
with a way to contact you: set `WIKIDATA_USER_AGENT` in `backend/python-service/.env` (see `.env.example`).
Run `npm run ai:embed` afterwards so the embeddings include the new data.

### Embeddings (semantic search)

```
npm run ai:embed
```

Turns each upcoming concert (name, artist, genre and the artist's Wikidata data; not the date, price or
place, which say nothing about the music and are filtered with SQL) into a 768-number vector with Gemini
(`gemini-embedding-001`) and stores it in `concert_embeddings`. Only new or changed concerts are embedded
(it compares a hash of the text and the model). On Gemini's free tier it waits a minute whenever it hits
the limit of 100 texts per minute. Concerts without an embedding still appear in normal searches, but not
in semantic ones.

### INE hotel statistics

```
npm run stats:sync
```

Downloads from the public INE API (no key needed), for every tourist place, the last 24 months of:

- Average daily rate (ADR): average price paid per occupied hotel room and night, in euros
  (table 46298, *Indicadores de Rentabilidad del Sector Hotelero*).
- Hotel occupancy by beds, in total and at weekends (table 2076, *Encuesta de Ocupación Hotelera*).

They are cached in `tourism_stats`, because the INE only publishes once a month (about two months later).
Run it once a month to get the latest figures. City names are matched to the INE's names automatically
("A Coruña" = "Coruña, A", "Alicante" = "Alacant/Alicante"); small towns that the INE doesn't cover have no
statistics.

After pulling these changes into an existing Docker DB, apply the schema again (see above) to create
`tourism_stats` and `artists`.
