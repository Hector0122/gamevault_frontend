# gamevault — PWA

La app en React DOM + Vite + vite-plugin-pwa, servida por el mismo Worker (`../worker`), como viñeta.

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
| `src/types.ts` | tipos de la API del Worker |
| `src/tokens.css`, `src/fonts/` | copias de [arcd_kit](https://github.com/Hector0122/arcd_kit) (colores, escalas, fuentes woff2): no se editan, se vuelven a copiar del kit |
| `src/index.css` | estilos de la app sobre las variables del kit (`<html data-app="gamevault" data-theme="dark">`) |

La versión (`git describe`, o `VITE_APP_VERSION`) se ve al pie del Dashboard.
