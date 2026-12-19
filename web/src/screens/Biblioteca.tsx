import { mdiFileExportOutline, mdiRefresh } from '@mdi/js'
import { useMemo, useState } from 'react'
import { Cover, DeleteButton, Spinner, Stars, StatusSelect } from '../components'
import { Icon } from '../Icon'
import { enVariasTiendas, facets, filterAndSort, PRIORITIES, STATUSES, storeLabel, storesOf, toCsv, type Filters, type SortKey, type StoreFilter } from '../lib'
import { enlace } from '../router'
import { refresh, removeGame, updateGame, useLibrary } from '../store'
import { Toast } from '../toast'
import type { GamePatch, Priority, UserGame } from '../types'

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'recent', label: 'Reciente' },
  { key: 'title', label: 'A-Z' },
  { key: 'hours', label: 'Horas' },
  { key: 'rating', label: 'Rating' },
]

// Los filtros sobreviven a ir al detalle y volver.
let savedFilters: Filters = { search: '', status: null, platform: null, genre: null, store: null, sort: 'recent' }

const fail = (text1: string) => () => Toast.show({ type: 'error', text1 })

function download(csv: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = `biblioteca_${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function Biblioteca() {
  const lib = useLibrary()
  const [f, setF] = useState(savedFilters)
  const set = (patch: Partial<Filters>) => setF((prev) => (savedFilters = { ...prev, ...patch }))
  const shown = useMemo(() => filterAndSort(lib.games, f), [lib.games, f])
  const { platforms, genres, stores } = useMemo(() => facets(lib.games), [lib.games])

  if (!lib.loaded) return <Spinner label="Cargando biblioteca…" />

  return (
    <>
      <header className="encabezado">
        <h1>
          Biblioteca{' '}
          <span className="contador">
            {shown.length}/{lib.games.length}
          </span>
        </h1>
        <div className="acciones">
          <button type="button" className="boton icono" onClick={() => refresh().catch((e: Error) => fail(e.message)())} disabled={lib.loading} aria-label="Recargar">
            <Icon path={mdiRefresh} className={lib.loading ? 'girando' : undefined} />
          </button>
          <button type="button" className="boton" onClick={() => download(toCsv(shown))} disabled={shown.length === 0}>
            <Icon path={mdiFileExportOutline} size={18} /> CSV
          </button>
        </div>
      </header>

      {(lib.offline || lib.pending > 0) && (
        <p className="aviso" role="status">
          {lib.offline ? 'Sin conexión: ves la última copia guardada.' : ''}
          {lib.pending > 0 ? ` ${lib.pending} cambio${lib.pending > 1 ? 's' : ''} por sincronizar.` : ''}
        </p>
      )}

      {lib.games.length === 0 ? (
        <p className="vacio">
          Aún no tienes juegos. Busca y agrega desde <a {...enlace({ p: 'buscar' })}>Buscar</a>.
        </p>
      ) : (
        <>
          <div className="filtros">
            <input type="search" className="entrada" placeholder="Buscar en biblioteca…" value={f.search} onChange={(e) => set({ search: e.target.value })} aria-label="Buscar en biblioteca" />
            <div className="chips" role="group" aria-label="Estado">
              <button type="button" className="chip" aria-pressed={f.status === null} onClick={() => set({ status: null })}>
                Todos
              </button>
              {STATUSES.map((s) => (
                <button key={s.key} type="button" className={`chip estado-${s.key}`} aria-pressed={f.status === s.key} onClick={() => set({ status: f.status === s.key ? null : s.key })}>
                  {s.label}
                </button>
              ))}
            </div>
            <div className="selects">
              <select className="entrada" value={f.platform ?? ''} onChange={(e) => set({ platform: e.target.value || null })} aria-label="Plataforma">
                <option value="">Plataforma</option>
                {platforms.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              <select className="entrada" value={f.genre ?? ''} onChange={(e) => set({ genre: e.target.value || null })} aria-label="Género">
                <option value="">Género</option>
                {genres.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              <select className="entrada" value={f.store ?? ''} onChange={(e) => set({ store: (e.target.value || null) as StoreFilter | null })} aria-label="Tienda">
                <option value="">Tienda</option>
                {stores.map((s) => (
                  <option key={s} value={s}>
                    {storeLabel(s)}
                  </option>
                ))}
                <option value="MANY">En varias tiendas</option>
                <option value="NONE">Sin tienda</option>
              </select>
              <select className="entrada" value={f.sort} onChange={(e) => set({ sort: e.target.value as SortKey })} aria-label="Ordenar">
                {SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="vacio">Ningún juego coincide con los filtros.</p>
          ) : (
            <ul className="lista">
              {shown.map((ug) => (
                <GameRow key={ug.id} ug={ug} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}

function GameRow({ ug }: { ug: UserGame }) {
  const [editing, setEditing] = useState<null | 'hours' | 'notes'>(null)
  const [text, setText] = useState('')
  const save = (patch: GamePatch, msg: string) => updateGame(ug.gameId, patch).catch(fail(msg))
  const link = enlace({ p: 'juego', id: ug.game.externalId })
  const plats = ug.game.platforms
  const tiendas = storesOf(ug)

  function commit() {
    if (editing === 'hours') {
      const hours = parseFloat(text.replace(',', '.'))
      if (isNaN(hours) || hours < 0) return Toast.show({ type: 'error', text1: 'Ingresa un número válido' })
      save({ hoursPlayed: hours }, 'No se pudieron guardar las horas')
    } else save({ notes: text.trim() || null }, 'No se pudieron guardar las notas')
    setEditing(null)
  }

  return (
    <li className="juego">
      <a {...link} className="juego-portada" tabIndex={-1} aria-hidden="true">
        <Cover url={ug.game.coverUrl} title={ug.game.title} />
      </a>
      <div className="juego-info">
        <a {...link} className="juego-titulo">
          {ug.game.title}
        </a>
        <Stars rating={ug.rating ?? 0} label={`Calificación de ${ug.game.title}`} onChange={(r) => save({ rating: r || null }, 'No se pudo guardar la calificación')} />
        {plats.length > 0 && (
          <div className="plataformas">
            {plats.slice(0, 2).map((p) => (
              <span key={p} className="etiqueta">
                {p}
              </span>
            ))}
            {plats.length > 2 && <span className="mas">+{plats.length - 2}</span>}
          </div>
        )}
        {tiendas.length > 0 && (
          <div className="plataformas" aria-label={`Tiendas de ${ug.game.title}`}>
            {tiendas.map((s) => (
              <span key={s} className="etiqueta tienda">
                {storeLabel(s)}
              </span>
            ))}
            {enVariasTiendas(ug) && <span className="etiqueta repetido">Repetido</span>}
          </div>
        )}
        <div className="controles">
          <StatusSelect value={ug.status} label={`Estado de ${ug.game.title}`} onChange={(status) => save({ status }, 'No se pudo cambiar el estado')} />
          <select
            className={`chip prioridad-${ug.priority ?? 'NINGUNA'}`}
            value={ug.priority ?? ''}
            aria-label={`Prioridad de ${ug.game.title}`}
            onChange={(e) => save({ priority: (e.target.value || null) as Priority | null }, 'No se pudo cambiar la prioridad')}
          >
            {PRIORITIES.map((p) => (
              <option key={p.label} value={p.key ?? ''}>
                {p.label}
              </option>
            ))}
          </select>
          {editing === 'hours' ? null : (
            <button type="button" className="chip" onClick={() => (setEditing('hours'), setText(String(ug.hoursPlayed ?? '')))} aria-label={`Horas jugadas de ${ug.game.title}: ${ug.hoursPlayed ?? 0}. Editar`}>
              {ug.hoursPlayed ?? 0} h
            </button>
          )}
        </div>
        {editing ? (
          <form
            className="edicion"
            onSubmit={(e) => {
              e.preventDefault()
              commit()
            }}
          >
            <input
              className="entrada"
              autoFocus
              inputMode={editing === 'hours' ? 'decimal' : 'text'}
              placeholder={editing === 'hours' ? 'Horas' : 'Notas…'}
              aria-label={editing === 'hours' ? 'Horas jugadas' : 'Notas'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
            />
            <button type="submit" className="boton primario chico">
              OK
            </button>
            <button type="button" className="boton chico" onClick={() => setEditing(null)}>
              Cancelar
            </button>
          </form>
        ) : (
          <button type="button" className={`notas${ug.notes ? '' : ' vacias'}`} onClick={() => (setEditing('notes'), setText(ug.notes ?? ''))}>
            {ug.notes || 'Notas…'}
          </button>
        )}
      </div>
      <div className="juego-borrar">
        <DeleteButton title={ug.game.title} onConfirm={() => removeGame(ug.gameId).catch(fail('No se pudo eliminar. Revisa tu conexión.'))} />
      </div>
    </li>
  )
}
