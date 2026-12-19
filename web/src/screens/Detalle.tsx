import { mdiArrowLeft } from '@mdi/js'
import { useEffect, useState } from 'react'
import * as api from '../api'
import { Cover, Spinner, Stars } from '../components'
import { Icon } from '../Icon'
import { fmtDate, fmtMinutes, igdbToGame, STATUSES, statusLabel, storeLabel, STORES, storesOf } from '../lib'
import { back } from '../router'
import { addGame, updateGame, useLibrary } from '../store'
import { Toast } from '../toast'
import type { Game, GameStatus, Store, UserGame } from '../types'
import { fromSearchCache } from './Buscar'

/** Desde la biblioteca (editable) o desde la búsqueda (agregar). */
export function Detalle({ externalId }: { externalId: number }) {
  const lib = useLibrary()
  const userGame = lib.games.find((g) => g.game.externalId === externalId)
  const [remote, setRemote] = useState<Game | null>(() => {
    const r = fromSearchCache(externalId)
    return r ? igdbToGame(r) : null
  })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (userGame || remote || !lib.loaded) return
    api.getIgdbGame(externalId).then(
      (r) => setRemote(igdbToGame(r)),
      (e: Error) => setError(e.message),
    )
  }, [externalId, userGame, remote, lib.loaded])

  const game = userGame?.game ?? remote
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    )
  if (!game) return <Spinner label="Cargando juego…" />
  // key: si el juego entra a la biblioteca, el formulario arranca con sus datos.
  return <Ficha key={userGame?.id ?? 'nuevo'} game={game} userGame={userGame} />
}

