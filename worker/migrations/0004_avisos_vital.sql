-- Lo que GameVault le avisa a Vital (botón Jugué, terminar un juego) y Vital no recibió
-- todavía. Se reintenta al abrir la biblioteca (GET /api/games). `aviso` es el JSON tal cual.
CREATE TABLE vital_avisos_pendientes (
  ref TEXT PRIMARY KEY,
  aviso TEXT NOT NULL,
  intentos INTEGER NOT NULL DEFAULT 0,
  actualizado TEXT NOT NULL
);
