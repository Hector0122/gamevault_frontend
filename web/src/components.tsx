// Piezas que comparten varias pantallas.
import { mdiDeleteOutline } from '@mdi/js'
import { useState } from 'react'
import { Icon } from './Icon'
import { STATUSES } from './lib'
import type { GameStatus } from './types'

export function Stars({ rating, onChange, label = 'Calificación' }: { rating: number; onChange?: (r: number) => void; label?: string }) {
  return (
    <span className="estrellas" role={onChange ? 'radiogroup' : 'img'} aria-label={onChange ? label : `${rating} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((i) =>
        onChange ? (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={i === rating}
            aria-label={`${i} estrella${i > 1 ? 's' : ''}`}
            className={i <= rating ? 'llena' : ''}
            // tocar la misma estrella la quita (como en el detalle de la app)
            onClick={(e) => {
              e.stopPropagation()
              onChange(i === rating ? 0 : i)
            }}
          >
            ★
          </button>
        ) : (
          <span key={i} className={i <= rating ? 'llena' : ''} aria-hidden="true">
            ★
          </span>
        ),
      )}
    </span>
  )
}

export function Cover({ url, title, className = 'portada' }: { url: string | null; title: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  if (!url || failed)
    return (
      <div className={`${className} sin-portada`} aria-hidden="true">
        {title.slice(0, 1)}
      </div>
    )
  return <img className={className} src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
}

export function StatusSelect({ value, onChange, label = 'Estado' }: { value: GameStatus; onChange: (s: GameStatus) => void; label?: string }) {
  return (
    <select className={`chip estado-${value}`} value={value} aria-label={label} onChange={(e) => onChange(e.target.value as GameStatus)}>
      {STATUSES.map((s) => (
        <option key={s.key} value={s.key}>
          {s.label}
        </option>
      ))}
    </select>
  )
}

/** Botón de borrar en dos toques (sin confirm() del navegador). */
export function DeleteButton({ onConfirm, title }: { onConfirm: () => void; title: string }) {
  const [armed, setArmed] = useState(false)
  return (
    <button
      type="button"
      className={`boton chico peligro borrar${armed ? ' confirmar' : ''}`}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      onBlur={() => setArmed(false)}
      aria-label={armed ? `Confirmar: eliminar ${title}` : `Eliminar ${title}`}
    >
      {armed ? '¿Eliminar?' : <Icon path={mdiDeleteOutline} size={18} />}
    </button>
  )
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="cargando" role="status">
      <span className="spinner" aria-hidden="true" />
      {label && <span>{label}</span>}
    </div>
  )
}
