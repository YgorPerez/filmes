import { similarTitles, type Engine } from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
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
