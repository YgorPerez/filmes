// A chip (DESIGN.md, Card do filme): year, duration or genre on
// `surface-2`, Archivo 12px, tabular figures. A genre's chip is its name
// alone: the coloured dot of the old shelf is gone (#1213), since the room
// has two colours with a role each and a genre is neither.

export function Chip({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center rounded-pill bg-surface-2 px-2.25 py-1.25 font-display text-chip text-ink tabular-nums">
      {children}
    </span>
  )
}
