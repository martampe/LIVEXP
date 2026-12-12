-- LiveXP · esquema inicial
-- Tablas: users, concerts, user_favorites, password_resets, concert_embeddings, tourism_stats, artists.
-- Es seguro volver a ejecutarlo: todo usa IF NOT EXISTS.
-- Ejecutar con:  psql -U postgres -d livehub -f db/init.sql

-- gen_random_uuid() viene de serie desde PostgreSQL 13; pgcrypto se deja por compatibilidad.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- Necesaria para concert_embeddings (fase 5).
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS users (
    user_id       UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(254) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at    TIMESTAMP    NOT NULL DEFAULT NOW()
);

-- Conciertos importados de fuentes externas (de momento Ticketmaster).
-- (source, external_id) identifica el evento en su origen: permite re-sincronizar
-- sin duplicar (INSERT ... ON CONFLICT DO UPDATE).
CREATE TABLE IF NOT EXISTS concerts (
    concert_id       UUID             PRIMARY KEY DEFAULT gen_random_uuid(),
    source           VARCHAR(30)      NOT NULL DEFAULT 'ticketmaster',
    external_id      VARCHAR(100)     NOT NULL,
    name             VARCHAR(300)     NOT NULL,
    artist           VARCHAR(200),
    genre            VARCHAR(100),
    subgenre         VARCHAR(100),
    -- Fecha/hora local del recinto (lo que se muestra al usuario) y el instante exacto en UTC.
    start_date       DATE,
    start_local_time TIME,
    start_datetime   TIMESTAMPTZ,
    status           VARCHAR(30),          -- onsale, offsale, cancelled, postponed, rescheduled
    venue_name       VARCHAR(200),
    address          VARCHAR(300),
    city             VARCHAR(100),
    country_code     CHAR(2),
    latitude         DOUBLE PRECISION CHECK (latitude  BETWEEN -90  AND 90),
    longitude        DOUBLE PRECISION CHECK (longitude BETWEEN -180 AND 180),
    price_min        NUMERIC(10, 2),
    price_max        NUMERIC(10, 2),
    currency         CHAR(3),
    url              TEXT,
    image_url        TEXT,
    created_at       TIMESTAMP        NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMP        NOT NULL DEFAULT NOW(),
    UNIQUE (source, external_id)
);

CREATE INDEX IF NOT EXISTS idx_concerts_start_date ON concerts (start_date);
CREATE INDEX IF NOT EXISTS idx_concerts_city       ON concerts (city);

-- Conciertos favoritos de cada usuario. Si se borra el usuario o el concierto, se borra el favorito.
CREATE TABLE IF NOT EXISTS user_favorites (
    user_id    UUID      NOT NULL REFERENCES users (user_id)       ON DELETE CASCADE,
    concert_id UUID      NOT NULL REFERENCES concerts (concert_id) ON DELETE CASCADE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, concert_id)
);

-- Enlaces para restablecer la contraseña ("Forgot password?").
-- Solo se guarda el SHA-256 del token: quien lea la tabla no puede usar los enlaces.
-- Cada enlace caduca (expires_at) y vale una sola vez (used_at).
CREATE TABLE IF NOT EXISTS password_resets (
    token_hash CHAR(64)    PRIMARY KEY,
    user_id    UUID        NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets (user_id);

-- Embeddings de los conciertos para la búsqueda semántica del chatbot (servicio Python).
-- Tabla aparte de concerts: se puede regenerar con otro modelo sin tocar los conciertos.
-- La dimensión (768) debe coincidir con la que pide el servicio de IA al modelo de embeddings.
CREATE TABLE IF NOT EXISTS concert_embeddings (
    concert_id   UUID         PRIMARY KEY REFERENCES concerts (concert_id) ON DELETE CASCADE,
    embedding    vector(768)  NOT NULL,
    -- SHA-256 del texto que se vectorizó: si el concierto cambia, el hash no coincide y se regenera.
    content_hash CHAR(64)     NOT NULL,
    model        VARCHAR(100) NOT NULL,
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
-- Sin índice vectorial (HNSW) a propósito: con unos miles de conciertos la búsqueda exacta
-- (comparar con todos) tarda milisegundos y, combinada con filtros, no pierde resultados.
-- Si los datos crecieran mucho: CREATE INDEX ... USING hnsw (embedding vector_cosine_ops).

-- Estadísticas hoteleras del INE por punto turístico y mes (servicio de estadísticas).
-- Es una caché: el INE publica una vez al mes, así que se descarga con un comando
-- (python -m app.core.ine) en vez de consultarlo en cada petición.
CREATE TABLE IF NOT EXISTS tourism_stats (
    place             VARCHAR(100)  NOT NULL,  -- punto turístico tal y como lo nombra el INE
    year              SMALLINT      NOT NULL,
    month             SMALLINT      NOT NULL CHECK (month BETWEEN 1 AND 12),
    adr               NUMERIC(8, 2),           -- tarifa media diaria por habitación ocupada (€)
    occupancy         NUMERIC(5, 2),           -- grado de ocupación por plazas (%)
    weekend_occupancy NUMERIC(5, 2),           -- ídem en fin de semana (%)
    updated_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    PRIMARY KEY (place, year, month)
);

-- Datos de los artistas sacados de Wikidata (Web of Data) para enriquecer la búsqueda semántica:
-- Ticketmaster solo da un género muy general ("Rock") y Wikidata, los estilos ("indie rock",
-- "post-punk revival"), el país y desde cuándo toca. Es una caché: se rellena con un comando
-- (python -m app.core.wikidata) y cada artista se vuelve a consultar pasados 30 días.
CREATE TABLE IF NOT EXISTS artists (
    name        VARCHAR(200) PRIMARY KEY,         -- tal y como viene de Ticketmaster (concerts.artist)
    wikidata_id VARCHAR(20),                      -- NULL: se buscó y no se encontró
    description VARCHAR(300),                     -- p. ej. "English rock band"
    genres      TEXT[]       NOT NULL DEFAULT '{}',
    country     VARCHAR(100),
    start_year  SMALLINT,                         -- año en que empezó (fundación o inicio de carrera)
    checked_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
