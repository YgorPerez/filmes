import type { StatsKind } from '@filmes/finder/stats-kind'
import type { YearHighlights } from '@filmes/engine'
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'

// The story of the Retrospectiva (#3321). Apart from `stats-opening-samples.fixture.ts`, which the finder's stories
// import too: the finder reads no type of the engine.

/** The titles `HIGHLIGHTS` names, the anime last. */
const TOLD = [
  ['tt9000101', 'O Farol de Areia', 2012, 10, 'film'],
  ['tt9000701', 'Vila Serena', 2021, 10, 'show'],
  ['tt9000401', 'Fronteira', 2008, 9, 'film'],
  ['tt9000201', 'Ponte Aérea', 2016, 9, 'film'],
  ['tt9000801', 'A Casa Sem Porta', 2019, 8, 'show'],
  ['tt9000501', 'Sal', 2021, 8, 'film'],
  ['tt9000102', 'Maré Baixa', 2015, 7, 'film'],
  ['tt9271301', 'Lanterna do Vale', 2018, 9, 'film'],
  ['tt9000901', 'O Menino e a Maré', 2016, 8, 'show'],
] as const

export const COVERS: Readonly<Record<string, string | null>> = {
  tt9000101: farol,
  tt9000201: milagres,
  tt9000401: farol,
  tt9000501: milagres,
  tt9000701: milagres,
  tt9000801: farol,
  tt9000901: milagres,
  tt9271301: farol,
}

/** The story of a full 2025 in a kind (#3321): the year opens and ends
 * with an episode, where the kind has them. */
export const HIGHLIGHTS = (kind: StatsKind): YearHighlights => {
  const titles = TOLD.map(([filmId, title, year, rating, its], i) => ({
    filmId,
    title,
    year,
    rating,
    kind: its,
    anime: i > 6,
  }))
    .filter(
      (title) =>
        kind === 'all' ||
        (kind === 'anime' ? title.anime : title.kind === kind.slice(0, -1)),
    )
    .map(({ anime, ...title }) => ({ ...title, ...(anime && { anime }) }))
  const [first] = titles.toReversed()
  const last = titles.find((title) => title.kind !== 'film') ?? titles[0]
  const seen = (
    title: (typeof titles)[number] | undefined,
    count: number,
    date: string,
  ) =>
    title
      ? { ...title, count: title.kind === 'show' ? null : count, date }
      : null
  const films = titles.filter((title) => title.kind === 'film')
  return {
    top: titles
      .toSorted((a, b) => b.rating - a.rating)
      .slice(0, 5)
      .map((title) => ({ ...title, day: '2025-06-02' })),
    first: seen(first, 1, '2025-01-02'),
    last: seen(last, 187, '2025-12-28'),
    milestones:
      kind === 'anime'
        ? []
        : [50, 100, 150].flatMap(
            (count, i) =>
              seen(films[i], count, `2025-0${3 * (i + 1)}-14`) ?? [],
          ),
  }
}
