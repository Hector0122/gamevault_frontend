# gamevault — PWA

La app en React DOM + Vite + vite-plugin-pwa, servida por el mismo Worker (`../worker`), como viñeta.
Reemplaza a la app React Native de `../src` (que sigue ahí hasta que la PWA esté en uso).

```sh
pnpm install
pnpm test        # vitest: filtros, orden, dashboard, CSV, router y cambios sin señal
pnpm build       # tsc -b + vite build → dist/ (lo sirve el Worker)
pnpm dev         # http://localhost:5173, /api va a `pnpm dev` de ../worker (o a GAMEVAULT_API)
```

| Archivo | Qué hay |
|---|---|
| `src/store.ts` | la biblioteca completa en memoria + localStorage; cambios sin señal pendientes |
| `src/lib.ts` | filtros, orden, facets, dashboard y CSV (antes SQL del server) |
| `src/api.ts`, `src/llave.ts` | llamadas a `/api` con la llave personal, que se pide una vez |
| `src/router.ts` | rutas con URL (`/`, `/buscar?q=`, `/juego/:externalId`, `/ofertas`, `/dashboard`) |
| `src/screens/` | Biblioteca, Buscar, Detalle, Ofertas, Dashboard y la pantalla de la llave |
| `src/types.ts` | copiado de `../src/types` |

La versión (`git describe`, o `VITE_APP_VERSION`) se ve al pie del Dashboard.