function Ficha({ game, userGame }: { game: Game; userGame?: UserGame }) {
  const [status, setStatus] = useState<GameStatus>(userGame?.status ?? 'OWNED')
  const [rating, setRating] = useState(userGame?.rating ?? 0)
  const [hours, setHours] = useState(userGame?.hoursPlayed == null ? '' : String(userGame.hoursPlayed))
  const [notes, setNotes] = useState(userGame?.notes ?? '')
  const [stores, setStores] = useState<Store[]>(userGame ? storesOf(userGame) : [])
  const [storeNote, setStoreNote] = useState(userGame?.storeNote ?? '')
  // En el orden fijo de STORES, como lo guarda el Worker.
  const toggleStore = (s: Store) => setStores((prev) => STORES.map((x) => x.key).filter((k) => (k === s ? !prev.includes(s) : prev.includes(k))))
  const [saving, setSaving] = useState(false)
  const year = game.releaseDate ? new Date(game.releaseDate).getUTCFullYear() : null
  const ttb = [
    ['Rápido', game.timeToBeatHastly],
    ['Normal', game.timeToBeatNormally],
    ['Completista', game.timeToBeatCompletely],
  ] as const

  async function save() {
    setSaving(true)
    try {
      if (userGame) {
        const h = parseFloat(hours.replace(',', '.'))
        if (hours.trim() && (isNaN(h) || h < 0)) throw new Error('Las horas deben ser un número válido')
        await updateGame(userGame.gameId, {
          status,
          rating: rating || null,
          notes: notes.trim() || null,
          stores,
          storeNote: storeNote.trim() || null,
          ...(hours.trim() ? { hoursPlayed: h } : {}),
        })
        Toast.show({ text1: `${game.title} actualizado` })
      } else {
        await addGame(game.externalId, status, stores.length ? stores : undefined)
        Toast.show({ text1: `${game.title} agregado como "${statusLabel(status)}"` })
      }
      back()
    } catch (e) {
      Toast.show({ type: 'error', text1: e instanceof Error ? e.message : 'No se pudo guardar' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <article className="detalle">
      <button type="button" className="boton icono volver" onClick={back} aria-label="Volver">
        <Icon path={mdiArrowLeft} />
      </button>
      <div className="detalle-portada">
        <Cover url={game.coverUrl} title={game.title} className="portada grande" />
      </div>
      <div className="detalle-cuerpo">
        <h1 className="detalle-titulo">
          {game.title}
          {userGame && <span className="en-coleccion">En colección ✓</span>}
        </h1>
        {year && <p className="tenue">Lanzamiento: {year}</p>}
        {game.genres.length > 0 && (
          <div className="plataformas">
            {game.genres.map((g) => (
              <span key={g} className="etiqueta acento">
                {g}
              </span>
            ))}
          </div>
        )}
        {game.platforms.length > 0 && (
          <section>
            <h2 className="rotulo">Plataformas</h2>
            <p>{game.platforms.join(', ')}</p>
          </section>
        )}
        {game.description && (
          <section>
            <h2 className="rotulo">Sinopsis</h2>
            <p className="sinopsis">{game.description}</p>
          </section>
        )}
        {ttb.some(([, m]) => m) && (
          <section>
            <h2 className="rotulo">Duración estimada</h2>
            <p>{ttb.filter(([, m]) => m).map(([l, m]) => `${l}: ${fmtMinutes(m!)}`).join(' · ')}</p>
          </section>
        )}

        <form
          className="formulario"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          {userGame && (
            <>
              <div className="campo">
                <span className="rotulo">Calificación</span>
                <Stars rating={rating} onChange={setRating} />
              </div>
              <label className="campo">
                <span className="rotulo">Horas jugadas</span>
                <input className="entrada" inputMode="decimal" placeholder="0" value={hours} onChange={(e) => setHours(e.target.value)} />
              </label>
              <label className="campo">
                <span className="rotulo">Notas</span>
                <textarea className="entrada" rows={3} placeholder="Notas personales…" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
              <div className="campo">
                <span className="rotulo">Fechas</span>
                <p className="tenue">
                  {userGame.startedAt || userGame.completedAt
                    ? [userGame.startedAt && `Iniciado: ${fmtDate(userGame.startedAt)}`, userGame.completedAt && `Completado: ${fmtDate(userGame.completedAt)}`].filter(Boolean).join(' | ')
                    : 'Sin registrar'}
                </p>
              </div>
            </>
          )}
          <fieldset className="campo">
            <legend className="rotulo">Estado</legend>
            <div className="chips">
              {STATUSES.map((s) => (
                <button key={s.key} type="button" className={`chip estado-${s.key}`} aria-pressed={status === s.key} onClick={() => setStatus(s.key)}>
                  {s.label}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="campo">
            <label className="rotulo" htmlFor="agregar-tienda">
              ¿Dónde lo tienes?
            </label>
            {/* Un select para agregar y etiquetas con × para quitar: caben varias tiendas sin una fila de chips. */}
            <select
              id="agregar-tienda"
              className="entrada"
              value=""
              onChange={(e) => e.target.value && toggleStore(e.target.value as Store)}
              disabled={stores.length === STORES.length}
            >
              <option value="">{stores.length ? 'Agregar otra tienda…' : 'Elige la tienda…'}</option>
              {STORES.filter((s) => !stores.includes(s.key)).map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
            {stores.length > 0 && (
              <div className="plataformas">
                {stores.map((s) => (
                  <button key={s} type="button" className="etiqueta tienda quitar" onClick={() => toggleStore(s)} aria-label={`Quitar ${storeLabel(s)}`}>
                    {storeLabel(s)} ×
                  </button>
                ))}
              </div>
            )}
            {stores.length > 1 && (
              <p className="repetido" role="status">
                Lo tienes en {stores.length} tiendas: {stores.map(storeLabel).join(', ')}
              </p>
            )}
          </div>
          {userGame && (
            <label className="campo">
              <span className="rotulo">Nota de tienda</span>
              <input className="entrada" maxLength={500} placeholder="Ej. GOG: gratis con Prime" value={storeNote} onChange={(e) => setStoreNote(e.target.value)} />
            </label>
          )}
          <button type="submit" className="boton primario ancho" disabled={saving}>
            {saving ? 'Guardando…' : userGame ? 'Guardar cambios' : 'Agregar a colección'}
          </button>
        </form>
      </div>
    </article>
  )
}
