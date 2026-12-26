import { similarThemes, similarTitles, type Engine } from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import type { SimilarThemeRow } from '@filmes/finder/title-page'
import { titleCards } from './title-cards'
import type { Allowed, Log } from './title-page'

// The Parecidos of a title's page (#2978): the Parecido's films as cards, on the site and in the app. Apart from the
// page, whose first screen never waits for them. Server only.

/** The cards of what is most like `film`, in the Parecido's order, as
 * `person` sees them, or a visitor (null); `unknown` out of the Catálogo or
 * over what she may see (`allowed`), null when the engine failed. */
export async function similarCards(
  engine: Engine,
  film: string,
  person: string | null,
  { log, allowed }: { log: Log; allowed?: Allowed },
): Promise<TitleCard[] | 'unknown' | null> {
  // Her grant first, as the page's own read does.
  if (allowed && !(await allowed([film])).includes(film)) return 'unknown'
  const found = await engine.run(
    similarTitles({ film, viewer: person ?? undefined }),
    person === null ? {} : { owner: person },
  )
  if (found.exitCode !== 0) {
    if (found.output.error.code === 'unknown_target') return 'unknown'
    log(found)
    return null
  }
  const titles = found.output
  const kept =
    allowed && new Set(await allowed(titles.map((title) => title.id)))
  return titleCards(
    engine,
    person,
    titles
      .filter(({ id }) => kept?.has(id) ?? true)
      .map(({ id, ...known }) => ({ id, known })),
    log,
  )
}

/** The Parecidos of `film` in rows by theme (#3842), as `similarCards` has
 * them. The engine already kept to a child's age; `allowed` is her grant to
 * open the title. */
export async function similarThemeCards(
  engine: Engine,
  film: string,
  person: string | null,
  { log, allowed }: { log: Log; allowed?: Allowed },
): Promise<SimilarThemeRow[] | 'unknown' | null> {
  if (allowed && !(await allowed([film])).includes(film)) return 'unknown'
  const found = await engine.run(
    similarThemes({ film, viewer: person ?? undefined }),
    person === null ? {} : { owner: person },
  )
  if (found.exitCode !== 0) {
    if (found.output.error.code === 'unknown_target') return 'unknown'
    log(found)
    return null
  }
  // A title in two rows is one card, read once.
  const known = new Map(
    found.output.flatMap(({ films }) =>
      films.map(({ id, ...facts }) => [id, { id, known: facts }] as const),
    ),
  )
  const cards = await titleCards(engine, person, [...known.values()], log)
  const cardOf = new Map(cards.map((card) => [card.id, card]))
  return found.output.map(({ tags, label, films }) => ({
    tags,
    label,
    titles: films.flatMap(({ id }) => cardOf.get(id) ?? []),
  }))
}
