// The Grade de sementes's words (#499, map #455).

/** "A", "A e B", "A, B e C". */
export const joined = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1) ?? ''}`

export const SEED_GRID = {
  title: 'Filmes como o de hoje',
  /** The title on a night of Séries de TV (#531). */
  showTitle: 'Séries como a de hoje',
  lead: 'Toque nos que têm a cara da noite: a lista vem parecida com eles.',
  /** The row of the picks above the grid. */
  chosen: (count: number) => `Sua escolha · ${count}`,
  /** The remove badge, for the screen reader. */
  remove: (label: string) => `Desmarcar ${label}`,
  /** Under a tile no Presente has seen: "novo pra você" when she is
   * alone (#966). */
  newTo: (solo: boolean) => (solo ? 'Novo pra você' : 'Novo pra vocês'),
  full: (max: number) =>
    `Você escolheu ${max}, o máximo. Desmarque um para trocar.`,
  noAttendees: 'Marque quem vai assistir para ver os filmes.',
  showNoAttendees: 'Marque quem vai assistir para ver as séries.',
  /** The filter row over the grid (#1582), for the screen reader. */
  filters: 'Filtrar os filmes',
  /** Já vi's toggle: seen by anyone in Quem. */
  seenLabel: 'Alguém de quem vai assistir já viu?',
  /** Já vi's "either" state, short: the row keeps one line (#1646). */
  seenAny: 'Todos',
  /** The line over the tiles, by Já vi's state (#1646). */
  seenHint: {
    any: 'Vistos ou não por quem vai assistir.',
    seen: 'Filmes que alguém de quem vai assistir já viu.',
    unseen: 'Filmes que ninguém de quem vai assistir viu.',
  },
  /** A closed Gênero or Década chip: the value on, and how many more
   * (#1646). */
  chip: (first: string, more: number) =>
    more === 0 ? first : `${first} +${more}`,
  /** No tile with the filters on; `seen` while Já vi is on. */
  empty: (seen: boolean) =>
    seen
      ? 'Ninguém de quem vai assistir viu um filme com esses filtros.'
      : 'Nenhum filme com esses filtros.',
  loading: 'Carregando…',
  showLoading: 'Carregando…',
  /** The panel's summary line. */
  summary: (labels: readonly string[]) => `parecidos com ${joined(labels)}`,
} as const
