# gamevault — Worker

API de gamevault en un Cloudflare Worker con D1 (reemplaza al Express + Postgres
de Railway). Sin usuarios ni login: todo `/api/*` exige la llave personal
`Authorization: Bearer <SYNC_TOKEN>`. El mismo Worker sirve la PWA (`../web/dist`) en el resto de las rutas, como viñeta.

```sh
pnpm install
pnpm test            # vitest: D1 falso sobre node:sqlite con las migraciones reales
pnpm typecheck
pnpm migrate:local   # D1 local para wrangler dev
cp .dev.vars.example .dev.vars   # pon una SYNC_TOKEN cualquiera (y las llaves si las tienes)
pnpm build:web      # compila la PWA en ../web/dist
pnpm dev             # http://localhost:8787 (PWA) y /api/...
```

| Ruta | Qué hace |
|---|---|
| `GET /api/search?q=&offset=` | búsqueda en IGDB (igual que antes) |
| `GET /api/igdb/:externalId` | detalle de un juego de IGDB |
| `GET /api/games` | toda la biblioteca (UserGame con `game`), la más reciente primero |
| `POST /api/games` `{ externalId, status?, stores? }` | agrega desde IGDB (o cambia el estado, y las tiendas si llegan, si ya estaba) |
| `PATCH /api/games/:gameId` `{ status?, hoursPlayed?, rating?, notes?, priority?, stores?, storeNote? }` | cambia solo esos campos. `stores`: lista de `STEAM`, `EPIC`, `GOG`, `PLAYSTATION`, `NINTENDO`, `XBOX`, `AMAZON`, `UBISOFT`, `EA`, `BATTLENET`, `ITCH`, `OTHER` |
| `DELETE /api/games/:gameId` | quita de la biblioteca |
| `GET /api/deals/wishlist` | mejor precio de cada juego deseado (ITAD); `incomplete: true` = vuelve a pedir |
| `GET /api/deals[?refresh]` | 12 recomendaciones de Groq con portada y precio, guardadas 24 h |

Filtros, orden, dashboard y exportar se hacen en el cliente (la biblioteca completa cabe en memoria).

| Archivo | Qué hay |
|---|---|
| `src/index.ts` | rutas, llave y validación |
| `src/library.ts` | biblioteca en D1 (SQL directo, misma forma que Prisma) |
| `src/igdb.ts`, `src/deals.ts`, `src/groq.ts` | portados del server; token de Twitch e ids de ITAD guardados en D1 |
| `src/recommendations.ts` | recomendaciones y ofertas de la wishlist |
| `migrations/` | esquema D1 (`wrangler d1 migrations apply`) |
| `scripts/railway-to-d1.ts` | baja tu biblioteca del backend de Railway y genera el SQL para D1 |

Secretos (`wrangler secret put`): `SYNC_TOKEN`, `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET`, `ISTHEREANYDEAL_API_KEY`, `GROQ_API_KEY`.
Los pasos para crear la D1, migrar y desplegar están en la descripción del PR que agregó esta carpeta.
