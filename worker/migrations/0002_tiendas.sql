-- En qué tienda(s) tienes cada juego (Steam, GOG, Epic…), para no comprar dos
-- veces el mismo. Los juegos que ya estaban quedan sin tienda ('[]').
ALTER TABLE user_games ADD COLUMN stores TEXT NOT NULL DEFAULT '[]'; -- JSON: ["STEAM", "GOG"]
ALTER TABLE user_games ADD COLUMN store_note TEXT;
