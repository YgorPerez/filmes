import { filmNews, filmNewsOffered, type Engine } from '@filmes/engine'
import type { NewsHeadline } from '@filmes/finder/news-headlines'
import type { Allowed, Log } from './title-page'

// Notícias on a film's page (#3850), for the site and the phone: whether the page has the section, and the Guardian's
// headlines as she comes near it. The engine decides both: none to a child. Server only.

/** Whether the film's page has the section. It never waits for the
 * Guardian. */
export async function newsOffered(
  engine: Engine,
  film: string,
  viewer: string | null,
  log: Log,
): Promise<true | null> {
  const offered = await engine.run(filmNewsOffered({ film, viewer }))
  if (offered.exitCode === 0) return offered.output || null
  log(offered)
  return null
}

/** The headlines, for whoever comes near the section; `unknown` over what she may
 * see (`allowed`), null when the engine failed (logged). */
export async function newsOf(
  engine: Engine,
  film: string,
  viewer: string | null,
  { log, allowed }: { log: Log; allowed?: Allowed },
): Promise<readonly NewsHeadline[] | 'unknown' | null> {
  if (allowed && !(await allowed([film])).includes(film)) return 'unknown'
  const read = await engine.run(filmNews({ film, viewer }))
  if (read.exitCode === 0) return read.output
  log(read)
  return null
}
