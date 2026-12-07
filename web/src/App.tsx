import { mdiBookshelf, mdiChartBox, mdiMagnify, mdiTagMultiple } from '@mdi/js'
import { useEffect } from 'react'
import { Icon } from './Icon'
import { useLlave } from './llave'
import { enlace, useRuta, type Ruta } from './router'
import { Biblioteca } from './screens/Biblioteca'
import { Buscar } from './screens/Buscar'
import { Dashboard } from './screens/Dashboard'
import { Detalle } from './screens/Detalle'
import { Llave } from './screens/Llave'
import { Ofertas } from './screens/Ofertas'
import { refresh } from './store'
import { Toast } from './toast'

const TABS: { ruta: Ruta; label: string; icon: string }[] = [
  { ruta: { p: 'biblioteca' }, label: 'Biblioteca', icon: mdiBookshelf },
  { ruta: { p: 'buscar' }, label: 'Buscar', icon: mdiMagnify },
  { ruta: { p: 'ofertas' }, label: 'Ofertas', icon: mdiTagMultiple },
  { ruta: { p: 'dashboard' }, label: 'Dashboard', icon: mdiChartBox },
]

export function App() {
  const llave = useLlave()
  const ruta = useRuta()

  // La biblioteca se baja al entrar; las pantallas leen del store.
  useEffect(() => {
    if (llave) refresh().catch((e: Error) => Toast.show({ type: 'error', text1: e.message }))
  }, [llave])

  if (!llave) return <Llave />
  const activa = ruta.p === 'juego' ? null : ruta.p
  return (
    <div className="app">
      <nav className="tabs" aria-label="Secciones">
        <span className="marca display">
          <img src="/icono-192.png" alt="" width={28} height={28} /> GameVault
        </span>
        {TABS.map((t) => (
          <a key={t.ruta.p} {...enlace(t.ruta)} className="tab" aria-current={activa === t.ruta.p ? 'page' : undefined}>
            <Icon path={t.icon} />
            <span>{t.label}</span>
          </a>
        ))}
      </nav>
      <main className="pantalla">
        {ruta.p === 'biblioteca' && <Biblioteca />}
        {ruta.p === 'buscar' && <Buscar q={ruta.q} />}
        {ruta.p === 'juego' && <Detalle externalId={ruta.id} />}
        {ruta.p === 'ofertas' && <Ofertas />}
        {ruta.p === 'dashboard' && <Dashboard />}
      </main>
    </div>
  )
}
