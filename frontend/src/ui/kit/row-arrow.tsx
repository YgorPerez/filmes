import { Icon } from '../ds/icons'

// The chevron at the end of a row that leads to another page (DESIGN.md,
// Prateleira de navegação), the same "›" as `LinkList` and `FilmRow`, in
// `ink-2`; the long arrow made the Pessoas rows the odd ones out (#1366).

export function RowArrow({ className = '' }: { className?: string }) {
  return (
    <Icon
      name="chevronRight"
      size={16}
      className={`shrink-0 text-ink-2 ${className}`}
    />
  )
}
