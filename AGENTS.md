# GameVault — guía para agentes

GameVault es una PWA (`web/`, React DOM + Vite) servida por un Cloudflare Worker con D1 (`worker/`).
En producción: https://gamevault.hectorparamo.workers.dev

- Cómo correr, probar y desplegar: [README.md](README.md).
- Detalle de la PWA (archivos, pruebas): [web/README.md](web/README.md).
- Detalle del Worker (rutas de la API, secretos, migraciones): [worker/README.md](worker/README.md).

`web/` y `worker/` son proyectos pnpm independientes (cada uno con su lockfile). Antes de un PR:
`pnpm test && pnpm build` en `web/` y `pnpm typecheck && pnpm test` en `worker/`.
