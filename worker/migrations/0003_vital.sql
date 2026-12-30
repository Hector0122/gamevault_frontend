-- Sesiones de juego que llegan de Vital (un registro de Vital = una sesión, ref = id del
-- registro). Se guardan los minutos que ya se sumaron a hours_played: así una edición
-- suma solo la diferencia, un reintento no suma nada y un borrado resta lo que se sumó.
CREATE TABLE vital_sesiones (
  ref TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  minutos INTEGER NOT NULL,
  fecha TEXT,
  actualizado TEXT NOT NULL
);
