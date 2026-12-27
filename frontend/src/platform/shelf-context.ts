import { titleCards, type CardSource } from './title-cards'
import type { TitleCard } from '@filmes/finder/title-card'
import { warmShelves } from './warm-titles'
import { setupGuide, type Engine } from '@filmes/engine'

/** The same labels for the first page, its continuation and either Finder
 * client. The rating scale's minimum never controls access to a shelf. */
export async function shelfContext(engine: Engine, person: string) {
  const result = await engine.run(setupGuide({ person, connected: false }), {
    owner: person,
  })
  const setup = result.exitCode === 0 ? result.output : null
  const invite =
    setup?.ratings === 0 &&
    setup.steps.some(
      (step) => step.step === 'taste' && !step.done && !step.skipped,
    )
  function title(slug: string, original: string) {
    if (!setup?.ratings) {
      if (slug === 'para-voce') return 'Filmes do catálogo'
      if (slug === 'series') return 'Séries do catálogo'
    }
    return original
  }
  return { invite, title }
}

export type ShelfRow = {
  readonly slug: string
  readonly title: string
  readonly films: readonly CardSource[]
}

/** Resolve a repeated title once, keeping its first prediction even on a release row. */
export async function homeRows<Row extends ShelfRow, Film>(
  engine: Engine,
  person: string,
  rows: readonly Row[],
  present: (film: Row['films'][number], card?: TitleCard) => Film[],
) {
  const films = new Map<string, CardSource>()
  for (const row of rows)
    for (const film of row.films) {
      const first = films.get(film.id)
      if (!first || (!first.predicted && film.predicted))
        films.set(film.id, film)
    }
  const [context, cards] = await Promise.all([
    shelfContext(engine, person),
    titleCards(engine, person, [...films.values()]),
  ])
  const byId = new Map(cards.map((card) => [card.id, card]))
  // What has just opened, or not yet, seldom has a source to play (#4087).
  warmShelves(
    engine,
    person,
    rows.filter((row) => row.slug !== 'estreias'),
    byId,
  )
  return {
    invite: context.invite,
    shelves: rows.map(({ films, ...row }) => ({
      ...row,
      title: context.title(row.slug, row.title),
      films: films.flatMap((film) => present(film, byId.get(film.id))),
    })),
  }
}
