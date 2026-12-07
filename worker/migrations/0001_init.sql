-- Mismo modelo que Prisma (Game, UserGame) sin usuarios: una sola persona.
-- Arrays de Postgres → texto JSON; fechas → texto ISO 8601 en UTC.
CREATE TABLE games (
  id TEXT PRIMARY KEY,
  external_id INTEGER NOT NULL UNIQUE, -- id de IGDB
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL DEFAULT '',
  release_date TEXT,
  platforms TEXT NOT NULL DEFAULT '[]',
  genres TEXT NOT NULL DEFAULT '[]',
  time_to_beat_hastly INTEGER,     -- minutos
  time_to_beat_normally INTEGER,
  time_to_beat_completely INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE user_games (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL UNIQUE REFERENCES games(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('WISHLIST', 'OWNED', 'PLAYING', 'COMPLETED', 'DROPPED')),
  rating INTEGER,
  notes TEXT,
  hours_played REAL,
  started_at TEXT,
  completed_at TEXT,
  priority TEXT CHECK (priority IN ('HIGH', 'MEDIUM', 'LOW')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Caché que sobrevive a los arranques en frío del Worker: el token de Twitch
-- (IGDB) y las recomendaciones de 24 h.
CREATE TABLE kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL -- epoch ms
);

-- Id de IsThereAnyDeal por título (en minúsculas). itad_id NULL = ITAD no lo
-- conoce (se vuelve a preguntar a los 7 días). Sin esta caché, una wishlist
-- grande pasa del límite de 50 subrequests por invocación.
CREATE TABLE itad_ids (
  title_key TEXT PRIMARY KEY,
  itad_id TEXT,
  checked_at INTEGER NOT NULL -- epoch ms
);
