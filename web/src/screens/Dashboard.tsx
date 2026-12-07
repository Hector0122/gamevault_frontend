import { mdiClockOutline } from '@mdi/js'
import { useMemo } from 'react'
import { Spinner } from '../components'
import { Icon } from '../Icon'
import { dashboard } from '../lib'
import { guardarLlave } from '../llave'
import { clearLocal, useLibrary } from '../store'

const CARDS = [
  { key: 'total', label: 'Total' },
  { key: 'WISHLIST', label: 'Deseados' },
  { key: 'OWNED', label: 'Comprados' },
  { key: 'PLAYING', label: 'Jugando' },
  { key: 'COMPLETED', label: 'Completados' },
  { key: 'DROPPED', label: 'Abandonados' },
] as const

export function Dashboard() {
  const lib = useLibrary()
  const stats = useMemo(() => dashboard(lib.games), [lib.games])
  if (!lib.loaded) return <Spinner label="Cargando…" />

  return (
    <>
      <header className="encabezado">
        <h1>Dashboard</h1>
      </header>
      {lib.offline && <p className="aviso">Sin conexión: datos de la última copia guardada.</p>}
      <ul className="estadisticas">
        {CARDS.map(({ key, label }) => (
          <li key={key} className={`estadistica estado-${key}`}>
            <strong className="display">{stats[key]}</strong>
            <span className="rotulo">{label}</span>
          </li>
        ))}
      </ul>
      <section className="tarjeta pendiente">
        <Icon path={mdiClockOutline} size={28} />
        <div>
          <h2>Tiempo restante estimado</h2>
          <p className="tenue">Deseados, comprados y jugando, según la duración normal de IGDB</p>
        </div>
        <strong className="display">{stats.estimatedHoursRemaining} h</strong>
      </section>
      <button
        type="button"
        className="boton peligro"
        onClick={() => {
          clearLocal()
          guardarLlave(null)
        }}
      >
        Olvidar la llave en este dispositivo
      </button>
      <p className="version">GameVault {import.meta.env.VITE_APP_VERSION}</p>
    </>
  )
}
