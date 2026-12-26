// The tiles that suggest a Parecido com (#499): the same words and the same
// order on the site, the phone and the TV (#3191, #3192). Client-safe.
import { listed } from './words.ts'

/** A tile as the grid draws it. It never says whose Nota brought it. */
export type SeedTile = {
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly poster: string | null
  /** No Presente has seen it ("novo pra vocês"). */
  readonly newToThem: boolean
}

export type SeedTiles = {
  readonly tiles: readonly SeedTile[]
  readonly maxPicks: number
}

/** How many covers the line of the screen shows. */
export const LINE_TILES = 12

/** The most films Parecido com takes, before the grid says. */
export const MAX_SEEDS = 5

/** The words of the tiles (#499, map #455). */
export const SEED_GRID = {
  /** The title and who is missing, by what the night is of (#531, #3190). */
  kinds: {
    film: {
      title: 'Filmes como o de hoje',
      noAttendees: 'Marque quem vai assistir para ver os filmes.',
    },
    show: {
      title: 'Séries como a de hoje',
      noAttendees: 'Marque quem vai assistir para ver as séries.',
    },
    anime: {
      title: 'Animes como o de hoje',
      noAttendees: 'Marque quem vai assistir para ver os animes.',
    },
  },
  lead: 'Toque nos que têm a cara da noite: a lista vem parecida com eles.',
  /** The TV's: its remote presses OK. */
  remoteLead:
    'Aperte OK nos que têm a cara da noite: a lista vem parecida com eles.',
  /** The row of the picks above the grid. */
  chosen: (count: number) => `Sua escolha · ${count}`,
  /** The remove badge, for the screen reader. */
  remove: (label: string) => `Desmarcar ${label}`,
  /** Under a tile no Presente has seen: "novo pra você" when she is
   * alone (#966). */
  newTo: (solo: boolean) => (solo ? 'Novo pra você' : 'Novo pra vocês'),
  full: (max: number) =>
    `Você escolheu ${max}, o máximo. Desmarque um para trocar.`,
  /** The filter row over the grid (#1582), for the screen reader. */
  filters: 'Filtrar os títulos',
  /** Já vi's toggle: seen by anyone in Quem. */
  seenLabel: 'Alguém de quem vai assistir já viu?',
  /** Já vi's "either" state, short: the row keeps one line (#1646). */
  seenAny: 'Todos',
  /** The line over the tiles, by Já vi's state (#1646). */
  seenHint: {
    any: 'Vistos ou não por quem vai assistir.',
    seen: 'O que alguém de quem vai assistir já viu.',
    unseen: 'O que ninguém de quem vai assistir viu.',
  },
  /** A closed Gênero or Década chip: the value on, and how many more
   * (#1646). */
  chip: (first: string, more: number) =>
    more === 0 ? first : `${first} +${more}`,
  /** No tile with the filters on; `seen` while Já vi is on. */
  empty: (seen: boolean) =>
    seen
      ? 'Ninguém de quem vai assistir viu um título com esses filtros.'
      : 'Nenhum título com esses filtros.',
  loading: 'Carregando…',
  /** The panel's summary line. */
  summary: (labels: readonly string[]) => `parecidos com ${listed(labels)}`,
  /** A pick whose title has not come, on its tile and to let it go. */
  unnamed: 'Título escolhido',
  /** The picks whose titles have not come, on the summary line. */
  unnamedCount: (count: number) =>
    count === 1 ? '1 título' : `${count} títulos`,
} as const

/** The tiles' words, by what the night is of. */
export const seedWords = ({
  kind,
  anime,
}: {
  kind?: 'film' | 'show'
  anime?: boolean
}) => SEED_GRID.kinds[anime ? 'anime' : (kind ?? 'film')]

/** A pick's name, as the search writes it: "Title (year)". */
export const tileLabel = ({ title, year }: Pick<SeedTile, 'title' | 'year'>) =>
  year === null ? title : `${title} (${year})`

/** A film taken for Parecido com: its title once known, and its cover when
 * what it was taken from had one. */
export type SeedPick = {
  readonly id: string
  readonly label?: string
  readonly poster?: string | null
}

/** A pick's title; never its code, while the title has not come (#3759). */
export const pickLabel = ({ label }: SeedPick) => label ?? SEED_GRID.unnamed

/** The picks as a line says them: the titles, and how many have none yet. */
export function pickNames(picks: readonly SeedPick[]): string[] {
  const names = picks.flatMap(({ label }) => label ?? [])
  const unnamed = picks.length - names.length
  return unnamed === 0 ? names : [...names, SEED_GRID.unnamedCount(unnamed)]
}

/** The picks the grid does not show, as tiles to lead it. */
export const pickedTiles = (
  chosen: readonly SeedPick[],
  tiles: readonly SeedTile[],
): SeedTile[] =>
  chosen
    .filter((film) => !tiles.some((tile) => tile.id === film.id))
    .map((film) => ({
      id: film.id,
      title: pickLabel(film),
      year: null,
      poster: film.poster ?? null,
      newToThem: false,
    }))

/** `opened` right after the tile `after`, each film once. */
export const insertAfter = (
  tiles: readonly SeedTile[],
  after: string,
  opened: readonly SeedTile[],
) => {
  const fresh = opened.filter((o) => !tiles.some((tile) => tile.id === o.id))
  const at = tiles.findIndex((tile) => tile.id === after) + 1
  return [...tiles.slice(0, at), ...fresh, ...tiles.slice(at)]
}
