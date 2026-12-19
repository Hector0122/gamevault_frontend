# GameVault 🎮

Tu backlog de videojuegos: qué tienes, qué quieres y cuándo comprarlo más barato.
Es una PWA (se instala desde el navegador) en **https://gamevault.hectorparamo.workers.dev**.

## Por qué existe

Entre wishlists de Steam, notas sueltas y "algún día lo juego", la mayoría de la gente pierde de vista qué tiene pendiente y cuándo vale la pena comprarlo. GameVault junta las tres cosas: **biblioteca con estados reales** (wishlist, jugando, completado, abandonado), **precios de varias tiendas** para saber cuándo hay oferta, y **recomendaciones con IA** basadas en lo que ya jugaste y te gustó, no un top genérico.

## Features

- 🎮 Biblioteca con estado (wishlist/comprado/jugando/completado/abandonado), rating, horas, notas y prioridad de backlog
- 🏪 En qué tienda(s) tienes cada juego (Steam, Epic, GOG, PlayStation, Nintendo…), con aviso cuando lo tienes repetido
- 🔍 Búsqueda con metadata real (portada, tiempo estimado para completarlo, géneros) vía IGDB
- 💰 Mejor precio de tu wishlist entre tiendas (IsThereAnyDeal)
- 🤖 Recomendaciones con IA (Groq) a partir de tus juegos completados
- 📊 Dashboard con estadísticas de tu biblioteca
- 📥 Exportar tu biblioteca a CSV
- 📴 Funciona sin señal: la biblioteca vive en el dispositivo y los cambios se mandan al volver la conexión

## Cómo está hecho

| Carpeta | Qué hay |
|---|---|
| [`web/`](web/README.md) | la PWA: React DOM + Vite + vite-plugin-pwa |
| [`worker/`](worker/README.md) | Cloudflare Worker con D1: la API (`/api/*`) y sirve la PWA compilada (`web/dist`) |

No hay usuarios ni login: todo `/api/*` exige una llave personal (`SYNC_TOKEN`), que la PWA pide una vez y guarda en el dispositivo.

## Correr en local

Requiere Node 26 y pnpm 12.

```sh
cd worker
pnpm install
cp .dev.vars.example .dev.vars   # pon una SYNC_TOKEN cualquiera (y las llaves de IGDB/ITAD/Groq si las tienes)
pnpm migrate:local               # crea la D1 local
pnpm build:web                   # compila la PWA en ../web/dist
pnpm dev                         # http://localhost:8787: entra con la SYNC_TOKEN de .dev.vars
```

Para trabajar en la PWA con recarga en caliente, deja `pnpm dev` del Worker corriendo y en otra terminal:

```sh
cd web
pnpm install
pnpm dev                         # http://localhost:5173, /api va al Worker local
```

Pruebas: `pnpm test` en `web/` y `pnpm typecheck && pnpm test` en `worker/` (lo mismo corre en CI en cada PR).

## Desplegar

Desde `worker/`, con `wrangler login` hecho:

```sh
pnpm migrate:remote   # solo si hay migraciones nuevas en worker/migrations
pnpm deploy           # compila la PWA y hace wrangler deploy
```

Secretos del Worker (`wrangler secret put <NOMBRE>`): `SYNC_TOKEN`, `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET`, `ISTHEREANYDEAL_API_KEY`, `GROQ_API_KEY`.

## Licencia

MIT — ver [LICENSE](LICENSE)
