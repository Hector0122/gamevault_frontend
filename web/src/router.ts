import { useSyncExternalStore } from 'react'

// Rutas con URL de verdad (se pueden recargar y el botón atrás de Android
// funciona), sin librería: history.pushState + popstate. Igual que veya.
export type Ruta =
  | { p: 'biblioteca' }
  | { p: 'buscar'; q?: string }
  | { p: 'juego'; id: number } // externalId de IGDB
  | { p: 'ofertas' }
  | { p: 'dashboard' }

export function parse(pathname: string, search = ''): Ruta {
  const juego = /^\/juego\/(\d+)\/?$/.exec(pathname)
  if (juego) return { p: 'juego', id: Number(juego[1]) }
  if (pathname === '/buscar') {
    const q = new URLSearchParams(search).get('q')
    return q ? { p: 'buscar', q } : { p: 'buscar' }
  }
  if (pathname === '/ofertas') return { p: 'ofertas' }
  if (pathname === '/dashboard') return { p: 'dashboard' }
  return { p: 'biblioteca' }
}

export function href(r: Ruta): string {
  switch (r.p) {
    case 'juego':
      return `/juego/${r.id}`
    case 'buscar':
      return r.q ? `/buscar?q=${encodeURIComponent(r.q)}` : '/buscar'
    case 'ofertas':
      return '/ofertas'
    case 'dashboard':
      return '/dashboard'
    default:
      return '/'
  }
}

const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((f) => f())
const profundidad = () => (history.state as { i?: number } | null)?.i ?? 0

export function navigate(r: Ruta, { replace = false } = {}) {
  const url = href(r)
  if (replace) history.replaceState({ i: profundidad() }, '', url)
  else {
    history.pushState({ i: profundidad() + 1 }, '', url)
    scrollTo(0, 0)
  }
  avisar()
}

/** Atrás dentro de la app; si se entró directo a esta URL, a la biblioteca. */
export function back() {
  if (profundidad() > 0) history.back()
  else navigate({ p: 'biblioteca' }, { replace: true })
}

let actual = { key: '', ruta: { p: 'biblioteca' } as Ruta }
function leer(): Ruta {
  const key = location.pathname + location.search
  if (key !== actual.key) actual = { key, ruta: parse(location.pathname, location.search) }
  return actual.ruta
}

export function useRuta(): Ruta {
  return useSyncExternalStore((f) => {
    oyentes.add(f)
    addEventListener('popstate', f)
    return () => {
      oyentes.delete(f)
      removeEventListener('popstate', f)
    }
  }, leer)
}

/** Props de un <a> que navega dentro de la app (y deja abrir en otra pestaña con Ctrl/⌘). */
export function enlace(r: Ruta) {
  return {
    href: href(r),
    onClick: (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; button: number; preventDefault: () => void }) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
      e.preventDefault()
      navigate(r)
    },
  }
}
