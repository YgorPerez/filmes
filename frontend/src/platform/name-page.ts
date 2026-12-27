import { namePage, type Engine, type NamePage } from '@filmes/engine'
import type { Filmography } from '@filmes/finder/title-page'
import { nameTitles } from '#/content/name-grid'
import { titleCards } from './title-cards'
import type { Allowed, Log } from './title-page'

/** The page of name `id` for `viewer`, or the Catálogo's part alone
 * without one (#1633); `unknown` when the Catálogo does not have it, null
 * when the engine failed (logged). */
export async function namePageFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
  log: Log,
): Promise<NamePage | 'unknown' | null> {
  const outcome =
    viewer === null
      ? await run(namePage({ id }))
      : await run(namePage({ id, viewer }), { owner: viewer })
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  log(outcome)
  return null
}

/** The public credits in the web grid's order. Only the chooser's cards
 * carry personal marks, after the whole group's limit and pagination. */
export async function filmographyFor(
  engine: Engine,
  credit: string,
  person: string,
  offset: number,
  allowed: Allowed,
  log: Log,
): Promise<Filmography | 'unknown' | null> {
  const page = await namePageFor(engine.run, credit, null, log)
  if (!page || page === 'unknown') return page
  const { name, person: info } = page
  const credits = nameTitles(page)
  const kept = new Set(await allowed(credits.map((t) => t.id)))
  const sorted = credits.filter((t) => kept.has(t.id))
  const size = 12
  const batch = sorted.slice(offset, offset + size)
  const titles = batch.length
    ? await titleCards(
        engine,
        person,
        batch.map((known) => ({
          id: known.id,
          originalTitle: known.originalTitle,
          known,
        })),
        log,
      )
    : []
  return {
    name,
    photo: info?.photo,
    biography: info?.biography?.text,
    titles,
    total: sorted.length,
    size,
  }
}
