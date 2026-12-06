// The Grade de sementes's words (#499, map #455).

/** "A", "A e B", "A, B e C". */
export const joined = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1) ?? ''}`

export const SEED_GRID = {
  title: 'Filmes como o de hoje',
  lead: 'Toque nos que têm a cara da noite: a lista vem parecida com eles.',
  /** The row of the picks above the grid. */
  chosen: (count: number) => `Sua escolha · ${count}`,
  /** The remove badge, for the screen reader. */
  remove: (label: string) => `Desmarcar ${label}`,
  newToThem: 'novo pra vocês',
  full: (max: number) =>
    `Você escolheu ${max}, o máximo. Desmarque um para trocar.`,
  noAttendees: 'Marque quem vai assistir para ver os filmes.',
  loading: 'Buscando filmes…',
  /** The panel's summary line. */
  summary: (labels: readonly string[]) => `parecidos com ${joined(labels)}`,
} as const
