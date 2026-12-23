import { Icon } from './icons'

// The chevron at the end of a row that leads to another page, the same "›" as
// `LinkList` and `FilmRow`, in `fg-2`; the long arrow made the Pessoas rows the odd ones out (#1366).

export function RowArrow({ className = '' }: { className?: string }) {
  return (
    <Icon
      name="chevronRight"
      size={16}
      className={`shrink-0 text-fg-2 ${className}`}
    />
  )
}
