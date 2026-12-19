import { mdiCheck, mdiPlus } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../api'
import { Cover, Spinner } from '../components'
import { Icon } from '../Icon'
import { coverBig, STATUSES, statusLabel, tengoEn } from '../lib'
import { enlace, navigate } from '../router'
import { addGame, useLibrary } from '../store'
import { Toast } from '../toast'
import type { GameStatus, IGDBGameResult } from '../types'

// La última búsqueda sobrevive a ir al detalle y volver.
let cache: { q: string; results: IGDBGameResult[]; more: boolean } = { q: '', results: [], more: false }
/** El detalle de un resultado ya buscado no vuelve a pedirse a IGDB. */
export const fromSearchCache = (id: number) => cache.results.find((r) => r.id === id)

export function Buscar({ q = '' }: { q?: string }) {
  const lib = useLibrary()
  // externalId → texto con sus tiendas, para ver de un vistazo dónde ya lo tienes.
  const owned = useMemo(() => new Map(lib.games.map((g) => [g.game.externalId, tengoEn(g)])), [lib.games])
  const [text, setText] = useState(q)
  const [state, setState] = useState(cache.q === q ? cache : { q, results: [], more: false })
  const [loading, setLoading] = useState<'nuevo' | 'mas' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState<number | null>(null)
  const token = useRef(0)

  // Cada búsqueda lleva un número: una respuesta vieja que llega tarde no pisa a la nueva.
  async function run(offset: number) {
    const mine = ++token.current
    setLoading(offset ? 'mas' : 'nuevo')
    setError(null)
    try {
      const data = await api.searchGames(q, offset)
      if (mine !== token.current) return
      const next = { q, results: offset ? [...state.results, ...data] : data, more: data.length === 20 }
      cache = next
      setState(next)
    } catch (e) {
      if (mine === token.current) setError(e instanceof Error ? e.message : 'Error al buscar')
    } finally {
      if (mine === token.current) setLoading(null)
    }
  }

  useEffect(() => {
    setText(q)
    if (q && cache.q !== q) void run(0)
    else setState(cache.q === q ? cache : { q, results: [], more: false })
  }, [q])

  async function quickAdd(r: IGDBGameResult, status: GameStatus) {
    setPicking(null)
    try {
      await addGame(r.id, status)
      Toast.show({ text1: `${r.name} agregado como "${statusLabel(status)}"` })
    } catch (e) {
      Toast.show({ type: 'error', text1: e instanceof Error ? e.message : 'No se pudo agregar' })
    }
  }

  return (
    <>
      <header className="encabezado">
        <h1>Buscar</h1>
      </header>
      <form
        className="buscador"
        onSubmit={(e) => {
          e.preventDefault()
          const t = text.trim()
          if (!t) return
          if (t === q) void run(0)
          else navigate({ p: 'buscar', q: t }, { replace: !!q })
        }}
      >
        <input type="search" className="entrada" placeholder="Buscar por nombre…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Nombre del juego" autoFocus={!q} enterKeyHint="search" />
        <button type="submit" className="boton primario" disabled={!text.trim() || loading === 'nuevo'}>
          Buscar
        </button>
      </form>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading === 'nuevo' ? (
        <Spinner label="Buscando…" />
      ) : q && state.results.length === 0 && !error ? (
        <p className="vacio">Sin resultados para “{q}”.</p>
      ) : (
        <ul className="rejilla">
          {state.results.map((r) => (
            <li key={r.id} className="carta">
              <a {...enlace({ p: 'juego', id: r.id })} className="carta-enlace">
                <Cover url={coverBig(r.cover?.url)} title={r.name} />
                <span className="carta-titulo">{r.name}</span>
                {r.first_release_date && <span className="carta-anio">{new Date(r.first_release_date * 1000).getUTCFullYear()}</span>}
              </a>
              {owned.has(r.id) ? (
                <span className="carta-tengo" aria-label={owned.get(r.id)} title={owned.get(r.id)}>
                  <Icon path={mdiCheck} size={18} />
                </span>
              ) : (
                <button type="button" className="carta-mas" aria-label={`Agregar ${r.name}`} aria-expanded={picking === r.id} onClick={() => setPicking(picking === r.id ? null : r.id)}>
                  <Icon path={mdiPlus} size={20} />
                </button>
              )}
              {picking === r.id && (
                <div className="selector" role="menu" aria-label={`Agregar ${r.name} como`}>
                  {STATUSES.map((s) => (
                    <button key={s.key} type="button" role="menuitem" className={`chip estado-${s.key}`} onClick={() => quickAdd(r, s.key)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {state.more && loading !== 'nuevo' && (
        <button type="button" className="boton ancho" onClick={() => run(state.results.length)} disabled={loading === 'mas'}>
          {loading === 'mas' ? 'Cargando…' : 'Cargar más'}
        </button>
      )}
    </>
  )
}
