// Iconos Material Design (los mismos MaterialCommunityIcons de la app nativa),
// como SVG en línea: heredan el color del texto.
export function Icon({ path, size = 22, className }: { path: string; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className={className}>
      <path d={path} fill="currentColor" />
    </svg>
  )
}
