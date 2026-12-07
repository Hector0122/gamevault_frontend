import { mdiFire, mdiRefresh } from '@mdi/js'
import { useEffect, useState, type ReactNode } from 'react'
import * as api from '../api'
import { Cover, Spinner } from '../components'
import { Icon } from '../Icon'
import { fmtPrice } from '../lib'
import type { DealRecommendation, WishlistDeal } from '../types'

type Recs = Awaited<ReturnType<typeof api.getRecommendations>>

// Lo último que llegó, para mostrarlo al instante (y sin internet) mientras se actualiza.
const REC_KEY = 'gamevault.recomendaciones'
const WISH_KEY = 'gamevault.ofertas'
const read = <T,>(k: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null
  } catch {
    return null
  }
}
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* nada */
  }
}

/** El Worker busca como mucho 40 títulos nuevos en ITAD por llamada; con `incomplete` se vuelve a pedir. */
async function loadWishlist(): Promise<WishlistDeal[]> {
  for (let i = 0; ; i++) {
    const r = await api.getWishlistDeals()
    if (!r.incomplete || i >= 5) return r.deals
  }
}

function Price({ current, regular, discount, store }: { current: number; regular: number | null; discount: number | null; store: string | null }) {
  return (
    <div className="precio">
      {!!discount && (
        <span className="descuento">
          <Icon path={mdiFire} size={14} /> {discount}% OFF
        </span>
      )}
      {regular !== null && regular > current && <s className="tenue">{fmtPrice(regular)}</s>}
      <strong>{fmtPrice(current)}</strong>
      {store && <span className="tenue">en {store}</span>}
    </div>
  )
}

function DealCard({ title, coverUrl, genres, url, children }: { title: string; coverUrl: string | null; genres: string[]; url: string | null; children?: ReactNode }) {
  const body = (
    <>
      <Cover url={coverUrl} title={title} />
      <div className="juego-info">
        <span className="juego-titulo">{title}</span>
        {genres.length > 0 && <span className="tenue una-linea">{genres.join(', ')}</span>}
        {children}
      </div>
    </>
  )
  return <li>{url ? <a className="oferta" href={url} target="_blank" rel="noopener noreferrer">{body}</a> : <div className="oferta">{body}</div>}</li>
}

export function Ofertas() {
  const [tab, setTab] = useState<'recs' | 'wish'>('recs')
  const [recs, setRecs] = useState<Recs | null>(() => read(REC_KEY))
  const [wish, setWish] = useState<WishlistDeal[] | null>(() => read(WISH_KEY))
  const [loading, setLoading] = useState({ recs: false, wish: false })
  const [error, setError] = useState<{ recs?: string; wish?: string }>({})

  async function loadRecs(refresh = false) {
    setLoading((l) => ({ ...l, recs: true }))
    setError((e) => ({ ...e, recs: undefined }))
    try {
      const r = await api.getRecommendations(refresh)
      setRecs(r)
      write(REC_KEY, r)
    } catch (e) {
      setError((x) => ({ ...x, recs: e instanceof Error ? e.message : 'Error al obtener recomendaciones' }))
    } finally {
      setLoading((l) => ({ ...l, recs: false }))
    }
  }
  async function loadWish() {
    setLoading((l) => ({ ...l, wish: true }))
    setError((e) => ({ ...e, wish: undefined }))
    try {
      const d = await loadWishlist()
      setWish(d)
      write(WISH_KEY, d)
    } catch (e) {
      setError((x) => ({ ...x, wish: e instanceof Error ? e.message : 'Error al obtener ofertas' }))
    } finally {
      setLoading((l) => ({ ...l, wish: false }))
    }
  }

  useEffect(() => {
    void loadWish()
    void loadRecs()
  }, [])

  // Primero los que tienen precio, con el mayor descuento arriba.
  const wishSorted = (wish ?? []).filter((d) => d.currentPrice !== null).sort((a, b) => (b.discount ?? 0) - (a.discount ?? 0))
  const wishNoPrice = (wish ?? []).length - wishSorted.length

  return (
    <>
      <header className="encabezado">
        <h1>Ofertas</h1>
        <button
          type="button"
          className="boton icono"
          aria-label={tab === 'recs' ? 'Generar recomendaciones nuevas' : 'Actualizar precios'}
          disabled={tab === 'recs' ? loading.recs : loading.wish}
          onClick={() => (tab === 'recs' ? loadRecs(true) : loadWish())}
        >
          <Icon path={mdiRefresh} className={(tab === 'recs' ? loading.recs : loading.wish) ? 'girando' : undefined} />
        </button>
      </header>
      <div className="pestanas" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'recs'} onClick={() => setTab('recs')}>
          Recomendaciones
        </button>
        <button type="button" role="tab" aria-selected={tab === 'wish'} onClick={() => setTab('wish')}>
          Deseados en oferta {wishSorted.length > 0 && <span className="insignia">{wishSorted.length}</span>}
        </button>
      </div>

      {tab === 'recs' ? (
        <section role="tabpanel">
          {error.recs && (
            <p className="error" role="alert">
              {error.recs}
            </p>
          )}
          {loading.recs && <Spinner label="Generando recomendaciones personalizadas… puede tardar unos 15 segundos." />}
          {recs?.message && <p className="mensaje">{recs.message}</p>}
          {recs && recs.recommendations.length > 0 && (
            <>
              <ul className="lista">
                {recs.recommendations.map((r: DealRecommendation) => (
                  <DealCard key={r.title} title={r.title} coverUrl={r.coverUrl} genres={r.genres} url={r.deal?.url ?? null}>
                    {r.deal ? <Price current={r.deal.currentPrice} regular={r.deal.regularPrice} discount={r.deal.discount} store={r.deal.store} /> : <span className="tenue">Sin precio en ITAD</span>}
                  </DealCard>
                ))}
              </ul>
              {recs.generatedAt && <p className="tenue pie">Generadas el {new Date(recs.generatedAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
            </>
          )}
        </section>
      ) : (
        <section role="tabpanel">
          {error.wish && (
            <p className="error" role="alert">
              {error.wish}
            </p>
          )}
          {loading.wish && !wish ? (
            <Spinner label="Buscando precios…" />
          ) : wish && wish.length === 0 ? (
            <p className="vacio">Agrega juegos a tu lista de deseos para ver sus ofertas.</p>
          ) : wish && wishSorted.length === 0 ? (
            <p className="vacio">No hay ofertas para tus deseados en este momento.</p>
          ) : (
            <ul className="lista">
              {wishSorted.map((d) => (
                <DealCard key={d.title} title={d.title} coverUrl={d.coverUrl} genres={d.genres} url={d.url}>
                  <Price current={d.currentPrice!} regular={d.regularPrice} discount={d.discount} store={d.store} />
                </DealCard>
              ))}
            </ul>
          )}
          {wishNoPrice > 0 && <p className="tenue pie">{wishNoPrice} deseado{wishNoPrice > 1 ? 's' : ''} sin precio en IsThereAnyDeal.</p>}
        </section>
      )}
    </>
  )
}
