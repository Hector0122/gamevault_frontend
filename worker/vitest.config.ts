import { defineConfig } from 'vitest/config'

// Tests en Node, como vibes: el handler del Worker se llama directo con un D1
// falso sobre node:sqlite (test/fakes.ts) que corre las migraciones reales.
// `globals` deja los specs copiados del backend Nest (describe/it/expect) tal cual.
// `cloudflare:workers` (la clase del service binding de Vital) solo existe en el runtime.
export default defineConfig({
  resolve: { alias: { 'cloudflare:workers': new URL('./test/shims/cloudflare-workers.ts', import.meta.url).pathname } },
  test: { include: ['test/**/*.test.ts'], environment: 'node', globals: true },
})
